import {
  LIMITS,
  catalogFacetsQuerySchema,
  catalogQuerySchema,
  slugSchema,
  type PublicCatalogFacets,
  type Paginated,
  type PublicCollection,
  type PublicProductDetail,
  type PublicProductSummary,
  type Single,
} from '@dona-linna/shared'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import type { PrismaClient } from '../../generated/prisma/client.js'
import { notFound } from '../../lib/app-error.js'
import {
  findRelatedProductIds,
  findVisibleProductIds,
  listPublishedCollections,
  loadFacets,
  loadProductDetail,
  loadProductSummaries,
} from './queries.js'
import {
  createAssetUrlBuilder,
  toCollection,
  toProductDetail,
  toProductSummary,
} from './serializers.js'

export type CatalogRoutesOptions = {
  prisma: PrismaClient
  assetsBaseUrl: string | undefined
}

const slugParams = z.object({ slug: slugSchema }).strict()

/** Leitura pública: cache curto no navegador/CDN; o banco continua sendo a fonte da verdade. */
function publicCache(reply: FastifyReply) {
  reply.header('cache-control', 'public, max-age=30, stale-while-revalidate=120')
}

/**
 * Catálogo público — SOMENTE LEITURA. Nenhuma rota aqui aceita preço ou
 * quantidade vindos do cliente; escrita será administrativa e autenticada.
 */
export async function catalogRoutes(app: FastifyInstance, opts: CatalogRoutesOptions) {
  const { prisma } = opts
  const assetUrl = createAssetUrlBuilder(opts.assetsBaseUrl)

  /** Carrega os resumos mantendo a ordem dos ids. */
  async function summaries(ids: string[]) {
    const records = ids.length > 0 ? await loadProductSummaries(prisma, ids) : []
    const byId = new Map(records.map((r) => [r.id, r]))
    return ids.flatMap((id) => {
      const r = byId.get(id)
      return r ? [toProductSummary(r, assetUrl)] : []
    })
  }

  async function listProducts(rawQuery: unknown, fixedCollection?: string) {
    const raw = { ...(rawQuery as Record<string, unknown>) }
    // Página de coleção: por padrão, a ordem definida no painel.
    if (fixedCollection && raw.sort === undefined) raw.sort = 'collection'
    const parsed = catalogQuerySchema.parse(raw)
    const query = fixedCollection ? { ...parsed, collection: fixedCollection } : parsed
    const { ids, total } = await findVisibleProductIds(prisma, query)
    const data = await summaries(ids)
    const body: Paginated<PublicProductSummary> = {
      data,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    }
    return body
  }

  app.get('/v1/store/products', async (request, reply) => {
    const body = await listProducts(request.query)
    publicCache(reply)
    return body
  })

  app.get('/v1/store/products/:slug', async (request, reply) => {
    const { slug } = slugParams.parse(request.params)
    const record = await loadProductDetail(prisma, slug)
    if (!record) throw notFound('Bolsa não encontrada')
    publicCache(reply)
    const body: Single<PublicProductDetail> = { data: toProductDetail(record, assetUrl) }
    return body
  })

  /** Bolsas que compartilham coleção publicada (vazio quando não há relação). */
  app.get('/v1/store/products/:slug/related', async (request, reply) => {
    const { slug } = slugParams.parse(request.params)
    const ids = await findRelatedProductIds(prisma, slug, LIMITS.relatedMax)
    publicCache(reply)
    return { data: await summaries(ids) }
  })

  /** Cores e faixa de preço para os filtros (bolsas visíveis; opcionalmente de uma coleção). */
  app.get('/v1/store/facets', async (request, reply) => {
    const { collection } = catalogFacetsQuerySchema.parse(request.query)
    const body: { data: PublicCatalogFacets } = { data: await loadFacets(prisma, collection) }
    publicCache(reply)
    return body
  })

  app.get('/v1/store/collections', async (_request, reply) => {
    const rows = await listPublishedCollections(prisma)
    publicCache(reply)
    const body: { data: PublicCollection[] } = { data: rows.map((r) => toCollection(r, assetUrl)) }
    return body
  })

  app.get('/v1/store/collections/:slug', async (request, reply) => {
    const { slug } = slugParams.parse(request.params)
    const [row] = await listPublishedCollections(prisma, slug)
    if (!row) throw notFound('Coleção não encontrada')
    publicCache(reply)
    const body: Single<PublicCollection> = { data: toCollection(row, assetUrl) }
    return body
  })

  app.get('/v1/store/collections/:slug/products', async (request, reply) => {
    const { slug } = slugParams.parse(request.params)
    const [row] = await listPublishedCollections(prisma, slug)
    if (!row) throw notFound('Coleção não encontrada')
    const query = { ...(request.query as Record<string, unknown>) }
    if ('collection' in query) delete query.collection
    const body = await listProducts(query, slug)
    publicCache(reply)
    return body
  })
}
