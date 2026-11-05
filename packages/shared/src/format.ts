/**
 * Formatação de dinheiro SEM dependências (pode ir ao navegador).
 * Valores financeiros são SEMPRE centavos inteiros (R$ 189,90 → 18990).
 */
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** Formata centavos para exibição: 18990 → "R$ 189,90". Apenas para apresentação. */
export function formatBRL(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new Error('O valor deve estar em centavos inteiros e não negativos')
  }
  return brl.format(cents / 100)
}

/**
 * Converte um texto digitado em reais ("189,90", "1.299,00", "189.9") para centavos
 * sem passar por aritmética de ponto flutuante. Lança erro em entrada inválida.
 */
export function parseBRLToCents(input: string): number {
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
