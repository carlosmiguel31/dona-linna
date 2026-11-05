import type { AdminImage, AdminProductDetail, AdminStock, AdminVariant } from '@dona-linna/shared'
import type { FastifyRequest } from 'fastify'
import type { Prisma } from '../../generated/prisma/client.js'
import type { StorefrontNotifier } from '../../lib/revalidate.js'
import type { AuthConfig } from '../auth/plugin.js'
import type { AssetUrlBuilder } from '../catalog/serializers.js'
import type { StorageDriver } from '../media/storage.js'

export type AdminCatalogDeps = AuthConfig & {
  storage: StorageDriver
  assetUrl: AssetUrlBuilder
  notify: StorefrontNotifier
}

export function actorOf(request: FastifyRequest) {
  return request.auth!.session.admin
}

export const productDetailInclude = {
  variants: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], include: { inventory: true } },
  images: { orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }, { createdAt: 'asc' }] },
  collections: {
    include: { collection: { select: { id: true, slug: true, name: true, status: true } } },
    orderBy: { collection: { position: 'asc' } },
  },
} as const satisfies Prisma.ProductInclude

type DetailRecord = Prisma.ProductGetPayload<{ include: typeof productDetailInclude }>

export function stockOf(inv: { onHand: number; reserved: number } | null): AdminStock {
  const onHand = inv?.onHand ?? 0
  const reserved = inv?.reserved ?? 0
  return { onHand, reserved, available: onHand - reserved }
}

export function toAdminVariant(
  v: DetailRecord['variants'][number],
  productPrice: number,
): AdminVariant {
  return {
    id: v.id,
    sku: v.sku,
    color: v.color,
    colorHex: v.colorHex,
    model: v.model,
    priceCents: v.priceCents,
    effectivePriceCents: v.priceCents ?? productPrice,
    status: v.status,
    weightG: v.weightG,
    heightMm: v.heightMm,
    widthMm: v.widthMm,
    lengthMm: v.lengthMm,
    position: v.position,
    stock: stockOf(v.inventory),
  }
}

export function toAdminImage(
  i: DetailRecord['images'][number],
  assetUrl: AssetUrlBuilder,
): AdminImage {
  return {
    id: i.id,
    url: assetUrl(i.storageKey),
    storageKey: i.storageKey,
    alt: i.alt,
    width: i.width,
    height: i.height,
    position: i.position,
    isPrimary: i.isPrimary,
    variantId: i.variantId,
  }
}

export function toAdminProduct(p: DetailRecord, assetUrl: AssetUrlBuilder): AdminProductDetail {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    shortDescription: p.shortDescription,
    material: p.material,
    status: p.status,
    priceCents: p.priceCents,
    compareAtPriceCents: p.compareAtPriceCents,
    referenceCode: p.referenceCode,
    isFeatured: p.isFeatured,
    seoTitle: p.seoTitle,
    seoDescription: p.seoDescription,
    publishedAt: p.publishedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    variants: p.variants.map((v) => toAdminVariant(v, p.priceCents)),
    images: p.images.map((i) => toAdminImage(i, assetUrl)),
    collections: p.collections.map((c) => c.collection),
  }
}
