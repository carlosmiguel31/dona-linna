import type { AdminRole } from '@dona-linna/shared'
import type { PrismaClient } from '../../generated/prisma/client.js'
import { generateSessionToken, sha256Hex, SESSION_TOKEN_PATTERN } from './crypto.js'

export type SessionPolicy = { idleMinutes: number; absoluteHours: number }

/** A atividade só é regravada se passou mais que isto (reduz escrita no banco). */
const TOUCH_INTERVAL_MS = 60_000

export type ValidSession = {
  id: string
  tokenHash: string
  createdAt: Date
  expiresAt: Date
  idleExpiresAt: Date
  admin: { id: string; name: string; email: string; role: AdminRole }
}

export type SessionLookup =
  | { status: 'valid'; session: ValidSession }
  | { status: 'expired'; adminUserId: string }
  | { status: 'invalid'; adminUserId?: string }

export async function createSession(
  prisma: PrismaClient,
  adminUserId: string,
  policy: SessionPolicy,
  ctx: { ip: string | null; userAgent: string | null },
): Promise<{ token: string; session: ValidSession }> {
  const token = generateSessionToken()
  const now = Date.now()
  const expiresAt = new Date(now + policy.absoluteHours * 3_600_000)
  const idleExpiresAt = new Date(Math.min(now + policy.idleMinutes * 60_000, expiresAt.getTime()))
  const s = await prisma.adminSession.create({
    data: {
      adminUserId,
      tokenHash: sha256Hex(token),
      createdAt: new Date(now),
      lastActivityAt: new Date(now),
      idleExpiresAt,
      expiresAt,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    },
    include: { admin: { select: { id: true, name: true, email: true, role: true } } },
  })
  return {
    token,
    session: {
      id: s.id,
      tokenHash: s.tokenHash,
      createdAt: s.createdAt,
      expiresAt,
      idleExpiresAt,
      admin: s.admin,
    },
  }
}

/**
 * Valida o token do cookie. Rejeita token malformado, desconhecido, revogado,
 * expirado (inatividade ou absoluto) e de administrador desativado.
 * Sessão válida tem a inatividade renovada (nunca além da expiração absoluta).
 */
export async function validateSession(
  prisma: PrismaClient,
  token: string | undefined,
  policy: SessionPolicy,
): Promise<SessionLookup> {
  if (!token || !SESSION_TOKEN_PATTERN.test(token)) return { status: 'invalid' }
  const tokenHash = sha256Hex(token)
  const s = await prisma.adminSession.findUnique({
    where: { tokenHash },
    include: { admin: { select: { id: true, name: true, email: true, role: true, status: true } } },
  })
  if (!s || s.revokedAt) return { status: 'invalid', ...(s ? { adminUserId: s.adminUserId } : {}) }

  const now = new Date()
  if (s.expiresAt <= now || s.idleExpiresAt <= now) {
    await revokeSession(prisma, s.id, s.expiresAt <= now ? 'expired_absolute' : 'expired_idle')
    return { status: 'expired', adminUserId: s.adminUserId }
  }
  if (s.admin.status !== 'active') {
    await revokeSession(prisma, s.id, 'admin_disabled')
    return { status: 'invalid', adminUserId: s.adminUserId }
  }

  let idleExpiresAt = s.idleExpiresAt
  if (now.getTime() - s.lastActivityAt.getTime() > TOUCH_INTERVAL_MS) {
    idleExpiresAt = new Date(
      Math.min(now.getTime() + policy.idleMinutes * 60_000, s.expiresAt.getTime()),
    )
    await prisma.adminSession.updateMany({
      where: { id: s.id, revokedAt: null },
      data: { lastActivityAt: now, idleExpiresAt },
    })
  }

  const { status: _status, ...admin } = s.admin
  return {
    status: 'valid',
    session: {
      id: s.id,
      tokenHash,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      idleExpiresAt,
      admin,
    },
  }
}

/** Revoga uma sessão (idempotente). Retorna true se estava ativa. */
export async function revokeSession(
  prisma: PrismaClient,
  sessionId: string,
  reason: string,
): Promise<boolean> {
  const r = await prisma.adminSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason.slice(0, 40) },
  })
  return r.count > 0
}

/** Revoga todas as sessões ativas de um administrador (opcionalmente mantendo uma). */
export async function revokeAllSessions(
  prisma: PrismaClient,
  adminUserId: string,
  reason: string,
  exceptSessionId?: string,
): Promise<number> {
  const r = await prisma.adminSession.updateMany({
    where: {
      adminUserId,
      revokedAt: null,
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
    },
    data: { revokedAt: new Date(), revokedReason: reason.slice(0, 40) },
  })
  return r.count
}
