import type { FastifyRequest } from 'fastify'
import type { PrismaClient } from '../../generated/prisma/client.js'

export type AuditEvent =
  | 'login_succeeded'
  | 'login_failed'
  | 'login_locked'
  | 'logout'
  | 'session_revoked'
  | 'sessions_revoked'
  | 'access_denied'
  | 'csrf_rejected'
  | 'admin_created'
  | 'admin_role_changed'
  | 'admin_status_changed'

export type AuditEntry = {
  event: AuditEvent
  result: 'success' | 'failure' | 'denied'
  adminUserId?: string | null
  metadata?: Record<string, string | number | boolean | null>
}

/** Chaves que NUNCA podem ir para a auditoria (defesa contra uso indevido). */
const FORBIDDEN_KEY = /pass|senha|token|cookie|secret|hash|authorization|csrf/i

export function sanitizeMetadata(
  meta: AuditEntry['metadata'] = {},
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {}
  for (const [k, v] of Object.entries(meta)) {
    if (FORBIDDEN_KEY.test(k)) throw new Error(`auditoria: metadado proibido "${k}"`)
    out[k] = typeof v === 'string' ? v.slice(0, 200) : v
  }
  return out
}

export function requestContext(request: FastifyRequest) {
  const ua = request.headers['user-agent']
  return {
    requestId: request.id.slice(0, 64),
    ip: request.ip.slice(0, 64),
    userAgent: typeof ua === 'string' ? ua.slice(0, 255) : null,
  }
}

/**
 * Registra um evento de auditoria. Falha de auditoria é registrada no log, mas
 * não derruba a resposta (exceto metadado proibido, que é erro de programação).
 */
export async function audit(
  prisma: PrismaClient,
  request: FastifyRequest,
  entry: AuditEntry,
): Promise<void> {
  const metadata = sanitizeMetadata(entry.metadata)
  try {
    await prisma.adminAuditLog.create({
      data: {
        event: entry.event,
        result: entry.result,
        adminUserId: entry.adminUserId ?? null,
        metadata,
        ...requestContext(request),
      },
    })
  } catch (err) {
    request.log.error({ err, event: entry.event }, 'falha ao gravar auditoria')
  }
}

/**
 * Ponto de extensão para mudanças administrativas críticas das próximas rodadas
 * (preços, estoque, pedidos, reembolsos): registrar SEMPRE com o ator e o alvo.
 * Ex.: auditChange(prisma, req, admin.id, 'admin_role_changed', { targetId, from, to })
 */
export function auditChange(
  prisma: PrismaClient,
  request: FastifyRequest,
  adminUserId: string,
  event: AuditEvent,
  metadata: NonNullable<AuditEntry['metadata']>,
) {
  return audit(prisma, request, { event, result: 'success', adminUserId, metadata })
}
