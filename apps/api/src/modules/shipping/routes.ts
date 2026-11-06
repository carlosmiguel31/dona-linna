import { shippingQuoteRequestSchema } from '@dona-linna/shared'
import type { FastifyInstance, preHandlerHookHandler } from 'fastify'
import type { ShippingService } from './service.js'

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
