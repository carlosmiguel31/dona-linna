import { AppError } from './app-error.js'

type PrismaLikeError = {
  code?: string
  name?: string
  message?: string
  meta?: {
    target?: unknown
    driverAdapterError?: { cause?: { constraint?: { fields?: string[]; index?: string } } }
  }
}

/** Campos únicos → mensagem amigável (sem nomes internos de tabela/constraint). */
const UNIQUE_MESSAGES: [RegExp, string][] = [
  [/coupons_code|\bcode\b/, 'Já existe um cupom com este código.'],
  [/slug/, 'Já existe um cadastro com este endereço (slug).'],
  [/sku/, 'Já existe uma variação com este SKU.'],
  [/reference_code|referenceCode/, 'Já existe uma bolsa com este código de referência.'],
  [/identity|color/, 'Esta bolsa já tem uma variação com esta cor e modelo.'],
  [/is_primary|primary/, 'A bolsa já tem uma foto principal.'],
  [/email/, 'Já existe um cadastro com este e-mail.'],
]

function uniqueFields(err: PrismaLikeError): string {
  const c = err.meta?.driverAdapterError?.cause?.constraint
  const parts = [
    JSON.stringify(err.meta?.target ?? ''),
    ...(c?.fields ?? []),
    c?.index ?? '',
    err.message ?? '',
  ]
  return parts.join(' ')
}

/**
 * Converte erros do banco em respostas seguras: 409 para conflito/unicidade,
 * 404 para registro inexistente, 400 para violação de regra. Nunca devolve
 * SQL, nomes de constraint ou detalhes internos.
 */
export function mapPrismaError(err: unknown): AppError | null {
  const e = err as PrismaLikeError
  if (typeof e?.code !== 'string' || !/^P\d{4}$/.test(e.code)) {
    if (
      typeof e?.message === 'string' &&
      /violates check constraint|check constraint/i.test(e.message)
    ) {
      return new AppError(400, 'VALIDATION_ERROR', 'Dados inválidos para esta operação.')
    }
    return null
  }
  switch (e.code) {
    case 'P2002': {
      const f = uniqueFields(e)
      const msg =
        UNIQUE_MESSAGES.find(([re]) => re.test(f))?.[1] ?? 'Já existe um cadastro com estes dados.'
      return new AppError(409, 'CONFLICT', msg)
    }
    case 'P2025':
      return new AppError(404, 'NOT_FOUND', 'Registro não encontrado')
    case 'P2003':
      return new AppError(409, 'CONFLICT', 'Operação conflita com registros relacionados.')
    case 'P2004':
      return new AppError(400, 'VALIDATION_ERROR', 'Dados inválidos para esta operação.')
    default:
      if (/check constraint/i.test(e.message ?? ''))
        return new AppError(400, 'VALIDATION_ERROR', 'Dados inválidos para esta operação.')
      return null
  }
}
