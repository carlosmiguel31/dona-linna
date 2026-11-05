import { describe, expect, it } from 'vitest'
import {
  ASSIGNABLE_ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  adminLoginSchema,
  adminUpdateSchema,
  hasPermission,
  passwordPolicySchema,
} from '../src/index.js'

describe('RBAC', () => {
  it('OWNER tem todas as permissões', () => {
    for (const p of PERMISSIONS) expect(hasPermission('OWNER', p)).toBe(true)
  })
  it('MANAGER opera catálogo, estoque e pedidos, mas não administra a loja', () => {
    for (const p of ['catalog:write', 'inventory:write', 'orders:write', 'customers:read'] as const)
      expect(hasPermission('MANAGER', p)).toBe(true)
    for (const p of [
      'admins:manage',
      'settings:write',
      'payments:refund',
      'audit:read',
      'customers:write',
    ] as const)
      expect(hasPermission('MANAGER', p)).toBe(false)
  })
  it('VIEWER é somente leitura e não vê dados pessoais de clientes', () => {
    expect(ROLE_PERMISSIONS.VIEWER.every((p) => p.endsWith(':read'))).toBe(true)
    expect(hasPermission('VIEWER', 'customers:read')).toBe(false)
  })
  it('OWNER não é atribuível pela API', () => {
    expect(ASSIGNABLE_ROLES).not.toContain('OWNER')
    expect(adminUpdateSchema.safeParse({ role: 'OWNER' }).success).toBe(false)
    expect(adminUpdateSchema.safeParse({}).success).toBe(false)
    expect(adminUpdateSchema.safeParse({ role: 'VIEWER', extra: 1 }).success).toBe(false)
  })
})

describe('login e política de senha', () => {
  it('normaliza o e-mail e rejeita campos extras', () => {
    expect(adminLoginSchema.parse({ email: '  Ana@Exemplo.COM ', password: 'x' }).email).toBe(
      'ana@exemplo.com',
    )
    expect(
      adminLoginSchema.safeParse({ email: 'ana@exemplo.com', password: 'x', role: 'OWNER' })
        .success,
    ).toBe(false)
    expect(adminLoginSchema.safeParse({ email: 'nao-e-email', password: 'x' }).success).toBe(false)
    expect(adminLoginSchema.safeParse({ email: 'ana@exemplo.com', password: '' }).success).toBe(
      false,
    )
  })
  it('exige senha forte para novos administradores', () => {
    const policy = passwordPolicySchema('carolina@exemplo.com')
    expect(policy.safeParse('curta').success).toBe(false)
    expect(policy.safeParse('aaaaaaaaaaaaaaaa').success).toBe(false)
    expect(policy.safeParse(' com-espaco-no-inicio').success).toBe(false)
    expect(policy.safeParse('minha-senha-carolina-1').success).toBe(false)
    expect(policy.safeParse('x'.repeat(129)).success).toBe(false)
    expect(policy.safeParse('Bolsa-Gisa-Rose-2026').success).toBe(true)
  })
})
