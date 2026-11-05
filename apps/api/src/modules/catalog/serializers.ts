import type {
  PublicCollection,
  PublicImage,
  PublicProductDetail,
  PublicProductSummary,
  PublicVariant,
} from '@dona-linna/shared'
import type {
  ProductDetailRecord,
  ProductSummaryRecord,
  listPublishedCollections,
} from './queries.js'

type VariantRecord = ProductSummaryRecord['variants'][number]
type ImageRecord = { storageKey: string; alt: string; width: number | null; height: number | null }

export type AssetUrlBuilder = (storageKey: string) => string | null

export function createAssetUrlBuilder(baseUrl: string | undefined): AssetUrlBuilder {
  if (!baseUrl) return () => null
  const base = baseUrl.replace(/\/+$/, '')
  return (key) => `${base}/${key.split('/').map(encodeURIComponent).join('/')}`
}

const effectivePrice = (productPrice: number, v: VariantRecord) => v.priceCents ?? productPrice
const variantAvailable = (v: VariantRecord) =>
  v.inventory !== null && v.inventory.onHand - v.inventory.reserved > 0

function image(img: ImageRecord, url: AssetUrlBuilder): PublicImage {
  return {
    url: url(img.storageKey),
    storageKey: img.storageKey,
    alt: img.alt,
    width: img.width,
    height: img.height,
  }
}

function summaryFields(
  p: ProductSummaryRecord | ProductDetailRecord,
  url: AssetUrlBuilder,
  primary: ImageRecord | undefined,
): PublicProductSummary {
  const prices = p.variants.map((v) => effectivePrice(p.priceCents, v))
  const priceCents = Math.min(...prices)
  const colors = new Map<string, string | null>()
  for (const v of p.variants) if (!colors.has(v.color)) colors.set(v.color, v.colorHex)

  return {
    slug: p.slug,
    name: p.name,
    priceCents,
    priceVaries: new Set(prices).size > 1,
    compareAtPriceCents:
      p.compareAtPriceCents !== null && p.compareAtPriceCents > priceCents
        ? p.compareAtPriceCents
        : null,
    available: p.variants.some(variantAvailable),
    isFeatured: p.isFeatured,
    primaryImage: primary ? image(primary, url) : null,
    colors: [...colors].map(([name, hex]) => ({ name, hex })),
  }
}

export function toProductSummary(
  p: ProductSummaryRecord,
  url: AssetUrlBuilder,
): PublicProductSummary {
  return summaryFields(p, url, p.images[0])
}

export function toProductDetail(p: ProductDetailRecord, url: AssetUrlBuilder): PublicProductDetail {
  const variants: PublicVariant[] = p.variants.map((v) => ({
    sku: v.sku,
    color: v.color,
    colorHex: v.colorHex,
    model: v.model,
    priceCents: effectivePrice(p.priceCents, v),
    available: variantAvailable(v),
  }))
  // Fotos de cores inativas não aparecem (a cor não pode ser escolhida na loja).
  const images = p.images.filter((i) => i.variant === null || i.variant.status === 'active')

  return {
    ...summaryFields(p, url, images[0]),
    description: p.description,
    shortDescription: p.shortDescription,
    material: p.material,
    referenceCode: p.referenceCode,
    seoTitle: p.seoTitle,
    seoDescription: p.seoDescription,
    publishedAt: p.publishedAt?.toISOString() ?? null,
    images: images.map((i) => ({ ...image(i, url), variantSku: i.variant?.sku ?? null })),
    variants,
    collections: p.collections.map((c) => c.collection),
  }
}

export function toCollection(
  c: Awaited<ReturnType<typeof listPublishedCollections>>[number],
  url: AssetUrlBuilder,
): PublicCollection {
  return {
    cover: c.cover_image_key
      ? image(
          {
            storageKey: c.cover_image_key,
            alt: c.cover_image_alt ?? '',
            width: null,
            height: null,
          },
          url,
        )
      : null,
    slug: c.slug,
    name: c.name,
    description: c.description,
    seoTitle: c.seo_title,
    seoDescription: c.seo_description,
    productCount: Number(c.product_count),
  }
}
