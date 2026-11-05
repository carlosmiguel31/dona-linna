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

export function buildLoggerOptions(
  env: Env,
  stream?: { write(line: string): void },
): FastifyServerOptions['logger'] {
  if (stream)
    return { level: 'trace', redact: { paths: REDACT_PATHS, censor: '[REDACTED]' }, stream }
  if (env.NODE_ENV === 'test') return false
  return {
    level: env.LOG_LEVEL,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    ...(env.NODE_ENV === 'development'
      ? { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss' } } }
      : {}),
  }
}
