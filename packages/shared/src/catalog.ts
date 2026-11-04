/**
 * A primeira versão comercial da Dona Linna vende EXCLUSIVAMENTE bolsas.
 * Esta constante existe para que API, admin e storefront tenham a mesma regra
 * e um teste falhe se alguém tentar ampliar o escopo sem decisão registrada
 * em docs/DECISIONS.md.
 */
export const CATALOG_SCOPE = 'bolsas' as const

export const PRODUCT_TYPES = ['bolsa'] as const
export type ProductType = (typeof PRODUCT_TYPES)[number]

/** Status do produto no catálogo. "draft" nunca aparece no storefront. */
export const PRODUCT_STATUSES = ['draft', 'active', 'inactive'] as const
export type ProductStatus = (typeof PRODUCT_STATUSES)[number]

/** Slug de URL: minúsculas, números e hífens ("bolsa-gisa"). */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}
