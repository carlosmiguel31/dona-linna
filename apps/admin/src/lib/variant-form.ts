import type { AdminVariant } from '@dona-linna/shared'
import { moneyInput, parseMoney } from './format'
import { intOrUndefined } from './forms'

export type VariantForm = {
  sku: string
  color: string
  colorHex: string
  model: string
  price: string
  status: 'active' | 'inactive'
  weightG: string
  heightMm: string
  widthMm: string
  lengthMm: string
}

export const emptyVariant: VariantForm = {
  sku: '',
  color: '',
  colorHex: '',
  model: '',
  price: '',
  status: 'active',
  weightG: '',
  heightMm: '',
  widthMm: '',
  lengthMm: '',
}

export const fromVariant = (v: AdminVariant): VariantForm => ({
  sku: v.sku,
  color: v.color,
  colorHex: v.colorHex ?? '',
  model: v.model ?? '',
  price: moneyInput(v.priceCents),
  status: v.status,
  weightG: String(v.weightG),
  heightMm: String(v.heightMm),
  widthMm: String(v.widthMm),
  lengthMm: String(v.lengthMm),
})

/** Campos para criação (vazios ficam de fora; o schema aplica as regras). */
export function variantPayload(v: VariantForm) {
  const price = parseMoney(v.price)
  return {
    sku: v.sku,
    color: v.color,
    ...(v.colorHex.trim() ? { colorHex: v.colorHex } : {}),
    ...(v.model.trim() ? { model: v.model } : {}),
    ...(price !== null ? { priceCents: price ?? Number.NaN } : {}),
    status: v.status,
    weightG: intOrUndefined(v.weightG),
    heightMm: intOrUndefined(v.heightMm),
    widthMm: intOrUndefined(v.widthMm),
    lengthMm: intOrUndefined(v.lengthMm),
  }
}
