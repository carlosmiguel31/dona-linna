import type { AdminSessionInfo } from '@dona-linna/shared'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ApiError, isUnavailable, request, setCsrfToken, setUnauthorizedHandler } from '../lib/api'
import { AuthCtx, RECONNECT_DELAYS_MS, type AuthState, type AuthValue } from './context'

/**
 * Nada do painel é renderizado antes de o SERVIDOR confirmar a sessão
 * (GET /v1/admin/auth/session). Papel e permissões vêm da API.
 * Se a API ainda não respondeu (proxy 502/503, rede), o painel mostra
 * "Conectando ao servidor…" e tenta de novo — sem confundir com sessão inválida.
 */
export function AuthProvider({
  children,
  reconnectDelays = RECONNECT_DELAYS_MS,
}: {
  children: ReactNode
  reconnectDelays?: number[]
}) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })
  const [checkVersion, setCheckVersion] = useState(0)

  const toAnonymous = useCallback((reason?: 'expired' | 'logged_out') => {
    setCsrfToken(null)
    setState(reason ? { status: 'anonymous', reason } : { status: 'anonymous' })
  }, [])

  useEffect(() => {
    setUnauthorizedHandler((code) =>
      toAnonymous(code === 'SESSION_EXPIRED' ? 'expired' : undefined),
    )
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = (attempt: number) => {
      request<{ data: AdminSessionInfo }>('GET', '/v1/admin/auth/session', undefined, {
        silent401: true,
      })
        .then(({ data }) => {
          if (cancelled) return
          setCsrfToken(data.csrfToken)
          setState({ status: 'authenticated', info: data })
        })
        .catch((err: unknown) => {
          if (cancelled) return
          if (isUnavailable(err)) {
            const delay = reconnectDelays[attempt]
            if (delay === undefined) {
              setState({ status: 'unavailable' })
              return
            }
            setState({ status: 'loading', attempt: attempt + 1 })
            timer = setTimeout(() => check(attempt + 1), delay)
            return
          }
          toAnonymous(
            err instanceof ApiError && err.code === 'SESSION_EXPIRED' ? 'expired' : undefined,
          )
        })
    }
    check(0)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      setUnauthorizedHandler(null)
    }
  }, [toAnonymous, reconnectDelays, checkVersion])

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setCheckVersion((v) => v + 1)
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const { data } = await request<{ data: AdminSessionInfo }>(
      'POST',
      '/v1/admin/auth/login',
      { email, password },
      { silent401: true },
    )
    setCsrfToken(data.csrfToken)
    setState({ status: 'authenticated', info: data })
  }, [])

  const logout = useCallback(async () => {
    try {
      await request('POST', '/v1/admin/auth/logout', undefined, { silent401: true })
    } finally {
      toAnonymous('logged_out')
    }
  }, [toAnonymous])

  const value = useMemo<AuthValue>(
    () => ({
      state,
      login,
      logout,
      can: (p) => state.status === 'authenticated' && state.info.admin.permissions.includes(p),
      retry,
    }),
    [state, login, logout, retry],
  )

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}
