import type { AdminSessionInfo, Permission } from '@dona-linna/shared'
import { createContext, useContext } from 'react'

export type AuthState =
  | { status: 'loading'; attempt?: number }
  /** API fora do ar (ex.: ainda iniciando no `pnpm dev`). Não é falta de sessão. */
  | { status: 'unavailable' }
  | { status: 'anonymous'; reason?: 'expired' | 'logged_out' }
  | { status: 'authenticated'; info: AdminSessionInfo }

export type AuthValue = {
  state: AuthState
  login(email: string, password: string): Promise<void>
  logout(): Promise<void>
  can(permission: Permission): boolean
  retry(): void
}

export const AuthCtx = createContext<AuthValue | null>(null)

export function useAuth(): AuthValue {
  const v = useContext(AuthCtx)
  if (!v) throw new Error('useAuth fora do AuthProvider')
  return v
}

/** Esperas entre tentativas quando a API ainda não responde (~30 s no total). */
export const RECONNECT_DELAYS_MS = [1000, 2000, 3000, 4000, 5000, 5000, 5000, 5000]
