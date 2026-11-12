import { chmod, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { z } from 'zod'

/**
 * Tokens do Melhor Envio (OAuth 2.0). O access_token vale 30 dias e o refresh_token 45
 * (documentação oficial). Ficam SOMENTE no servidor:
 *  - arquivo local fora do Git (MELHOR_ENVIO_TOKEN_FILE, padrão .secrets/melhor-envio.json),
 *    gerenciado por `pnpm melhorenvio:token`; ou
 *  - MELHOR_ENVIO_ACCESS_TOKEN (sem renovação automática).
 * Renovação: POST {host}/oauth/token com grant_type=refresh_token, client_id e client_secret,
 * gravando o novo par no arquivo (escrita atômica). Nenhum token vai para logs ou respostas.
 */

export type StoredTokens = {
  access_token: string
  refresh_token?: string | null
  expires_at?: string | null
}

export type TokenStatus = {
  source: 'file' | 'env' | 'none'
  /** Expiração lida do próprio token (JWT) ou do arquivo; null se desconhecida. */
  expiresAt: string | null
  /** Há refresh_token e credenciais do aplicativo para renovar. */
  refreshable: boolean
}

/** Renova quando faltar menos que isto. */
export const REFRESH_MARGIN_MS = 3 * 24 * 3600 * 1000

/** Expiração do JWT (sem validar assinatura: só para saber quando renovar). */
export function jwtExpiry(token: string): Date | null {
  const part = token.split('.')[1]
  if (!part) return null
  try {
    const exp = (JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as { exp?: unknown })
      .exp
    return typeof exp === 'number' && Number.isFinite(exp) ? new Date(exp * 1000) : null
  } catch {
    return null
  }
}

export class TokenRefreshError extends Error {
  constructor(readonly kind: 'not_refreshable' | 'rejected' | 'unavailable') {
    super(`renovação do token do Melhor Envio: ${kind}`)
    this.name = 'TokenRefreshError'
  }
}

/** Falha na troca do código de autorização (Rodada 05.1). Nunca carrega corpo nem tokens. */
export class OAuthExchangeError extends Error {
  constructor(readonly kind: 'not_configured' | 'rejected' | 'unavailable' | 'invalid_response') {
    super(`autorização do Melhor Envio: ${kind}`)
    this.name = 'OAuthExchangeError'
  }
}

/** Limites generosos; o Melhor Envio emite JWT (access) e um token opaco (refresh). */
const tokenString = z
  .string()
  .min(20)
  .max(8192)
  .regex(/^[A-Za-z0-9\-._~+/=]+$/)

/**
 * Resposta de /oauth/token: token_type (Bearer), expires_in (segundos; 2592000 = 30 dias),
 * access_token e refresh_token (documentação oficial "Solicitação do token").
 */
export const oauthTokenResponseSchema = z.looseObject({
  token_type: z
    .string()
    .refine((v) => v.toLowerCase() === 'bearer')
    .optional(),
  access_token: tokenString,
  refresh_token: tokenString,
  expires_in: z
    .number()
    .int()
    .positive()
    .max(90 * 86400),
})

/** Valida o corpo e calcula expires_at. Inválido → null (nunca devolve o motivo com valores). */
export function parseTokenResponse(body: unknown, now: Date): StoredTokens | null {
  const r = oauthTokenResponseSchema.safeParse(body)
  if (!r.success) return null
  return {
    access_token: r.data.access_token,
    refresh_token: r.data.refresh_token,
    expires_at: new Date(now.getTime() + r.data.expires_in * 1000).toISOString(),
  }
}

export type TokenStoreOptions = {
  file: string
  envToken?: string | undefined
  clientId?: string | undefined
  clientSecret?: string | undefined
  /** Host fixo do ambiente (https://sandbox.melhorenvio.com.br ou https://melhorenvio.com.br). */
  host: string
  userAgent: string
  timeoutMs: number
  fetchImpl?: typeof fetch
  now?: () => Date
}

export function createTokenStore(opts: TokenStoreOptions) {
  const fetchImpl = opts.fetchImpl ?? fetch
  const now = opts.now ?? (() => new Date())
  let cached: { mtimeMs: number; tokens: StoredTokens } | null = null
  let inflight: Promise<string> | null = null
  /** Serializa gravações (renovação × nova autorização) para nenhuma sobrescrever a outra. */
  let writeChain: Promise<unknown> = Promise.resolve()
  const serialized = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = writeChain.then(fn, fn)
    writeChain = run.catch(() => undefined)
    return run
  }

  async function readFileTokens(): Promise<StoredTokens | null> {
    let st
    try {
      st = await stat(opts.file)
    } catch {
      return null
    }
    if (cached && cached.mtimeMs === st.mtimeMs) return cached.tokens
    try {
      const parsed = JSON.parse(await readFile(opts.file, 'utf8')) as StoredTokens
      if (typeof parsed.access_token !== 'string' || parsed.access_token.length < 10) return null
      cached = { mtimeMs: st.mtimeMs, tokens: parsed }
      return parsed
    } catch {
      return null
    }
  }

  async function current(): Promise<{ tokens: StoredTokens; source: 'file' | 'env' } | null> {
    const fromFile = await readFileTokens()
    if (fromFile) return { tokens: fromFile, source: 'file' }
    if (opts.envToken) return { tokens: { access_token: opts.envToken }, source: 'env' }
    return null
  }

  const expiryOf = (t: StoredTokens) =>
    jwtExpiry(t.access_token) ?? (t.expires_at ? new Date(t.expires_at) : null)

  const canRefresh = (t: StoredTokens | undefined, source: string | undefined) =>
    source === 'file' && Boolean(t?.refresh_token && opts.clientId && opts.clientSecret)

  async function writeTokens(tokens: StoredTokens) {
    await mkdir(dirname(opts.file), { recursive: true })
    const tmp = `${opts.file}.${process.pid}.tmp`
    await writeFile(tmp, `${JSON.stringify(tokens, null, 2)}\n`, { mode: 0o600 })
    await rename(tmp, opts.file)
    await chmod(opts.file, 0o600).catch(() => undefined) // no Windows o modo é ignorado
    cached = null
  }

  /** Troca o refresh_token por um novo par. Uma renovação por vez (single-flight). */
  async function refresh(): Promise<string> {
    if (inflight) return inflight
    inflight = serialized(async () => {
      const cur = await current()
      if (!cur || !canRefresh(cur.tokens, cur.source))
        throw new TokenRefreshError('not_refreshable')
      let res: Response
      try {
        res = await fetchImpl(`${opts.host}/oauth/token`, {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            'user-agent': opts.userAgent,
          },
          body: JSON.stringify({
            grant_type: 'refresh_token',
            client_id: Number(opts.clientId),
            client_secret: opts.clientSecret,
            refresh_token: cur.tokens.refresh_token,
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(opts.timeoutMs),
        })
      } catch {
        throw new TokenRefreshError('unavailable')
      }
      if (res.status === 400 || res.status === 401) throw new TokenRefreshError('rejected')
      if (!res.ok) throw new TokenRefreshError('unavailable')
      let body: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown }
      try {
        body = (await res.json()) as typeof body
      } catch {
        throw new TokenRefreshError('unavailable')
      }
      if (typeof body.access_token !== 'string' || typeof body.refresh_token !== 'string')
        throw new TokenRefreshError('unavailable')
      const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : null
      await writeTokens({
        access_token: body.access_token,
        refresh_token: body.refresh_token,
        expires_at: expiresIn ? new Date(now().getTime() + expiresIn * 1000).toISOString() : null,
      })
      return body.access_token
    }).finally(() => {
      inflight = null
    })
    return inflight
  }

  /**
   * Troca o código de autorização pelo primeiro par de tokens (grant_type=authorization_code).
   * O par anterior só é substituído depois de uma resposta válida (escrita atômica).
   */
  async function exchangeCode(input: { code: string; redirectUri: string }): Promise<{
    expiresAt: string
  }> {
    if (!opts.clientId || !opts.clientSecret) throw new OAuthExchangeError('not_configured')
    return serialized(async () => {
      let res: Response
      try {
        res = await fetchImpl(`${opts.host}/oauth/token`, {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            'user-agent': opts.userAgent,
          },
          body: JSON.stringify({
            grant_type: 'authorization_code',
            client_id: Number(opts.clientId),
            client_secret: opts.clientSecret,
            redirect_uri: input.redirectUri,
            code: input.code,
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(opts.timeoutMs),
        })
      } catch {
        throw new OAuthExchangeError('unavailable')
      }
      if (res.status === 400 || res.status === 401) throw new OAuthExchangeError('rejected')
      if (!res.ok) throw new OAuthExchangeError('unavailable')
      let body: unknown
      try {
        body = await res.json()
      } catch {
        throw new OAuthExchangeError('invalid_response')
      }
      const tokens = parseTokenResponse(body, now())
      if (!tokens) throw new OAuthExchangeError('invalid_response')
      await writeTokens(tokens)
      return { expiresAt: tokens.expires_at! }
    })
  }

  return {
    exchangeCode,
    /** Token para a próxima chamada; renova antes de vencer quando possível. */
    async getAccessToken(): Promise<string | null> {
      const cur = await current()
      if (!cur) return null
      const exp = expiryOf(cur.tokens)
      const expiring = exp !== null && exp.getTime() - now().getTime() < REFRESH_MARGIN_MS
      if (expiring && canRefresh(cur.tokens, cur.source)) {
        try {
          return await refresh()
        } catch {
          // Falhou a renovação antecipada: usa o atual enquanto ainda for válido.
        }
      }
      if (exp !== null && exp.getTime() <= now().getTime()) return null
      return cur.tokens.access_token
    },
    /** Depois de um 401: tenta renovar uma vez. true = há token novo para repetir a chamada. */
    async onUnauthorized(): Promise<boolean> {
      try {
        await refresh()
        return true
      } catch {
        return false
      }
    },
    refresh,
    writeTokens,
    async status(): Promise<TokenStatus> {
      const cur = await current()
      if (!cur) return { source: 'none', expiresAt: null, refreshable: false }
      const exp = expiryOf(cur.tokens)
      return {
        source: cur.source,
        expiresAt: exp ? exp.toISOString() : null,
        refreshable: canRefresh(cur.tokens, cur.source),
      }
    },
  }
}

export type TokenStore = ReturnType<typeof createTokenStore>
