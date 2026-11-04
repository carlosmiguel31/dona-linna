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

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** Formata centavos para exibição: 18990 → "R$ 189,90". Apenas para apresentação. */
export function formatBRL(cents: Cents): string {
  const parsed = centsSchema.parse(cents)
  return brl.format(parsed / 100)
}

/**
 * Converte um texto digitado em reais ("189,90", "1.299,00", "189.9") para centavos
 * sem passar por aritmética de ponto flutuante. Lança erro em entrada inválida.
 */
export function parseBRLToCents(input: string): Cents {
  const raw = input.replace(/\s|R\$/g, '')
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(raw)) {
    throw new Error(`Valor monetário inválido: "${input}"`)
  }
  // "1.299,00" → separador decimal é vírgula; pontos são milhares.
  const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw
  const [intPart = '0', fracPart = ''] = normalized.split('.')
  const cents = BigInt(intPart) * 100n + BigInt(fracPart.padEnd(2, '0'))
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Valor monetário grande demais')
  return Number(cents)
}
