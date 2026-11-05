import {
  CSRF_HEADER,
  ROLE_PERMISSIONS,
  hasPermission,
  type AdminIdentity,
  type Permission,
} from '@dona-linna/shared'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { PrismaClient } from '../../generated/prisma/client.js'
import { AppError } from '../../lib/app-error.js'
import { audit } from './audit.js'
import { csrfTokenFor, safeEqual } from './crypto.js'
import { validateSession, type SessionPolicy, type ValidSession } from './sessions.js'

export type AuthConfig = {
  prisma: PrismaClient
  secret: string
  adminOrigins: string[]
  policy: SessionPolicy
  /** true em produção: cookie Secure + prefixo __Host- */
  secureCookies: boolean
  loginRateLimitPerMinute: number
}

export type AuthContext = { session: ValidSession; token: string; identity: AdminIdentity }

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext
  }
}

export function cookieName(secure: boolean): string {
  // __Host-: o navegador exige Secure, Path=/ e nenhum Domain — impede injeção por subdomínio.
  return secure ? '__Host-dl_admin' : 'dl_admin'
}

export function cookieOptions(secure: boolean, maxAgeSeconds?: number) {
  return {
    httpOnly: true,
    secure,
    sameSite: 'strict' as const,
    path: '/',
    ...(maxAgeSeconds !== undefined ? { maxAge: maxAgeSeconds } : {}),
  }
}

export function identityOf(session: ValidSession): AdminIdentity {
  return { ...session.admin, permissions: [...ROLE_PERMISSIONS[session.admin.role]] }
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** Origem da requisição: Origin, ou a origem do Referer como alternativa. */
export function requestOrigin(request: FastifyRequest): string | null {
  const origin = request.headers.origin
  if (typeof origin === 'string' && origin !== 'null') return origin
  const referer = request.headers.referer
  if (typeof referer === 'string') {
    try {
      return new URL(referer).origin
    } catch {
      return null
    }
  }
  return null
}

const unauthorized = (code: 'UNAUTHORIZED' | 'SESSION_EXPIRED' = 'UNAUTHORIZED') =>
  new AppError(
    401,
    code,
    code === 'SESSION_EXPIRED' ? 'Sessão expirada. Entre novamente.' : 'Autenticação necessária',
  )

/**
 * Proteções comuns a /v1/admin/*:
 *  - Cache-Control: no-store em todas as respostas;
 *  - verificação de origem em métodos que alteram estado (CSRF, camada 1).
 */
export function registerAdminGuards(app: FastifyInstance, cfg: AuthConfig) {
  app.addHook('onSend', async (_request, reply) => {
    reply.header('cache-control', 'no-store')
    reply.header('pragma', 'no-cache')
  })

  app.addHook('onRequest', async (request) => {
    if (!UNSAFE.has(request.method)) return
    const origin = requestOrigin(request)
    if (!origin || !cfg.adminOrigins.includes(origin)) {
      await audit(cfg.prisma, request, {
        event: 'csrf_rejected',
        result: 'denied',
        metadata: {
          reason: origin ? 'origin_not_allowed' : 'origin_missing',
          origin: origin ?? null,
          route: request.url.split('?')[0] ?? '',
        },
      })
      throw new AppError(403, 'CSRF_REJECTED', 'Origem não autorizada')
    }
  })
}

/** preHandler: exige sessão válida; em métodos que alteram estado, exige também o token CSRF (camada 2). */
export function requireSession(cfg: AuthConfig) {
  const name = cookieName(cfg.secureCookies)
  return async function (request: FastifyRequest, reply: FastifyReply) {
    const token = request.cookies[name]
    const lookup = await validateSession(cfg.prisma, token, cfg.policy)
    if (lookup.status !== 'valid') {
      reply.clearCookie(name, cookieOptions(cfg.secureCookies))
      throw unauthorized(lookup.status === 'expired' ? 'SESSION_EXPIRED' : 'UNAUTHORIZED')
    }
    if (UNSAFE.has(request.method)) {
      const sent = request.headers[CSRF_HEADER]
      if (typeof sent !== 'string' || !safeEqual(sent, csrfTokenFor(cfg.secret, token!))) {
        await audit(cfg.prisma, request, {
          event: 'csrf_rejected',
          result: 'denied',
          adminUserId: lookup.session.admin.id,
          metadata: { reason: 'csrf_token_invalid', route: request.url.split('?')[0] ?? '' },
        })
        throw new AppError(
          403,
          'CSRF_REJECTED',
          'Token de segurança inválido. Recarregue a página.',
        )
      }
    }
    request.auth = { session: lookup.session, token: token!, identity: identityOf(lookup.session) }
  }
}

/** preHandler: exige a permissão no papel do administrador (decidido no servidor). */
export function requirePermission(cfg: AuthConfig, permission: Permission) {
  return async function (request: FastifyRequest) {
    const auth = request.auth
    if (!auth) throw unauthorized()
    if (!hasPermission(auth.session.admin.role, permission)) {
      await audit(cfg.prisma, request, {
        event: 'access_denied',
        result: 'denied',
        adminUserId: auth.session.admin.id,
        metadata: {
          permission,
          role: auth.session.admin.role,
          route: request.url.split('?')[0] ?? '',
        },
      })
      throw new AppError(403, 'FORBIDDEN', 'Você não tem permissão para esta ação')
    }
  }
}
