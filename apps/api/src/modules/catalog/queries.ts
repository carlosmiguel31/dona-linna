import type { CatalogQuery } from '@dona-linna/shared'
import { Prisma, type PrismaClient } from '../../generated/prisma/client.js'

/**
 * Regra única de visibilidade pública (usada em todas as consultas):
 *   - produto com status 'active'
 *   - com ao menos uma variação 'active'
 * Preço exibido = menor preço efetivo entre as variações ativas
 * (preço da variação, ou do produto quando a variação não tem preço próprio).
 * Disponível = alguma variação ativa com (on_hand - reserved) > 0.
 */

const ORDER_BY: Record<CatalogQuery['sort'], Prisma.Sql> = {
  featured: Prisma.sql`is_featured DESC, published_at DESC NULLS LAST, id`,
  newest: Prisma.sql`published_at DESC NULLS LAST, id`,
  price_asc: Prisma.sql`min_price ASC, id`,
  price_desc: Prisma.sql`min_price DESC, id`,
  name_asc: Prisma.sql`name ASC, id`,
}

/** Escapa curingas do ILIKE para que a busca seja literal. */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`)
}

type Row = { id: string; total: bigint }

export async function findVisibleProductIds(
  prisma: PrismaClient,
  query: CatalogQuery,
): Promise<{ ids: string[]; total: number }> {
  const conditions: Prisma.Sql[] = [Prisma.sql`p.status = 'active'`]

  if (query.collection) {
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM collection_products cp
      JOIN collections c ON c.id = cp.collection_id
      WHERE cp.product_id = p.id AND c.slug = ${query.collection} AND c.status = 'published'
    )`)
  }
  if (query.q) {
    const pattern = `%${escapeLike(query.q)}%`
    conditions.push(
      Prisma.sql`(p.name ILIKE ${pattern} OR p.description ILIKE ${pattern} OR p.material ILIKE ${pattern})`,
    )
  }
  if (query.featured) conditions.push(Prisma.sql`p.is_featured`)

  const outer: Prisma.Sql[] = [Prisma.sql`TRUE`]
  if (query.minPriceCents !== undefined) outer.push(Prisma.sql`min_price >= ${query.minPriceCents}`)
  if (query.maxPriceCents !== undefined) outer.push(Prisma.sql`min_price <= ${query.maxPriceCents}`)
  if (query.availability === 'in_stock') outer.push(Prisma.sql`in_stock`)

  const offset = (query.page - 1) * query.pageSize

  const rows = await prisma.$queryRaw<Row[]>`
    WITH visible AS (
      SELECT
        p.id,
        p.name,
        p.is_featured,
        p.published_at,
        MIN(COALESCE(v.price_cents, p.price_cents)) AS min_price,
        BOOL_OR(COALESCE(i.on_hand - i.reserved, 0) > 0) AS in_stock
      FROM products p
      JOIN product_variants v ON v.product_id = p.id AND v.status = 'active'
      LEFT JOIN inventory i ON i.variant_id = v.id
      WHERE ${Prisma.join(conditions, ' AND ')}
      GROUP BY p.id
    )
    SELECT id, COUNT(*) OVER () AS total
    FROM visible
    WHERE ${Prisma.join(outer, ' AND ')}
    ORDER BY ${ORDER_BY[query.sort]}
    LIMIT ${query.pageSize} OFFSET ${offset}
  `

  if (rows.length > 0) return { ids: rows.map((r) => r.id), total: Number(rows[0]!.total) }

  // Página além do fim: ainda informamos o total real para a paginação.
  if (query.page > 1) {
    const count = await findVisibleProductIds(prisma, { ...query, page: 1, pageSize: 1 })
    return { ids: [], total: count.total }
  }
  return { ids: [], total: 0 }
}

const variantInclude = {
  where: { status: 'active' },
  orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
  include: { inventory: { select: { onHand: true, reserved: true } } },
} as const satisfies Prisma.Product$variantsArgs

const imageOrder = [
  { isPrimary: 'desc' },
  { position: 'asc' },
  { createdAt: 'asc' },
] as const satisfies Prisma.ProductImageOrderByWithRelationInput[]

export function loadProductSummaries(prisma: PrismaClient, ids: string[]) {
  return prisma.product.findMany({
    where: { id: { in: ids } },
    include: {
      variants: variantInclude,
      images: { where: { variantId: null }, orderBy: imageOrder, take: 1 },
    },
  })
}

export function loadProductDetail(prisma: PrismaClient, slug: string) {
  return prisma.product.findFirst({
    where: { slug, status: 'active', variants: { some: { status: 'active' } } },
    include: {
      variants: variantInclude,
      images: { orderBy: imageOrder },
      collections: {
        where: { collection: { status: 'published' } },
        orderBy: { collection: { position: 'asc' } },
        include: { collection: { select: { slug: true, name: true } } },
      },
    },
  })
}

export type ProductSummaryRecord = Awaited<ReturnType<typeof loadProductSummaries>>[number]
export type ProductDetailRecord = NonNullable<Awaited<ReturnType<typeof loadProductDetail>>>

export async function listPublishedCollections(prisma: PrismaClient, slug?: string) {
  const rows = await prisma.$queryRaw<
    {
      slug: string
      name: string
      description: string | null
      seo_title: string | null
      seo_description: string | null
      cover_image_key: string | null
      cover_image_alt: string | null
      product_count: bigint
    }[]
  >`
    SELECT c.slug, c.name, c.description, c.seo_title, c.seo_description,
      c.cover_image_key, c.cover_image_alt,
      (
        SELECT COUNT(DISTINCT p.id)
        FROM collection_products cp
        JOIN products p ON p.id = cp.product_id AND p.status = 'active'
        WHERE cp.collection_id = c.id
          AND EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.status = 'active')
      ) AS product_count
    FROM collections c
    WHERE c.status = 'published' ${slug === undefined ? Prisma.empty : Prisma.sql`AND c.slug = ${slug}`}
    ORDER BY c.position ASC, c.name ASC
  `
  return rows
}
