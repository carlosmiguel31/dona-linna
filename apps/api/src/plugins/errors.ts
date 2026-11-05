import { ERROR_CODES, type ApiErrorBody } from '@dona-linna/shared'
import type { FastifyError, FastifyInstance } from 'fastify'
import { ZodError } from 'zod'
import { AppError } from '../lib/app-error.js'
import { mapPrismaError } from '../lib/prisma-errors.js'

/**
 * Tratamento de erros consistente: toda falha sai no formato ApiErrorBody,
 * com requestId para correlação. Erros 5xx não expõem detalhes internos.
 */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    const body: ApiErrorBody = {
      error: {
        code: ERROR_CODES.NOT_FOUND,
        message: 'Recurso não encontrado',
        requestId: request.id,
      },
    }
    return reply.status(404).send(body)
  })

  app.setErrorHandler((rawError: FastifyError | AppError | ZodError, request, reply) => {
    const error = (mapPrismaError(rawError) ?? rawError) as FastifyError | AppError | ZodError
    if (error instanceof ZodError) {
      const body: ApiErrorBody = {
        error: {
          code: ERROR_CODES.VALIDATION,
          message: 'Dados inválidos',
          requestId: request.id,
          details: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      }
      return reply.status(400).send(body)
    }

    if (error instanceof AppError) {
      const body: ApiErrorBody = {
        error: {
          code: error.code,
          message: error.message,
          requestId: request.id,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      }
      return reply.status(error.statusCode).header('cache-control', 'no-store').send(body)
    }

    const status = error.statusCode ?? 500

    if (status === 429) {
      const body: ApiErrorBody = {
        error: {
          code: ERROR_CODES.RATE_LIMITED,
          message: 'Muitas requisições. Tente novamente em instantes.',
          requestId: request.id,
        },
      }
      return reply.status(429).send(body)
    }

    if (status >= 500) {
      request.log.error({ err: error }, 'erro interno')
      const body: ApiErrorBody = {
        error: { code: ERROR_CODES.INTERNAL, message: 'Erro interno', requestId: request.id },
      }
      return reply.status(500).send(body)
    }

    const body: ApiErrorBody = {
      error: {
        code: error.code ?? ERROR_CODES.VALIDATION,
        message: error.message,
        requestId: request.id,
      },
    }
    return reply.status(status).send(body)
  })
}
