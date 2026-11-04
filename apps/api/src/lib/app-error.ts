import type { ErrorCode } from '@dona-linna/shared'

/** Erro de domínio com status HTTP e código estável (ver packages/shared/src/errors.ts). */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'AppError'
  }
}

export const notFound = (message = 'Recurso não encontrado') =>
  new AppError(404, 'NOT_FOUND', message)
