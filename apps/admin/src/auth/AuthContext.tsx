import type { AdminSessionInfo } from '@dona-linna/shared'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ApiError, request, setCsrfToken, setUnauthorizedHandler } from '../lib/api'
import { AuthCtx, type AuthState, type AuthValue } from './context'

/**
 * Nada do painel é renderizado antes de o SERVIDOR confirmar a sessão
 * (GET /v1/admin/auth/session). Papel e permissões vêm da API.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })

  const toAnonymous = useCallback((reason?: 'expired' | 'logged_out') => {
    setCsrfToken(null)
    setState(reason ? { status: 'anonymous', reason } : { status: 'anonymous' })
  }, [])

  useEffect(() => {
    setUnauthorizedHandler((code) =>
      toAnonymous(code === 'SESSION_EXPIRED' ? 'expired' : undefined),
    )
    let cancelled = false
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
        toAnonymous(
          err instanceof ApiError && err.code === 'SESSION_EXPIRED' ? 'expired' : undefined,
        )
      })
    return () => {
      cancelled = true
      setUnauthorizedHandler(null)
    }
  }, [toAnonymous])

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
    }),
    [state, login, logout],
  )

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}
