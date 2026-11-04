import type { PrismaClient } from '../../src/generated/prisma/client.js'
import { recordMovement } from '../../src/modules/inventory/service.js'

/**
 * Dados criados SOMENTE no banco de teste, identificados como "Teste".
 * Não representam produtos reais da Dona Linna.
 */

let seq = 0
const next = () => ++seq

type ProductOpts = {
  slug?: string
  name?: string
  status?: 'draft' | 'active' | 'inactive'
  priceCents?: number
  compareAtPriceCents?: number | null
  isFeatured?: boolean
  description?: string
  publishedAt?: Date
}

export async function createProduct(prisma: PrismaClient, opts: ProductOpts = {}) {
  const n = next()
  const status = opts.status ?? 'active'
  return prisma.product.create({
    data: {
      slug: opts.slug ?? `bolsa-teste-${n}`,
      name: opts.name ?? `Bolsa Teste ${n}`,
      description: opts.description ?? 'Descrição de teste',
      status,
      priceCents: opts.priceCents ?? 20000,
      compareAtPriceCents: opts.compareAtPriceCents ?? null,
      isFeatured: opts.isFeatured ?? false,
      publishedAt:
        status === 'active' ? (opts.publishedAt ?? new Date(Date.now() - n * 1000)) : null,
    },
  })
}

type VariantOpts = {
  sku?: string
  color?: string
  colorHex?: string | null
  priceCents?: number | null
  status?: 'active' | 'inactive'
  stock?: number
}

export async function createVariant(
  prisma: PrismaClient,
  productId: string,
  opts: VariantOpts = {},
) {
  const n = next()
  const variant = await prisma.productVariant.create({
    data: {
      productId,
      sku: opts.sku ?? `TST-${n}`,
      color: opts.color ?? 'Caramelo',
      colorHex: opts.colorHex ?? null,
      priceCents: opts.priceCents ?? null,
      status: opts.status ?? 'active',
      weightG: 500,
      heightMm: 250,
      widthMm: 120,
      lengthMm: 320,
    },
  })
  if (opts.stock && opts.stock > 0) {
    await recordMovement(prisma, variant.id, {
      type: 'inbound',
      quantityDelta: opts.stock,
      reason: 'Entrada de teste',
      source: 'system',
    })
  }
  return variant
}

export async function createCollection(
  prisma: PrismaClient,
  opts: { slug?: string; name?: string; status?: 'draft' | 'published'; position?: number } = {},
) {
  const n = next()
  return prisma.collection.create({
    data: {
      slug: opts.slug ?? `colecao-teste-${n}`,
      name: opts.name ?? `Coleção Teste ${n}`,
      status: opts.status ?? 'published',
      position: opts.position ?? n,
    },
  })
}
