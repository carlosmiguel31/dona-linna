import { z } from 'zod'

/**
 * Valores financeiros são SEMPRE centavos inteiros (R$ 189,90 → 18990).
 * Nunca use float para dinheiro: 0,1 + 0,2 !== 0,3.
 */
export const centsSchema = z
  .number()
  .int('O valor deve estar em centavos inteiros')
  .nonnegative('O valor não pode ser negativo')
  .max(Number.MAX_SAFE_INTEGER)

export type Cents = z.infer<typeof centsSchema>

// Formatação e conversão ficam em format.ts (sem Zod) para poderem ir ao navegador
// sem levar a biblioteca de validação junto. Reexportadas aqui por compatibilidade.
export { formatBRL, parseBRLToCents } from './format.js'
