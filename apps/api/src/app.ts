import { randomUUID } from 'node:crypto'
import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import { BRAND, CATALOG_SCOPE } from '@dona-linna/shared'
import Fastify, { type FastifyInstance } from 'fastify'
import type { Env } from './config/env.js'
import type { Database } from './lib/database.js'
import { buildLoggerOptions } from './lib/logger.js'
import { registerErrorHandling } from './plugins/errors.js'
import { adminRoutes } from './modules/auth/routes.js'
import { catalogRoutes } from './modules/catalog/routes.js'
import { checkoutRoutes } from './modules/checkout/quote.js'
import { shippingOAuthCallbackRoutes, shippingPublicRoutes } from './modules/shipping/routes.js'
import { createShippingService } from './modules/shipping/service.js'
import { commercialPublicRoutes } from './modules/commercial/public.js'
import { createAssetUrlBuilder } from './modules/catalog/serializers.js'
import { assetsBaseUrlFor, createStorage } from './modules/media/factory.js'
import { localMediaRoutes } from './modules/media/service.js'
import type { StorageDriver } from './modules/media/storage.js'
import { createStorefrontNotifier } from './lib/revalidate.js'
import { healthRoutes } from './routes/health.js'

export type AppDeps = {
  env: Env
  db: Database
  /** Somente testes: recebe os logs JSON (com a mesma redação de produção). */
  logStream?: { write(line: string): void }
  /** Somente testes: substitui o armazenamento de imagens e o fetch do aviso ao storefront. */
  storage?: StorageDriver
  fetchImpl?: typeof fetch
  /** Somente testes: fetch simulado do Melhor Envio (nunca rede real em testes). */
  shippingFetch?: typeof fetch
  shippingSleep?: (ms: number) => Promise<void>
}

export async function buildApp({
  env,
  db,
  logStream,
  storage: storageOverride,
  fetchImpl,
  shippingFetch,
  shippingSleep,
}: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: buildLoggerOptions(env, logStream),
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 1_048_576, // 1 MiB para JSON; uploads multipart têm limite próprio (10 MB) nas rotas admin
    genReqId: (req) => {
      const incoming = req.headers['x-request-id']
      return typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming)
        ? incoming
        : randomUUID()
    },
  })

  app.addHook('onSend', async (request, reply) => {
    reply.header('x-request-id', request.id)
  })

  await app.register(helmet, { global: true })
  // Lista explícita (nunca curinga) — credenciais só para origens conhecidas.
  const corsOrigins = [...new Set([...env.CORS_ORIGINS, ...env.ADMIN_ORIGINS])]
  await app.register(cors, {
    origin: corsOrigins.length > 0 ? corsOrigins : false,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['content-type', 'x-csrf-token', 'x-request-id', 'idempotency-key'],
    exposedHeaders: ['x-request-id', 'idempotent-replayed'],
  })
  await app.register(cookie)
  await app.register(rateLimit, {
    max: env.RATE_LIMIT_MAX,
    timeWindow: env.RATE_LIMIT_WINDOW_MS,
  })

  registerErrorHandling(app)

  app.get('/', async () => ({
    name: `${BRAND.name} API`,
    catalogScope: CATALOG_SCOPE,
    round: '05.1-melhor-envio-oauth',
  }))

  const storage = storageOverride ?? createStorage(env)
  const assetsBaseUrl = assetsBaseUrlFor(env)
  const notify = createStorefrontNotifier(
    env.STOREFRONT_REVALIDATE_URL,
    env.REVALIDATE_SECRET,
    app.log,
    fetchImpl,
  )

  await app.register(healthRoutes, { db })
  if (storage.kind === 'local') await app.register(localMediaRoutes, { storage })
  await app.register(catalogRoutes, { prisma: db.prisma, assetsBaseUrl })
  await app.register(commercialPublicRoutes, { prisma: db.prisma, assetsBaseUrl })
  const shipping = createShippingService({
    env,
    prisma: db.prisma,
    log: app.log,
    ...(shippingFetch ? { fetchImpl: shippingFetch } : {}),
    ...(shippingSleep ? { sleep: shippingSleep } : {}),
  })
  await app.register(checkoutRoutes, {
    prisma: db.prisma,
    assetUrl: createAssetUrlBuilder(assetsBaseUrl),
    rateLimitPerMinute: env.CHECKOUT_QUOTE_RATE_LIMIT_PER_MINUTE,
    shipping,
  })
  await app.register(shippingOAuthCallbackRoutes, {
    shipping,
    prisma: db.prisma,
    returnUrl: env.MELHOR_ENVIO_ADMIN_RETURN_URL,
    rateLimitPerMinute: env.MELHOR_ENVIO_OAUTH_CALLBACK_RATE_LIMIT_PER_MINUTE,
  })
  await app.register(shippingPublicRoutes, {
    shipping,
    rateLimitPerMinute: env.SHIPPING_QUOTE_RATE_LIMIT_PER_MINUTE,
  })
  // Plugin encapsulado: hooks de no-store e verificação de origem valem só para /v1/admin/*.
  await app.register(adminRoutes, {
    prisma: db.prisma,
    secret: env.ADMIN_SESSION_SECRET,
    adminOrigins: env.ADMIN_ORIGINS,
    policy: {
      idleMinutes: env.ADMIN_SESSION_IDLE_MINUTES,
      absoluteHours: env.ADMIN_SESSION_ABSOLUTE_HOURS,
    },
    secureCookies: env.NODE_ENV === 'production',
    loginRateLimitPerMinute: env.ADMIN_LOGIN_RATE_LIMIT_PER_MINUTE,
    catalog: { storage, assetUrl: createAssetUrlBuilder(assetsBaseUrl), notify },
    shipping,
  })

  app.addHook('onClose', async () => {
    await db.close()
  })

  return app
}
