import {
  adminCollectionCreateSchema,
  adminCollectionUpdateSchema,
  collectionOrderSchema,
  collectionProductsSchema,
  type AdminCollection,
  type AdminCollectionDetail,
} from '@dona-linna/shared'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Prisma } from '../../generated/prisma/client.js'
import { AppError, notFound } from '../../lib/app-error.js'
import { auditChange } from '../auth/audit.js'
import { requirePermission, requireSession } from '../auth/plugin.js'
import { processUploadedImage } from '../media/images.js'
import { deleteObjectIfUnreferenced } from '../media/service.js'
import { newStorageKey } from '../media/storage.js'
import { actorOf, type AdminCatalogDeps } from './context.js'
import { readUpload } from './products.js'

const idParams = z.object({ id: z.uuid() }).strict()
const invalid = (message: string) => new AppError(400, 'VALIDATION_ERROR', message)

type CollectionRecord = Prisma.CollectionGetPayload<{
  include: { _count: { select: { products: true } } }
}>

export async function adminCollectionRoutes(app: FastifyInstance, deps: AdminCatalogDeps) {
  const { prisma, storage, assetUrl, notify } = deps
  const session = requireSession(deps)
  const read = [session, requirePermission(deps, 'catalog:read')]
  const write = [session, requirePermission(deps, 'catalog:write')]

  const toCollection = (c: CollectionRecord): AdminCollection => ({
    id: c.id,
    slug: c.slug,
    name: c.name,
    description: c.description,
    status: c.status,
    position: c.position,
    seoTitle: c.seoTitle,
    seoDescription: c.seoDescription,
    cover: c.coverImageKey
      ? { url: assetUrl(c.coverImageKey), storageKey: c.coverImageKey, alt: c.coverImageAlt ?? '' }
      : null,
    productCount: c._count.products,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  })

  async function loadDetail(id: string): Promise<AdminCollectionDetail> {
    const c = await prisma.collection.findUnique({
      where: { id },
      include: {
        _count: { select: { products: true } },
        products: {
          orderBy: { position: 'asc' },
          include: { product: { select: { id: true, slug: true, name: true, status: true } } },
        },
      },
    })
    if (!c) throw notFound('Coleção não encontrada')
    return {
      ...toCollection(c),
      products: c.products.map((cp) => ({ ...cp.product, position: cp.position })),
    }
  }

  app.get('/v1/admin/collections', { preHandler: read }, async () => {
    const rows = await prisma.collection.findMany({
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { products: true } } },
    })
    return { data: rows.map(toCollection) }
  })

  app.get('/v1/admin/collections/:id', { preHandler: read }, async (request) => {
    const { id } = idParams.parse(request.params)
    return { data: await loadDetail(id) }
  })

  app.post('/v1/admin/collections', { preHandler: write }, async (request, reply) => {
    const input = adminCollectionCreateSchema.parse(request.body)
    const max = await prisma.collection.aggregate({ _max: { position: true } })
    const c = await prisma.collection.create({
      data: { ...input, status: 'draft', position: (max._max.position ?? -1) + 1 },
    })
    await auditChange(prisma, request, actorOf(request).id, 'collection_created', {
      collectionId: c.id,
      slug: c.slug,
    })
    return reply.status(201).send({ data: await loadDetail(c.id) })
  })

  app.patch('/v1/admin/collections/:id', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params)
    const input = adminCollectionUpdateSchema.parse(request.body)
    const current = await prisma.collection.findUnique({ where: { id } })
    if (!current) throw notFound('Coleção não encontrada')
    if (input.coverImageAlt && !current.coverImageKey)
      throw invalid('A coleção ainda não tem imagem de capa.')
    await prisma.collection.update({ where: { id }, data: input })
    await auditChange(prisma, request, actorOf(request).id, 'collection_updated', {
      collectionId: id,
      fields: Object.keys(input).join(','),
    })
    if (current.status === 'published') notify('collection_updated')
    return { data: await loadDetail(id) }
  })

  async function changeStatus(request: FastifyRequest, to: 'published' | 'draft' | 'archived') {
    const { id } = idParams.parse(request.params)
    const current = await prisma.collection.findUnique({ where: { id } })
    if (!current) throw notFound('Coleção não encontrada')
    if (current.status !== to) {
      await prisma.collection.update({ where: { id }, data: { status: to } })
      await auditChange(prisma, request, actorOf(request).id, 'collection_status_changed', {
        collectionId: id,
        from: current.status,
        to,
      })
      notify('collection_status_changed')
    }
    return { data: await loadDetail(id) }
  }
  app.post('/v1/admin/collections/:id/publish', { preHandler: write }, (r) =>
    changeStatus(r, 'published'),
  )
  app.post('/v1/admin/collections/:id/unpublish', { preHandler: write }, (r) =>
    changeStatus(r, 'draft'),
  )
  app.post('/v1/admin/collections/:id/archive', { preHandler: write }, (r) =>
    changeStatus(r, 'archived'),
  )

  app.put('/v1/admin/collections/order', { preHandler: write }, async (request) => {
    const { collectionIds } = collectionOrderSchema.parse(request.body)
    if (new Set(collectionIds).size !== collectionIds.length)
      throw invalid('Lista com coleções repetidas.')
    const found = await prisma.collection.count({ where: { id: { in: collectionIds } } })
    if (found !== collectionIds.length) throw invalid('Uma ou mais coleções não existem.')
    await prisma.$transaction(
      collectionIds.map((cid, position) =>
        prisma.collection.update({ where: { id: cid }, data: { position } }),
      ),
    )
    await auditChange(prisma, request, actorOf(request).id, 'collections_reordered', {
      count: collectionIds.length,
    })
    notify('collections_reordered')
    const rows = await prisma.collection.findMany({
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { products: true } } },
    })
    return { data: rows.map(toCollection) }
  })

  /** Define as bolsas da coleção e a ordem delas (lista completa). */
  app.put('/v1/admin/collections/:id/products', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params)
    const { productIds } = collectionProductsSchema.parse(request.body)
    if (new Set(productIds).size !== productIds.length) throw invalid('Lista com bolsas repetidas.')
    const collection = await prisma.collection.findUnique({ where: { id } })
    if (!collection) throw notFound('Coleção não encontrada')
    const found = await prisma.product.count({ where: { id: { in: productIds } } })
    if (found !== productIds.length) throw invalid('Uma ou mais bolsas não existem.')
    await prisma.$transaction([
      prisma.collectionProduct.deleteMany({ where: { collectionId: id } }),
      prisma.collectionProduct.createMany({
        data: productIds.map((productId, position) => ({ collectionId: id, productId, position })),
      }),
      prisma.collection.update({ where: { id }, data: { updatedAt: new Date() } }),
    ])
    await auditChange(prisma, request, actorOf(request).id, 'collection_products_changed', {
      collectionId: id,
      count: productIds.length,
    })
    if (collection.status === 'published') notify('collection_products_changed')
    return { data: await loadDetail(id) }
  })

  app.post('/v1/admin/collections/:id/cover', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params)
    const current = await prisma.collection.findUnique({ where: { id } })
    if (!current) throw notFound('Coleção não encontrada')
    const upload = await readUpload(request)
    const alt = upload.field('alt')?.trim()
    if (!alt) throw invalid('Descreva a imagem de capa (texto alternativo) antes de enviar.')
    const image = await processUploadedImage(upload.filename, upload.buffer)
    const key = newStorageKey('collections')
    await storage.put(key, image.body, image.mimeType)
    try {
      await prisma.collection.update({
        where: { id },
        data: { coverImageKey: key, coverImageAlt: alt.slice(0, 250) },
      })
    } catch (err) {
      await storage.delete(key).catch(() => undefined)
      throw err
    }
    if (current.coverImageKey)
      await deleteObjectIfUnreferenced(prisma, storage, current.coverImageKey, request.log)
    await auditChange(prisma, request, actorOf(request).id, 'collection_updated', {
      collectionId: id,
      fields: 'cover',
    })
    if (current.status === 'published') notify('collection_cover')
    return { data: await loadDetail(id) }
  })

  app.delete('/v1/admin/collections/:id/cover', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params)
    const current = await prisma.collection.findUnique({ where: { id } })
    if (!current) throw notFound('Coleção não encontrada')
    if (current.coverImageKey) {
      await prisma.collection.update({
        where: { id },
        data: { coverImageKey: null, coverImageAlt: null },
      })
      await deleteObjectIfUnreferenced(prisma, storage, current.coverImageKey, request.log)
      await auditChange(prisma, request, actorOf(request).id, 'collection_updated', {
        collectionId: id,
        fields: 'cover_removed',
      })
      if (current.status === 'published') notify('collection_cover')
    }
    return { data: await loadDetail(id) }
  })
}
