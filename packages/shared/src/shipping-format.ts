/**
 * CEP e prazos de entrega (Rodada 05). Sem Zod: vai para o navegador.
 * A validação definitiva é sempre feita de novo no servidor (cepSchema / shipping schemas).
 */

/** Só dígitos ("30130-010" → "30130010"). */
export const normalizeCep = (value: string): string => value.replace(/\D/g, '')

/** 8 dígitos e não todos iguais ("00000000" é recusado). */
export function isValidCep(value: string): boolean {
  const d = normalizeCep(value)
  return /^\d{8}$/.test(d) && !/^(\d)\1{7}$/.test(d)
}

/** Máscara de digitação: "301300" → "30130-0". Corta em 8 dígitos. */
export function maskCep(value: string): string {
  const d = normalizeCep(value).slice(0, 8)
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d
}

/**
 * Prazo informado pela transportadora, contado a partir da postagem. Não afirma dias úteis
 * nem data de chegada (o provedor não documenta o tipo de dia).
 */
export function deliveryLabel(min: number, max: number): string {
  if (min === max) return min === 1 ? '1 dia após a postagem' : `${min} dias após a postagem`
  return `${min} a ${max} dias após a postagem`
}
