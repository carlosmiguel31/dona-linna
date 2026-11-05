import {
  adminEmailSchema,
  adminNameSchema,
  passwordPolicySchema,
  type AdminRole,
  type AdminUpdateInput,
} from '@dona-linna/shared'
import { z } from 'zod'
import type { PrismaClient } from '../../generated/prisma/client.js'
import { AppError } from '../../lib/app-error.js'
import { hashPassword } from './crypto.js'
import { revokeAllSessions } from './sessions.js'

export type CreateAdminInput = { name: string; email: string; password: string; role: AdminRole }

/**
 * Cria um administrador. Usado SOMENTE pelo comando local `pnpm admin:create`
 * (não existe endpoint público de cadastro).
 * Regras:
 *  - o primeiro administrador do sistema é obrigatoriamente OWNER (bootstrap);
 *  - depois disso, NÃO é possível criar novos OWNERs por este caminho.
 */
export async function createAdmin(prisma: PrismaClient, input: CreateAdminInput) {
  const email = adminEmailSchema.parse(input.email)
  const name = adminNameSchema.parse(input.name)
  passwordPolicySchema(email).parse(input.password)
  const role = z.enum(['OWNER', 'MANAGER', 'VIEWER']).parse(input.role)

  const total = await prisma.adminUser.count()
  if (total === 0 && role !== 'OWNER') {
    throw new AppError(409, 'CONFLICT', 'O primeiro administrador precisa ser OWNER')
  }
  if (total > 0 && role === 'OWNER') {
    throw new AppError(
      409,
      'CONFLICT',
      'Já existe administrador cadastrado: novos OWNERs não podem ser criados por este comando',
    )
  }

  const passwordHash = await hashPassword(input.password)
  try {
    return await prisma.adminUser.create({
      data: { name, email, passwordHash, role },
      select: { id: true, name: true, email: true, role: true, status: true, createdAt: true },
    })
  } catch (err) {
    if ((err as { code?: string }).code === 'P2002') {
      throw new AppError(409, 'CONFLICT', 'Já existe um administrador com este e-mail')
    }
    throw err
  }
}

export async function listAdmins(prisma: PrismaClient) {
  return prisma.adminUser.findMany({
    orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      status: true,
      lastLoginAt: true,
      createdAt: true,
    },
  })
}

/**
 * Altera papel/status de OUTRO administrador. Regras (além da permissão admins:manage):
 *  - ninguém altera o próprio papel ou status (impede autoescalada e autobloqueio);
 *  - OWNER não pode ser atribuído pela API (schema aceita só MANAGER/VIEWER);
 *  - o último OWNER ativo não pode ser rebaixado nem desativado (também garantido por trigger);
 *  - sessões do alvo são revogadas quando o papel ou o status muda.
 */
export async function updateAdmin(
  prisma: PrismaClient,
  actorId: string,
  targetId: string,
  input: AdminUpdateInput,
) {
  if (actorId === targetId) {
    throw new AppError(403, 'FORBIDDEN', 'Não é permitido alterar o próprio papel ou status')
  }
  return prisma.$transaction(async (tx) => {
    // Trava as linhas de OWNER ativos para evitar duas rebaixas simultâneas.
    await tx.$queryRaw`SELECT id FROM admin_users WHERE role = 'OWNER' AND status = 'active' FOR UPDATE`
    const target = await tx.adminUser.findUnique({ where: { id: targetId } })
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Administrador não encontrado')

    const nextRole = input.role ?? target.role
    const nextStatus = input.status ?? target.status
    const losesOwner =
      target.role === 'OWNER' &&
      target.status === 'active' &&
      (nextRole !== 'OWNER' || nextStatus !== 'active')
    if (losesOwner) {
      const activeOwners = await tx.adminUser.count({ where: { role: 'OWNER', status: 'active' } })
      if (activeOwners <= 1)
        throw new AppError(409, 'LAST_OWNER', 'Não é possível remover o último OWNER ativo')
    }

    const updated = await tx.adminUser.update({
      where: { id: targetId },
      data: { role: nextRole, status: nextStatus },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
      },
    })
    let revoked = 0
    if (nextRole !== target.role || nextStatus !== target.status) {
      revoked = await revokeAllSessions(
        tx as unknown as PrismaClient,
        targetId,
        nextStatus !== target.status ? 'admin_status_changed' : 'admin_role_changed',
      )
    }
    return {
      before: { role: target.role, status: target.status },
      after: updated,
      revokedSessions: revoked,
    }
  })
}
