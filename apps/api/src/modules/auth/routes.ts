import {
  adminLoginSchema,
  adminUpdateSchema,
  type AdminListItem,
  type AdminSessionInfo,
  type AdminSessionSummary,
} from '@dona-linna/shared'
import multipart from '@fastify/multipart'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { AppError } from '../../lib/app-error.js'
import { adminCollectionRoutes } from '../admin-catalog/collections.js'
import type { AdminCatalogDeps } from '../admin-catalog/context.js'
import { adminInventoryRoutes } from '../admin-catalog/inventory.js'
import { adminProductRoutes } from '../admin-catalog/products.js'
import { IMAGE_LIMITS } from '../media/images.js'
import { adminBannerRoutes } from '../commercial/banners.js'
import { adminCampaignRoutes, adminCouponRoutes } from '../commercial/campaigns-coupons.js'
import { adminSettingsRoutes } from '../commercial/settings-pages.js'
import { adminShippingOAuthRoutes, adminShippingRoutes } from '../shipping/routes.js'
import type { ShippingService } from '../shipping/service.js'
import { listAdmins, updateAdmin } from './admins.js'
import { audit, requestContext } from './audit.js'
import {
  csrfTokenFor,
  dummyPasswordHash,
  hashPassword,
  needsRehash,
  verifyPassword,
} from './crypto.js'
import {
  cookieName,
  cookieOptions,
  identityOf,
  registerAdminGuards,
  requirePermission,
  requireSession,
  type AuthConfig,
} from './plugin.js'
import {
  createSession,
  revokeAllSessions,
  revokeSession,
  validateSession,
  type ValidSession,
} from './sessions.js'
import { lockRemainingSeconds, recordFailure, resetThrottle, throttleKey } from './throttle.js'

const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha incorretos')
const tooManyAttempts = () =>
  new AppError(
    429,
    'TOO_MANY_ATTEMPTS',
    'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
  )

const idParams = z.object({ id: z.uuid() }).strict()

export type AdminRoutesConfig = AuthConfig & {
  catalog: Omit<AdminCatalogDeps, keyof AuthConfig>
  /** Rodada 05: estado do frete (OWNER); 05.1: início da conexão OAuth. */
  shipping?: ShippingService
}

/**
 * Rotas administrativas (plugin encapsulado). Não há cadastro público de
 * administradores. Catálogo, imagens e estoque: Rodada 01.C.
 */
