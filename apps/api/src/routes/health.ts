import { ERROR_CODES } from '@dona-linna/shared'
import type { FastifyInstance } from 'fastify'
import type { Database } from '../lib/database.js'

/**
 * - /health/live: o processo está de pé (não toca no banco).
 * - /health/ready: a API consegue atender (banco respondendo). Retorna 503 real
 *   quando o banco está indisponível — nunca simula sucesso.
 */
export async function healthRoutes(app: FastifyInstance, opts: { db: Database }): Promise<void> {
  app.get('/health/live', { config: { rateLimit: false } }, async () => ({
    status: 'ok',
    service: 'dona-linna-api',
  }))

  app.get('/health/ready', { config: { rateLimit: false } }, async (request, reply) => {
    try {
      await opts.db.ping()
      return { status: 'ready', checks: { database: 'up' } }
    } catch (err) {
      request.log.warn({ err }, 'readiness: banco indisponível')
      return reply.status(503).send({
        error: {
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          message: 'Banco de dados indisponível',
          requestId: request.id,
        },
        checks: { database: 'down' },
      })
    }
  })
}
