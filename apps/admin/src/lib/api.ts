import { CSRF_HEADER, type ApiErrorBody } from '@dona-linna/shared'

/**
 * Cliente da API do painel.
 *  - A sessão é um cookie HttpOnly: o JavaScript nunca o lê nem o guarda.
 *  - O token CSRF fica SOMENTE em memória (nada de localStorage/sessionStorage).
 *  - 401 avisa o contexto de autenticação (sessão expirada → tela de login).
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

const BASE = (import.meta.env.VITE_API_URL ?? '/api').replace(/\/+$/, '')

let csrfToken: string | null = null
let onUnauthorized: ((code: string) => void) | null = null

export function setCsrfToken(token: string | null) {
  csrfToken = token
}

export function setUnauthorizedHandler(handler: ((code: string) => void) | null) {
  onUnauthorized = handler
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** Erros de conexão/servidor indisponível (API ainda subindo, proxy sem destino). */
export function isUnavailable(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.status === 0 || err.status === 502 || err.status === 503 || err.code === 'API_UNAVAILABLE')
  )
}

/** Chave única por operação de estoque: repetir o envio não duplica a movimentação. */
export function newIdempotencyKey(): string {
  return `adm-${crypto.randomUUID()}`
}

export async function request<T>(
  method: Method,
  path: string,
  body?: unknown,
  opts: { silent401?: boolean; headers?: Record<string, string> } = {},
): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json', ...opts.headers }
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
  // FormData: o navegador define o content-type com o boundary.
  if (body !== undefined && !isForm) headers['content-type'] = 'application/json'
  if (method !== 'GET' && csrfToken) headers[CSRF_HEADER] = csrfToken

  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      credentials: 'include',
      cache: 'no-store',
      ...(body !== undefined ? { body: isForm ? (body as FormData) : JSON.stringify(body) } : {}),
    })
  } catch {
    throw new ApiError(
      0,
      'NETWORK',
      'Não foi possível conectar ao servidor. Verifique sua conexão.',
    )
  }

  if (res.status === 204) return undefined as T
  let json: unknown = null
  try {
    json = await res.json()
  } catch {
    // corpo vazio ou não-JSON
  }
  if (!res.ok) {
    const err = (json as ApiErrorBody | null)?.error
    const code = err?.code ?? `HTTP_${res.status}`
    if (res.status === 401 && !opts.silent401) onUnauthorized?.(code)
    const fallback =
      res.status === 502 || res.status === 503
        ? 'O servidor ainda está iniciando ou indisponível. Tente novamente em instantes.'
        : 'Erro inesperado'
    throw new ApiError(res.status, code, err?.message ?? fallback)
  }
  return json as T
}
