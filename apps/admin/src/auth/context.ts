import type { AdminSessionInfo, Permission } from '@dona-linna/shared'
import { createContext, useContext } from 'react'

export type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous'; reason?: 'expired' | 'logged_out' }
  | { status: 'authenticated'; info: AdminSessionInfo }

export type AuthValue = {
  state: AuthState
  login(email: string, password: string): Promise<void>
  logout(): Promise<void>
  can(permission: Permission): boolean
}

export const AuthCtx = createContext<AuthValue | null>(null)

export function useAuth(): AuthValue {
  const v = useContext(AuthCtx)
  if (!v) throw new Error('useAuth fora do AuthProvider')
  return v
}
