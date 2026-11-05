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
import { healthRoutes } from './routes/health.js'

export type AppDeps = {
  env: Env
  db: Database
  /** Somente testes: recebe os logs JSON (com a mesma redação de produção). */
  logStream?: { write(line: string): void }
}

export async function buildApp({ env, db, logStream }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: buildLoggerOptions(env, logStream),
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
  // Lista explícita (nunca curinga) — credenciais só para origens conhecidas.
  const corsOrigins = [...new Set([...env.CORS_ORIGINS, ...env.ADMIN_ORIGINS])]
  await app.register(cors, {
    origin: corsOrigins.length > 0 ? corsOrigins : false,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['content-type', 'x-csrf-token', 'x-request-id'],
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
    round: '01b-admin-auth',
  }))

  await app.register(healthRoutes, { db })
  await app.register(catalogRoutes, {
    prisma: db.prisma,
    assetsBaseUrl: env.ASSETS_PUBLIC_BASE_URL,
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
  })

  app.addHook('onClose', async () => {
    await db.close()
  })

  return app
}
