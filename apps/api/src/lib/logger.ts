import type { FastifyServerOptions } from 'fastify'
import type { Env } from '../config/env.js'

/**
 * Logs estruturados (JSON) com redação de dados sensíveis.
 * Nunca registrar senha, token, cookie, dados de cartão ou documento do cliente.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-signature"]',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.cpf',
  '*.document',
  '*.cardNumber',
  '*.cvv',
  '*.csrfToken',
]

/** Rotas cuja query string carrega segredos de uso único (code/state do OAuth). */
const SECRET_QUERY_PATHS = ['/v1/shipping/melhor-envio/oauth/']
const SECRET_QUERY_KEYS = /^(code|state|access_token|refresh_token|token|client_secret)$/i

/** URL para log: sem a query nas rotas OAuth; nas demais, valores sensíveis mascarados. */
export function safeLogUrl(url: string): string {
  const q = url.indexOf('?')
  if (q === -1) return url
  const path = url.slice(0, q)
  if (SECRET_QUERY_PATHS.some((p) => path.startsWith(p))) return path
  const params = new URLSearchParams(url.slice(q + 1))
  let changed = false
  for (const k of [...params.keys()])
    if (SECRET_QUERY_KEYS.test(k)) {
      params.set(k, '[REDACTED]')
      changed = true
    }
  return changed ? `${path}?${params.toString()}` : url
}

type RawReq = {
  method?: string
  url?: string
  hostname?: string
  host?: string
  ip?: string
  socket?: { remotePort?: number }
}

const serializers = {
  req(req: RawReq) {
    return {
      method: req.method,
      url: safeLogUrl(req.url ?? ''),
      host: req.host ?? req.hostname,
      remoteAddress: req.ip,
      remotePort: req.socket?.remotePort,
    }
  },
}

export function buildLoggerOptions(
  env: Env,
  stream?: { write(line: string): void },
): FastifyServerOptions['logger'] {
  if (stream)
    return {
      level: 'trace',
      redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
      serializers,
      stream,
    }
  if (env.NODE_ENV === 'test') return false
  return {
    level: env.LOG_LEVEL,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    serializers,
    ...(env.NODE_ENV === 'development'
      ? { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss' } } }
      : {}),
  }
}
