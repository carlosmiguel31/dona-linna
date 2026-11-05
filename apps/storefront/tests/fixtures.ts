import type { PublicProductDetail, PublicProductSummary } from '@dona-linna/shared'

/** Dados de TESTE (não representam produtos reais). */
export const summary = (patch: Partial<PublicProductSummary> = {}): PublicProductSummary => ({
  slug: 'bolsa-teste',
  name: 'Bolsa Teste',
  priceCents: 18990,
  priceVaries: false,
  compareAtPriceCents: null,
  available: true,
  isFeatured: false,
  primaryImage: null,
  colors: [{ name: 'Preto', hex: '#000000' }],
  ...patch,
})

export const detail = (patch: Partial<PublicProductDetail> = {}): PublicProductDetail => ({
  ...summary(),
  description: 'Descrição de teste',
  shortDescription: null,
  material: null,
  referenceCode: null,
  seoTitle: null,
  seoDescription: null,
  publishedAt: null,
  images: [],
  collections: [],
  variants: [
    {
      sku: 'T-PRETO',
      color: 'Preto',
      colorHex: '#000000',
      model: null,
      priceCents: 18990,
      available: false,
    },
    {
      sku: 'T-NUDE',
      color: 'Nude',
      colorHex: null,
      model: null,
      priceCents: 19990,
      available: true,
    },
  ],
  ...patch,
})
