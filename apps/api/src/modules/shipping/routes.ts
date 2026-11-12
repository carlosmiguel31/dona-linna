import { shippingQuoteRequestSchema } from '@dona-linna/shared'
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify'
import { z } from 'zod'
import { MELHOR_ENVIO_CALLBACK_PATH } from '../../config/env.js'
import type { PrismaClient } from '../../generated/prisma/client.js'
import { AppError } from '../../lib/app-error.js'
import { audit } from '../auth/audit.js'
import type { OAuthCompletion, OAuthOutcome, ShippingService } from './service.js'

/**
 * POST /v1/store/shipping/quote — pública, sem efeitos. Recebe só CEP de destino e itens
 * (slug, SKU, quantidade). Peso, medidas, preço e origem vêm do servidor.
 */
export async function shippingPublicRoutes(
  app: FastifyInstance,
  opts: { shipping: ShippingService; rateLimitPerMinute: number },
) {
  app.post(
    '/v1/store/shipping/quote',
    {
      bodyLimit: 8 * 1024,
      config: { rateLimit: { max: opts.rateLimitPerMinute, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store')
      const body = shippingQuoteRequestSchema.parse(request.body ?? {})
      return { data: await opts.shipping.quote(body) }
    },
  )
}

/** Estado operacional do frete (OWNER). Nunca devolve tokens nem segredos. */
export function adminShippingRoutes(
  app: FastifyInstance,
  shipping: ShippingService,
  /** [sessão, permissão settings:write] — mesma ordem das demais rotas administrativas. */
  ownerOnly: preHandlerHookHandler[],
) {
  app.get('/v1/admin/shipping/status', { preHandler: ownerOnly }, async () => ({
    data: await shipping.status(),
  }))
}

/**
 * POST /v1/admin/shipping/oauth/start — OWNER, sessão + CSRF (origem e token) + settings:write.
 * Devolve só a URL oficial de autorização; o painel navega até ela (redirecionamento real).
 */
export function adminShippingOAuthRoutes(
  app: FastifyInstance,
  deps: { shipping: ShippingService; prisma: PrismaClient },
  ownerOnly: preHandlerHookHandler[],
) {
  app.post(
    '/v1/admin/shipping/oauth/start',
    { preHandler: ownerOnly, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request) => {
      const admin = request.auth!.session.admin
      // Defesa em profundidade: settings:write já é exclusiva da OWNER.
      if (admin.role !== 'OWNER') throw new AppError(403, 'FORBIDDEN', 'Apenas a proprietária')
      const started = deps.shipping.startAuthorization(admin.id)
      await audit(deps.prisma, request, {
        event: 'settings_updated',
        result: 'success',
        adminUserId: admin.id,
        metadata: { area: 'melhor_envio_oauth', step: 'authorization_started' },
      })
      return { data: started }
    },
  )
}

/** Resultado público levado ao painel (genérico; nunca code, state ou tokens). */
export const RETURN_RESULT: Record<OAuthOutcome, 'connected' | 'denied' | 'expired' | 'failed'> = {
  connected: 'connected',
  denied: 'denied',
  expired: 'expired',
  replayed: 'failed',
  invalid_state: 'failed',
  failed: 'failed',
}

export function buildReturnUrl(base: string, outcome: OAuthOutcome): string {
  const u = new URL(base)
  u.search = ''
  u.searchParams.set('melhorEnvio', RETURN_RESULT[outcome])
  return u.toString()
}

/**
 * Resultado da auditoria do callback:
 *  - conectado → success;
 *  - recusa explícita da proprietária no Melhor Envio → denied (mesmo com administradora);
 *  - state ausente/inválido/expirado/repetido (sem administradora válida) → denied;
 *  - falha técnica ligada a uma administradora (troca recusada, indisponível, OWNER inativa) → failure.
 */
export function auditResultOf(r: OAuthCompletion): 'success' | 'failure' | 'denied' {
  if (r.outcome === 'connected') return 'success'
  if (r.outcome === 'denied') return 'denied'
  if (!r.adminUserId) return 'denied'
  return 'failure'
}

const callbackQuery = z.object({
  code: z.string().max(4096).optional(),
  state: z.string().max(512).optional(),
  error: z.string().max(200).optional(),
})

/**
 * GET /v1/shipping/melhor-envio/oauth/callback — destino do redirecionamento do Melhor Envio.
 * Sem cookie administrativo (o cookie é SameSite=Strict e não chegaria de outro site): a
 * autorização vale para a OWNER associada ao state. Limitado por IP, sem cache, e a query
 * (code/state) nunca vai para logs (lib/logger.ts) nem para a URL final.
 */
export async function shippingOAuthCallbackRoutes(
  app: FastifyInstance,
  opts: {
    shipping: ShippingService
    prisma: PrismaClient
    returnUrl: string | undefined
    rateLimitPerMinute: number
  },
) {
  app.get(
    MELHOR_ENVIO_CALLBACK_PATH,
    { config: { rateLimit: { max: opts.rateLimitPerMinute, timeWindow: '1 minute' } } },
    async (request: FastifyRequest, reply) => {
      reply.header('cache-control', 'no-store')
      reply.header('pragma', 'no-cache')
      reply.header('referrer-policy', 'no-referrer')
      const parsed = callbackQuery.safeParse(request.query ?? {})
      const q = parsed.success ? parsed.data : {}
      const r = await opts.shipping.completeAuthorization(q)
      await audit(opts.prisma, request, {
        event: 'settings_updated',
        result: auditResultOf(r),
        adminUserId: r.adminUserId,
        metadata: {
          area: 'melhor_envio_oauth',
          step: r.outcome === 'connected' ? 'authorization_completed' : 'authorization_failed',
          outcome: r.outcome,
          reason: r.reason,
        },
      })
      request.log.info(
        { shipping: 'oauth_callback', outcome: r.outcome, reason: r.reason },
        'retorno da autorização do Melhor Envio',
      )
      if (!opts.returnUrl) {
        return reply
          .status(r.outcome === 'connected' ? 200 : 400)
          .type('text/plain; charset=utf-8')
          .send(
            r.outcome === 'connected'
              ? 'Melhor Envio conectado. Volte ao painel.'
              : 'Não foi possível concluir a conexão com o Melhor Envio. Volte ao painel e tente novamente.',
          )
      }
      return reply.redirect(buildReturnUrl(opts.returnUrl, r.outcome), 303)
    },
  )
}
