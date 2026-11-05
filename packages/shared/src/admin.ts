import { z } from 'zod'

/**
 * Papéis e permissões administrativas (RBAC).
 * A API é a única autoridade: o painel usa estas listas só para esconder o que
 * não pode ser usado. Toda rota protegida verifica a permissão no servidor.
 */

export const ADMIN_ROLES = ['OWNER', 'MANAGER', 'VIEWER'] as const
export type AdminRole = (typeof ADMIN_ROLES)[number]

/** Papéis que podem ser atribuídos por requisição à API. OWNER nunca. */
export const ASSIGNABLE_ROLES = ['MANAGER', 'VIEWER'] as const

export const PERMISSIONS = [
  'catalog:read',
  'catalog:write',
  'inventory:read',
  'inventory:write',
  'orders:read',
  'orders:write',
  'customers:read',
  'customers:write',
  'payments:refund',
  'reports:read',
  'marketing:read',
  'marketing:write',
  'settings:read',
  'settings:write',
  'admins:manage',
  'audit:read',
] as const
export type Permission = (typeof PERMISSIONS)[number]

const READ_ONLY: Permission[] = [
  'catalog:read',
  'inventory:read',
  'orders:read',
  'reports:read',
  'marketing:read',
  'settings:read',
]

export const ROLE_PERMISSIONS: Record<AdminRole, readonly Permission[]> = {
  /** Responsável principal: tudo. */
  OWNER: PERMISSIONS,
  /** Operação do dia a dia; sem administradores, configurações, reembolsos, auditoria ou exclusão de clientes. */
  /** Rodada 03: também banners, campanhas e cupons (marketing:write). Configurações e textos
   *  institucionais (settings:write) ficam só com OWNER. */
  MANAGER: [
    ...READ_ONLY,
    'catalog:write',
    'inventory:write',
    'orders:write',
    'customers:read',
    'marketing:write',
  ],
  /** Somente leitura operacional; sem dados pessoais de clientes. */
  VIEWER: READ_ONLY,
}

export const ROLE_LABEL: Record<AdminRole, string> = {
  OWNER: 'Proprietária(o)',
  MANAGER: 'Gestão',
  VIEWER: 'Consulta',
}

export function hasPermission(role: AdminRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission)
}

// --- Validação ---------------------------------------------------------------

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export const adminEmailSchema = z
  .string({ error: 'Informe o e-mail' })
  .trim()
  .min(1, 'Informe o e-mail')
  .max(254, 'E-mail muito longo')
  .transform(normalizeEmail)
  .pipe(z.email({ error: 'E-mail inválido' }))

/** Login: não aplica política de senha (só limites), para não vazar regras nem bloquear senhas antigas. */
export const adminLoginSchema = z
  .object({
    email: adminEmailSchema,
    password: z
      .string({ error: 'Informe a senha' })
      .min(1, 'Informe a senha')
      .max(256, 'Senha muito longa'),
  })
  .strict()

export type AdminLoginInput = z.infer<typeof adminLoginSchema>

export const PASSWORD_POLICY = { minLength: 12, maxLength: 128 } as const

/** Política para novas senhas (bootstrap e futuras trocas). */
export function passwordPolicySchema(email?: string) {
  return z
    .string()
    .min(
      PASSWORD_POLICY.minLength,
      `A senha deve ter ao menos ${PASSWORD_POLICY.minLength} caracteres`,
    )
    .max(
      PASSWORD_POLICY.maxLength,
      `A senha deve ter no máximo ${PASSWORD_POLICY.maxLength} caracteres`,
    )
    .refine((p) => p.trim() === p, 'A senha não pode começar ou terminar com espaço')
    .refine((p) => new Set(p).size >= 6, 'A senha é repetitiva demais')
    .refine((p) => {
      if (!email) return true
      const local = normalizeEmail(email).split('@')[0] ?? ''
      return local.length < 4 || !p.toLowerCase().includes(local)
    }, 'A senha não pode conter o e-mail')
}

export const adminNameSchema = z
  .string()
  .trim()
  .min(1, 'Informe o nome')
  .max(120, 'Nome muito longo')

export const adminUpdateSchema = z
  .object({
    role: z.enum(ASSIGNABLE_ROLES).optional(),
    status: z.enum(['active', 'disabled']).optional(),
  })
  .strict()
  .refine((u) => u.role !== undefined || u.status !== undefined, 'Nada a alterar')

export type AdminUpdateInput = z.infer<typeof adminUpdateSchema>

// --- Contratos ---------------------------------------------------------------

export type AdminIdentity = {
  id: string
  name: string
  email: string
  role: AdminRole
  permissions: Permission[]
}

export type AdminSessionInfo = {
  admin: AdminIdentity
  session: { id: string; createdAt: string; expiresAt: string; idleExpiresAt: string }
  /** Enviar no cabeçalho x-csrf-token em requisições que alteram estado. Guardar só em memória. */
  csrfToken: string
}

export type AdminSessionSummary = {
  id: string
  createdAt: string
  lastActivityAt: string
  expiresAt: string
  userAgent: string | null
  current: boolean
}

export type AdminListItem = {
  id: string
  name: string
  email: string
  role: AdminRole
  status: 'active' | 'disabled'
  lastLoginAt: string | null
  createdAt: string
}

export const CSRF_HEADER = 'x-csrf-token'
