import { randomUUID } from 'node:crypto'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import { BRAND, CATALOG_SCOPE } from '@dona-linna/shared'
import Fastify, { type FastifyInstance } from 'fastify'
import type { Env } from './config/env.js'
import type { Database } from './lib/database.js'
import { buildLoggerOptions } from './lib/logger.js'
import { registerErrorHandling } from './plugins/errors.js'
import { catalogRoutes } from './modules/catalog/routes.js'
import { healthRoutes } from './routes/health.js'

export type AppDeps = { env: Env; db: Database }

export async function buildApp({ env, db }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: buildLoggerOptions(env),
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 1_048_576, // 1 MiB; uploads de imagem irão direto ao storage (URL assinada)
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
  await app.register(cors, {
    origin: env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : false,
    credentials: true,
  })
  await app.register(rateLimit, {
    max: env.RATE_LIMIT_MAX,
    timeWindow: env.RATE_LIMIT_WINDOW_MS,
  })

  registerErrorHandling(app)

  app.get('/', async () => ({
    name: `${BRAND.name} API`,
    catalogScope: CATALOG_SCOPE,
    round: '01a-catalog',
  }))

  await app.register(healthRoutes, { db })
  await app.register(catalogRoutes, {
    prisma: db.prisma,
    assetsBaseUrl: env.ASSETS_PUBLIC_BASE_URL,
  })

  app.addHook('onClose', async () => {
    await db.close()
  })

  return app
}
