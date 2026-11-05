import { normalizeSearch, type CatalogQuery } from '@dona-linna/shared'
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
  collection: Prisma.sql`collection_position ASC NULLS LAST, published_at DESC NULLS LAST, id`,
}

/** Escapa curingas do LIKE para que a busca seja literal. */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/**
 * Normalização no SQL equivalente a normalizeSearch() (shared): minúsculas e sem acentos do
 * português. Sem extensão (unaccent) e sem migration; para o tamanho do catálogo de uma loja,
 * a varredura é barata. Ver docs/STOREFRONT.md (busca) para a evolução com índice.
 */
const ACCENTED = 'áàâãäåéèêëíìîïóòôõöúùûüçñýÿÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝ'
const PLAIN = 'aaaaaaeeeeiiiiooooouuuucnyyaaaaaaeeeeiiiiooooouuuucny'
export const norm = (expr: Prisma.Sql) =>
  Prisma.sql`translate(lower(${expr}), ${ACCENTED}, ${PLAIN})`

type Row = { id: string; total: bigint }

/** Condições sobre o produto (status, coleção, busca, destaque). */
function productConditions(
  query: Pick<CatalogQuery, 'collection' | 'q' | 'featured'>,
): Prisma.Sql[] {
  const conditions: Prisma.Sql[] = [Prisma.sql`p.status = 'active'`]
  if (query.collection) {
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM collection_products cp
      JOIN collections c ON c.id = cp.collection_id
      WHERE cp.product_id = p.id AND c.slug = ${query.collection} AND c.status = 'published'
    )`)
  }
  if (query.q) {
    const pattern = `%${escapeLike(normalizeSearch(query.q))}%`
    conditions.push(Prisma.sql`(
      ${norm(Prisma.sql`p.name`)} LIKE ${pattern}
      OR ${norm(Prisma.sql`coalesce(p.short_description, '')`)} LIKE ${pattern}
      OR ${norm(Prisma.sql`p.description`)} LIKE ${pattern}
      OR ${norm(Prisma.sql`coalesce(p.material, '')`)} LIKE ${pattern}
      OR ${norm(Prisma.sql`coalesce(p.reference_code, '')`)} LIKE ${pattern}
      OR EXISTS (SELECT 1 FROM product_variants sv WHERE sv.product_id = p.id AND sv.status = 'active'
        AND (${norm(Prisma.sql`sv.color`)} LIKE ${pattern} OR ${norm(Prisma.sql`coalesce(sv.model, '')`)} LIKE ${pattern}))
      OR EXISTS (SELECT 1 FROM collection_products scp JOIN collections sc ON sc.id = scp.collection_id
        WHERE scp.product_id = p.id AND sc.status = 'published' AND ${norm(Prisma.sql`sc.name`)} LIKE ${pattern})
    )`)
  }
  if (query.featured) conditions.push(Prisma.sql`p.is_featured`)
  return conditions
}

/**
 * Variações consideradas: ativas e, com filtro de cor, só as daquela cor — assim preço,
 * faixa de preço e "somente disponíveis" valem para a cor escolhida.
 */
function variantJoin(color: string | undefined): Prisma.Sql {
  const byColor = color
    ? Prisma.sql` AND ${norm(Prisma.sql`v.color`)} = ${normalizeSearch(color)}`
    : Prisma.empty
  return Prisma.sql`JOIN product_variants v ON v.product_id = p.id AND v.status = 'active'${byColor}`
}

export async function findVisibleProductIds(
  prisma: PrismaClient,
  query: CatalogQuery,
): Promise<{ ids: string[]; total: number }> {
  const conditions = productConditions(query)

  const outer: Prisma.Sql[] = [Prisma.sql`TRUE`]
  if (query.minPriceCents !== undefined) outer.push(Prisma.sql`min_price >= ${query.minPriceCents}`)
  if (query.maxPriceCents !== undefined) outer.push(Prisma.sql`min_price <= ${query.maxPriceCents}`)
  if (query.availability === 'in_stock') outer.push(Prisma.sql`in_stock`)

  // Ordem da coleção só existe com coleção; sem ela, cai para "destaques".
  const sort = query.sort === 'collection' && !query.collection ? 'featured' : query.sort
  const collectionPosition = query.collection
    ? Prisma.sql`(SELECT MIN(cp2.position) FROM collection_products cp2 JOIN collections c2 ON c2.id = cp2.collection_id
        WHERE cp2.product_id = p.id AND c2.slug = ${query.collection})`
    : Prisma.sql`NULL::int`
  const offset = (query.page - 1) * query.pageSize

  const rows = await prisma.$queryRaw<Row[]>`
    WITH visible AS (
      SELECT
        p.id,
        p.name,
        p.is_featured,
        p.published_at,
        ${collectionPosition} AS collection_position,
        MIN(COALESCE(v.price_cents, p.price_cents)) AS min_price,
        BOOL_OR(COALESCE(i.on_hand - i.reserved, 0) > 0) AS in_stock
      FROM products p
      ${variantJoin(query.color)}
      LEFT JOIN inventory i ON i.variant_id = v.id
      WHERE ${Prisma.join(conditions, ' AND ')}
      GROUP BY p.id
    )
    SELECT id, COUNT(*) OVER () AS total
    FROM visible
    WHERE ${Prisma.join(outer, ' AND ')}
    ORDER BY ${ORDER_BY[sort]}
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

/** Cores e faixa de preço das bolsas visíveis (opcionalmente dentro de uma coleção). */
export async function loadFacets(prisma: PrismaClient, collection: string | undefined) {
  const conditions = productConditions({ collection, q: undefined, featured: false })
  const colors = await prisma.$queryRaw<{ name: string; hex: string | null; count: bigint }[]>`
    SELECT (array_agg(v.color ORDER BY v.created_at))[1] AS name,
           (array_agg(v.color_hex ORDER BY v.created_at) FILTER (WHERE v.color_hex IS NOT NULL))[1] AS hex,
           COUNT(DISTINCT p.id) AS count
    FROM products p
    JOIN product_variants v ON v.product_id = p.id AND v.status = 'active'
    WHERE ${Prisma.join(conditions, ' AND ')}
    GROUP BY ${norm(Prisma.sql`v.color`)}
    ORDER BY count DESC, name ASC
    LIMIT 40`
  const [price] = await prisma.$queryRaw<
    { min: number | null; max: number | null; total: bigint }[]
  >`
    SELECT MIN(min_price)::int AS min, MAX(min_price)::int AS max, COUNT(*) AS total FROM (
      SELECT MIN(COALESCE(v.price_cents, p.price_cents)) AS min_price
      FROM products p
      JOIN product_variants v ON v.product_id = p.id AND v.status = 'active'
      WHERE ${Prisma.join(conditions, ' AND ')}
      GROUP BY p.id
    ) x`
  return {
    colors: colors.map((c) => ({ name: c.name, hex: c.hex, count: Number(c.count) })),
    price:
      price && price.min !== null && price.max !== null
        ? { minCents: price.min, maxCents: price.max }
        : null,
    total: Number(price?.total ?? 0),
  }
}

/** Bolsas visíveis que compartilham coleção publicada com a bolsa informada. */
export async function findRelatedProductIds(prisma: PrismaClient, slug: string, limit: number) {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT p.id
    FROM products base
    JOIN collection_products bcp ON bcp.product_id = base.id
    JOIN collections c ON c.id = bcp.collection_id AND c.status = 'published'
    JOIN collection_products cp ON cp.collection_id = c.id AND cp.product_id <> base.id
    JOIN products p ON p.id = cp.product_id AND p.status = 'active'
    WHERE base.slug = ${slug} AND base.status = 'active'
      AND EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.status = 'active')
    GROUP BY p.id, p.published_at
    ORDER BY COUNT(*) DESC, p.published_at DESC NULLS LAST, p.id
    LIMIT ${limit}`
  return rows.map((r) => r.id)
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
      // Foto do card: a principal; sem principal, a primeira foto geral; senão qualquer foto.
      images: {
        orderBy: [
          { isPrimary: 'desc' },
          { variantId: { sort: 'asc', nulls: 'first' } },
          { position: 'asc' },
          { createdAt: 'asc' },
        ],
        take: 1,
      },
    },
  })
}

export function loadProductDetail(prisma: PrismaClient, slug: string) {
  return prisma.product.findFirst({
    where: { slug, status: 'active', variants: { some: { status: 'active' } } },
    include: {
      variants: variantInclude,
      images: {
        orderBy: imageOrder,
        include: { variant: { select: { sku: true, status: true } } },
      },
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
