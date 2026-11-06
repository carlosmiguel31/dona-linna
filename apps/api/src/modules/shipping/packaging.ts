import { LIMITS } from '@dona-linna/shared'

/**
 * Embalagem para cotação (docs/SHIPPING.md).
 *
 * Cada cor tem peso e dimensões da BOLSA JÁ EMBALADA (cadastro da Rodada 01.C). Cada unidade
 * é um volume próprio, exatamente como cadastrado — nunca somamos medidas para "inventar" uma
 * caixa maior e nunca reduzimos peso ou volume.
 *
 * Estratégias:
 *  - single_unit_only (padrão): só há embalagem validada para 1 bolsa por envio; com mais
 *    unidades a cotação é bloqueada (pendência operacional registrada).
 *  - one_volume_per_unit: uma bolsa embalada por volume (até MAX_VOLUMES); serviços que
 *    juntarem volumes são descartados na leitura da resposta.
 */

export type PackingStrategy = 'single_unit_only' | 'one_volume_per_unit'

export const MAX_VOLUMES = 5

export type PackItem = {
  sku: string
  quantity: number
  weightG: number
  heightMm: number
  widthMm: number
  lengthMm: number
  /** Preço unitário do SERVIDOR (valor declarado). */
  unitPriceCents: number
}

/** Unidades do Melhor Envio: centímetros, quilogramas e reais. */
export type ProviderProduct = {
  id: string
  height: number
  width: number
  length: number
  weight: number
  insurance_value: number
  quantity: number
}

export type PackingResult =
  | { ok: true; products: ProviderProduct[]; volumes: number; insuranceCents: number }
  | { ok: false; reason: 'packaging_unavailable' | 'invalid_dimensions'; message: string }

/** mm → cm, sempre arredondando para CIMA (nunca declara medida menor que a real). */
export const mmToCm = (mm: number) => Math.max(1, Math.ceil(mm / 10))

/** g → kg exato (gramas inteiras → até 3 casas decimais). */
export const gToKg = (g: number) => Math.round(g) / 1000

/** Centavos → reais com 2 casas (valor declarado). */
export const centsToReais = (cents: number) => Math.round(cents) / 100

const isPositiveInt = (n: number) => Number.isSafeInteger(n) && n > 0

export function buildPackages(items: PackItem[], strategy: PackingStrategy): PackingResult {
  if (items.length === 0)
    return { ok: false, reason: 'packaging_unavailable', message: 'Sacola vazia.' }

  for (const i of items) {
    const dims = [i.heightMm, i.widthMm, i.lengthMm]
    const valid =
      isPositiveInt(i.quantity) &&
      isPositiveInt(i.weightG) &&
      i.weightG <= LIMITS.weightG.max &&
      dims.every((d) => isPositiveInt(d) && d <= LIMITS.dimensionMm.max) &&
      Number.isSafeInteger(i.unitPriceCents) &&
      i.unitPriceCents > 0
    if (!valid)
      return {
        ok: false,
        reason: 'invalid_dimensions',
        message: 'Uma bolsa da sacola está sem peso ou medidas válidas para calcular o frete.',
      }
  }

  const units = items.reduce((s, i) => s + i.quantity, 0)
  if (strategy === 'single_unit_only' && units > 1)
    return {
      ok: false,
      reason: 'packaging_unavailable',
      message:
        'Por enquanto, o cálculo automático de frete está disponível para 1 bolsa por envio. Para mais bolsas, a loja ainda está definindo a embalagem.',
    }
  if (strategy === 'one_volume_per_unit' && units > MAX_VOLUMES)
    return {
      ok: false,
      reason: 'packaging_unavailable',
      message: `O cálculo automático de frete aceita até ${MAX_VOLUMES} bolsas por envio.`,
    }

  // Ordem estável (por SKU) para que a mesma sacola gere sempre o mesmo pedido ao provedor.
  const products = [...items]
    .sort((a, b) => (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0))
    .map((i) => ({
      id: i.sku,
      height: mmToCm(i.heightMm),
      width: mmToCm(i.widthMm),
      length: mmToCm(i.lengthMm),
      weight: gToKg(i.weightG),
      insurance_value: centsToReais(i.unitPriceCents),
      quantity: i.quantity,
    }))
  return {
    ok: true,
    products,
    volumes: units,
    insuranceCents: items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0),
  }
}