export async function adminRoutes(app: FastifyInstance, cfg: AdminRoutesConfig) {
  const { prisma } = cfg
  const name = cookieName(cfg.secureCookies)
  const session = requireSession(cfg)
  const can = (p: Parameters<typeof requirePermission>[1]) => requirePermission(cfg, p)

  registerAdminGuards(app, cfg)
  // Multipart só dentro do plugin admin: 1 arquivo, poucos campos, 10 MB.
  await app.register(multipart, {
    limits: {
      fileSize: IMAGE_LIMITS.maxBytes,
      files: 1,
      fields: 5,
      fieldSize: 1000,
      parts: 10,
      headerPairs: 100,
    },
  })
  const catalogDeps: AdminCatalogDeps = { ...cfg, ...cfg.catalog }
  await adminProductRoutes(app, catalogDeps)
  await adminCollectionRoutes(app, catalogDeps)
  await adminInventoryRoutes(app, catalogDeps)
  // Rodada 03 — administração comercial.
  await adminBannerRoutes(app, catalogDeps)
  await adminCampaignRoutes(app, catalogDeps)
  await adminCouponRoutes(app, catalogDeps)
  await adminSettingsRoutes(app, catalogDeps)
  if (cfg.shipping) {
    adminShippingRoutes(app, cfg.shipping, [session, can('settings:write')])
    // Rodada 05.1: conexão OAuth (sessão + CSRF + settings:write, exclusiva da OWNER).
    adminShippingOAuthRoutes(app, { shipping: cfg.shipping, prisma }, [
      session,
      can('settings:write'),
    ])
  }

  function sessionInfo(s: ValidSession, token: string): AdminSessionInfo {
    return {
      admin: identityOf(s),
      session: {
        id: s.id,
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        idleExpiresAt: s.idleExpiresAt.toISOString(),
      },
      csrfToken: csrfTokenFor(cfg.secret, token),
    }
  }

  function setSessionCookie(reply: FastifyReply, token: string, s: ValidSession) {
    const maxAge = Math.max(0, Math.floor((s.expiresAt.getTime() - Date.now()) / 1000))
    reply.setCookie(name, token, cookieOptions(cfg.secureCookies, maxAge))
  }

  // --- Login --------------------------------------------------------------
  app.post(
    '/v1/admin/auth/login',
    // Limite por IP (memória do processo). O limite por conta é persistente (throttle.ts).
    { config: { rateLimit: { max: cfg.loginRateLimitPerMinute, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { email, password } = adminLoginSchema.parse(request.body)
      const key = throttleKey(email)

      if ((await lockRemainingSeconds(prisma, key)) > 0) {
        await audit(prisma, request, {
          event: 'login_locked',
          result: 'denied',
          metadata: { account: key.slice(0, 16) },
        })
        // Sem Retry-After exato: não revela por quanto tempo a conta está bloqueada.
        throw tooManyAttempts()
      }

      const admin = await prisma.adminUser.findUnique({ where: { email } })
      // Sempre verifica um hash (real ou fictício) para tempo de resposta semelhante.
      const ok = await verifyPassword(admin?.passwordHash ?? (await dummyPasswordHash()), password)

      if (!admin || !ok || admin.status !== 'active') {
        const locked = await recordFailure(prisma, key)
        await audit(prisma, request, {
          event: 'login_failed',
          result: 'failure',
          adminUserId: admin?.id ?? null,
          metadata: {
            reason: !admin ? 'unknown_account' : !ok ? 'wrong_password' : 'account_disabled',
            account: key.slice(0, 16),
            lockedSeconds: locked,
          },
        })
        throw invalidCredentials()
      }

      await resetThrottle(prisma, key)

      // Fixação de sessão: qualquer sessão trazida no cookie é revogada; sempre emitimos uma nova.
      const previous = await validateSession(prisma, request.cookies[name], cfg.policy)
      if (previous.status === 'valid')
        await revokeSession(prisma, previous.session.id, 'rotated_on_login')

      const ctx = requestContext(request)
      const { token, session: s } = await createSession(prisma, admin.id, cfg.policy, {
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
      await prisma.adminUser.update({
        where: { id: admin.id },
        data: {
          lastLoginAt: new Date(),
          ...(needsRehash(admin.passwordHash)
            ? { passwordHash: await hashPassword(password) }
            : {}),
        },
      })
      await audit(prisma, request, {
        event: 'login_succeeded',
        result: 'success',
        adminUserId: admin.id,
        metadata: { sessionId: s.id },
      })

      setSessionCookie(reply, token, s)
      return { data: sessionInfo(s, token) }
    },
  )

  // --- Sessão atual ---------------------------------------------------------
  app.get('/v1/admin/auth/session', { preHandler: session }, async (request) => {
    const { session: s, token } = request.auth!
    return { data: sessionInfo(s, token) }
  })

  app.post('/v1/admin/auth/logout', { preHandler: session }, async (request, reply) => {
    const { session: s } = request.auth!
    await revokeSession(prisma, s.id, 'logout')
    await audit(prisma, request, {
      event: 'logout',
      result: 'success',
      adminUserId: s.admin.id,
      metadata: { sessionId: s.id },
    })
    reply.clearCookie(name, cookieOptions(cfg.secureCookies))
    return reply.status(204).send()
  })

  app.get('/v1/admin/auth/sessions', { preHandler: session }, async (request) => {
    const { session: current } = request.auth!
    const rows = await prisma.adminSession.findMany({
      where: {
        adminUserId: current.admin.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        idleExpiresAt: { gt: new Date() },
      },
      orderBy: { lastActivityAt: 'desc' },
      select: { id: true, createdAt: true, lastActivityAt: true, expiresAt: true, userAgent: true },
    })
    const data: AdminSessionSummary[] = rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      lastActivityAt: r.lastActivityAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      userAgent: r.userAgent,
      current: r.id === current.id,
    }))
    return { data }
  })

  app.post('/v1/admin/auth/sessions/revoke-others', { preHandler: session }, async (request) => {
    const { session: s } = request.auth!
    const count = await revokeAllSessions(prisma, s.admin.id, 'revoked_by_owner_of_session', s.id)
    await audit(prisma, request, {
      event: 'sessions_revoked',
      result: 'success',
      adminUserId: s.admin.id,
      metadata: { count },
    })
    return { data: { revoked: count } }
  })

  app.delete('/v1/admin/auth/sessions/:id', { preHandler: session }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const { session: s } = request.auth!
    // Só revoga sessões do próprio administrador (outra pessoa → 404, sem revelar existência).
    const target = await prisma.adminSession.findFirst({ where: { id, adminUserId: s.admin.id } })
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Sessão não encontrada')
    const revoked = await revokeSession(prisma, id, 'revoked_by_owner_of_session')
    await audit(prisma, request, {
      event: 'session_revoked',
      result: 'success',
      adminUserId: s.admin.id,
      metadata: { sessionId: id, wasActive: revoked },
    })
    if (id === s.id) reply.clearCookie(name, cookieOptions(cfg.secureCookies))
    return reply.status(204).send()
  })

  // --- Dados do painel (somente leitura) ------------------------------------
  app.get('/v1/admin/catalog/summary', { preHandler: [session, can('catalog:read')] }, async () => {
    const [byStatus, variants, outOfStock] = await Promise.all([
      prisma.product.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.productVariant.count({ where: { status: 'active' } }),
      prisma.$queryRaw<{ n: bigint }[]>`
        SELECT COUNT(*) AS n FROM product_variants v LEFT JOIN inventory i ON i.variant_id = v.id
        WHERE v.status = 'active' AND COALESCE(i.on_hand - i.reserved, 0) <= 0`,
    ])
    const count = (st: string) => byStatus.find((b) => b.status === st)?._count._all ?? 0
    return {
      data: {
        products: { draft: count('draft'), active: count('active'), inactive: count('inactive') },
        activeVariants: variants,
        activeVariantsOutOfStock: Number(outOfStock[0]?.n ?? 0),
      },
    }
  })

  // --- Administradores (somente OWNER) --------------------------------------
  app.get('/v1/admin/admins', { preHandler: [session, can('admins:manage')] }, async () => {
    const rows = await listAdmins(prisma)
    const data: AdminListItem[] = rows.map((r) => ({
      ...r,
      lastLoginAt: r.lastLoginAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    }))
    return { data }
  })

  app.patch(
    '/v1/admin/admins/:id',
    { preHandler: [session, can('admins:manage')] },
    async (request) => {
      const { id } = idParams.parse(request.params)
      const input = adminUpdateSchema.parse(request.body)
      const actor = request.auth!.session.admin
      try {
        const r = await updateAdmin(prisma, actor.id, id, input)
        if (r.before.role !== r.after.role) {
          await audit(prisma, request, {
            event: 'admin_role_changed',
            result: 'success',
            adminUserId: actor.id,
            metadata: { targetId: id, from: r.before.role, to: r.after.role },
          })
        }
        if (r.before.status !== r.after.status) {
          await audit(prisma, request, {
            event: 'admin_status_changed',
            result: 'success',
            adminUserId: actor.id,
            metadata: { targetId: id, from: r.before.status, to: r.after.status },
          })
        }
        const item: AdminListItem = {
          ...r.after,
          lastLoginAt: r.after.lastLoginAt?.toISOString() ?? null,
          createdAt: r.after.createdAt.toISOString(),
        }
        return { data: item }
      } catch (err) {
        if (err instanceof AppError && (err.statusCode === 403 || err.code === 'LAST_OWNER')) {
          await audit(prisma, request, {
            event: 'access_denied',
            result: 'denied',
            adminUserId: actor.id,
            metadata: { targetId: id, reason: err.code },
          })
        }
        throw err
      }
    },
  )
}
