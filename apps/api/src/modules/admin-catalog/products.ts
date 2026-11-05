import {
  adminImageUpdateSchema,
  adminProductCreateSchema,
  adminProductListQuerySchema,
  adminProductUpdateSchema,
  adminVariantCreateSchema,
  adminVariantUpdateSchema,
  imageOrderSchema,
  type AdminProductListItem,
} from '@dona-linna/shared'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { Prisma, type PrismaClient } from '../../generated/prisma/client.js'
import { AppError, notFound } from '../../lib/app-error.js'
import { auditChange } from '../auth/audit.js'
import { requirePermission, requireSession } from '../auth/plugin.js'
import { recordMovement } from '../inventory/service.js'
import { processUploadedImage } from '../media/images.js'
import { deleteObjectIfUnreferenced } from '../media/service.js'
import { newStorageKey } from '../media/storage.js'
import {
  actorOf,
  productDetailInclude,
  toAdminImage,
  toAdminProduct,
  type AdminCatalogDeps,
} from './context.js'

const idParams = z.object({ id: z.uuid() }).strict()
const imageParams = z.object({ id: z.uuid(), imageId: z.uuid() }).strict()

export const MAX_IMAGES_PER_PRODUCT = 20

const invalid = (message: string) => new AppError(400, 'VALIDATION_ERROR', message)
const conflict = (message: string) => new AppError(409, 'CONFLICT', message)

async function assertCollectionsExist(prisma: PrismaClient, ids: string[]) {
  if (ids.length === 0) return
  const found = await prisma.collection.count({ where: { id: { in: ids } } })
  if (found !== new Set(ids).size) throw invalid('Uma ou mais coleções não existem.')
}

/** Lê um arquivo multipart com limites; campos de texto devem vir ANTES do arquivo. */
export async function readUpload(request: FastifyRequest) {
  if (!request.isMultipart()) throw invalid('Envie o arquivo como multipart/form-data.')
  let part
  try {
    part = await request.file()
  } catch {
    throw invalid('Envio inválido.')
  }
  if (!part) throw invalid('Nenhum arquivo enviado.')
  let buffer: Buffer
  try {
    buffer = await part.toBuffer()
  } catch (err) {
    if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
      throw new AppError(413, 'VALIDATION_ERROR', 'Arquivo maior que 10 MB.')
    }
    throw invalid('Não foi possível ler o arquivo.')
  }
  const field = (name: string): string | undefined => {
    const f = part.fields[name]
    const v = Array.isArray(f) ? f[0] : f
    return v && 'value' in v && typeof v.value === 'string' ? v.value : undefined
  }
  return { filename: part.filename, buffer, field }
}

export async function adminProductRoutes(app: FastifyInstance, deps: AdminCatalogDeps) {
  const { prisma, storage, assetUrl, notify } = deps
  const session = requireSession(deps)
  const read = [session, requirePermission(deps, 'catalog:read')]
  const write = [session, requirePermission(deps, 'catalog:write')]

  async function loadDetail(id: string) {
    const p = await prisma.product.findUnique({ where: { id }, include: productDetailInclude })
    if (!p) throw notFound('Bolsa não encontrada')
    return p
  }

  // --- Listagem ------------------------------------------------------------
  app.get('/v1/admin/products', { preHandler: read }, async (request) => {
    const q = adminProductListQuerySchema.parse(request.query)
    const where: Prisma.Sql[] = [Prisma.sql`TRUE`]
    if (q.status) where.push(Prisma.sql`p.status = ${q.status}::"ProductStatus"`)
    if (q.collectionId) {
      where.push(
        Prisma.sql`EXISTS (SELECT 1 FROM collection_products cp WHERE cp.product_id = p.id AND cp.collection_id = ${q.collectionId}::uuid)`,
      )
    }
    if (q.q) {
      const like = `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
      where.push(Prisma.sql`(p.name ILIKE ${like} OR p.slug ILIKE ${like} OR p.reference_code ILIKE ${like}
        OR EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.sku ILIKE ${like}))`)
    }
    const offset = (q.page - 1) * q.pageSize
    const rows = await prisma.$queryRaw<{ id: string; total: bigint }[]>`
      SELECT p.id, COUNT(*) OVER () AS total FROM products p
      WHERE ${Prisma.join(where, ' AND ')}
      ORDER BY p.updated_at DESC, p.id
      LIMIT ${q.pageSize} OFFSET ${offset}`
    const total = rows[0] ? Number(rows[0].total) : 0
    const records = await prisma.product.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
      include: {
        variants: { include: { inventory: true }, orderBy: { position: 'asc' } },
        images: { orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }], take: 1 },
      },
    })
    const byId = new Map(records.map((r) => [r.id, r]))
    const data: AdminProductListItem[] = rows.flatMap(({ id }) => {
      const p = byId.get(id)
      if (!p) return []
      const img = p.images[0]
      return [
        {
          id: p.id,
          slug: p.slug,
          name: p.name,
          status: p.status,
          priceCents: p.priceCents,
          compareAtPriceCents: p.compareAtPriceCents,
          isFeatured: p.isFeatured,
          referenceCode: p.referenceCode,
          variantCount: p.variants.length,
          activeVariantCount: p.variants.filter((v) => v.status === 'active').length,
          skus: p.variants.map((v) => v.sku),
          available: p.variants.reduce(
            (sum, v) =>
              sum + Math.max(0, (v.inventory?.onHand ?? 0) - (v.inventory?.reserved ?? 0)),
            0,
          ),
          primaryImage: img ? { url: assetUrl(img.storageKey), alt: img.alt } : null,
          updatedAt: p.updatedAt.toISOString(),
        },
      ]
    })
    return {
      data,
      pagination: {
        page: q.page,
        pageSize: q.pageSize,
        total,
        totalPages: Math.ceil(total / q.pageSize),
      },
    }
  })

  app.get('/v1/admin/products/:id', { preHandler: read }, async (request) => {
    const { id } = idParams.parse(request.params)
    return { data: toAdminProduct(await loadDetail(id), assetUrl) }
  })

  // --- Cadastro --------------------------------------------------------------
  app.post('/v1/admin/products', { preHandler: write }, async (request, reply) => {
    const input = adminProductCreateSchema.parse(request.body)
    await assertCollectionsExist(prisma, input.collectionIds)
    const actor = actorOf(request)
    const { firstVariant, collectionIds, initialStock, ...product } = input

    const id = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: { ...product, status: 'draft' },
        select: { id: true },
      })
      const variant = await tx.productVariant.create({
        data: { ...firstVariant, productId: created.id },
        select: { id: true },
      })
      await tx.inventory.create({ data: { variantId: variant.id } })
      if (initialStock > 0) {
        await recordMovement(
          prisma,
          variant.id,
          {
            type: 'inbound',
            quantityDelta: initialStock,
            reason: 'Estoque inicial no cadastro da bolsa',
            source: 'admin',
            actorId: actor.id,
          },
          { tx },
        )
      }
      for (const collectionId of new Set(collectionIds)) {
        const max = await tx.collectionProduct.aggregate({
          where: { collectionId },
          _max: { position: true },
        })
        await tx.collectionProduct.create({
          data: { collectionId, productId: created.id, position: (max._max.position ?? -1) + 1 },
        })
      }
      return created.id
    })

    await auditChange(prisma, request, actor.id, 'product_created', {
      productId: id,
      slug: product.slug,
      initialStock,
    })
    return reply.status(201).send({ data: toAdminProduct(await loadDetail(id), assetUrl) })
  })

  // --- Edição ----------------------------------------------------------------
  app.patch('/v1/admin/products/:id', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params)
    const input = adminProductUpdateSchema.parse(request.body)
    const current = await loadDetail(id)
    const nextPrice = input.priceCents ?? current.priceCents
    const nextCompare =
      input.compareAtPriceCents === undefined
        ? current.compareAtPriceCents
        : input.compareAtPriceCents
    if (nextCompare !== null && nextCompare <= nextPrice) {
      throw invalid('O preço "de" (riscado) precisa ser maior que o preço de venda.')
    }
    const { collectionIds, ...fields } = input
    if (collectionIds) await assertCollectionsExist(prisma, collectionIds)

    await prisma.$transaction(async (tx) => {
      if (Object.keys(fields).length > 0) await tx.product.update({ where: { id }, data: fields })
      if (collectionIds) {
        await tx.collectionProduct.deleteMany({
          where: { productId: id, collectionId: { notIn: collectionIds } },
        })
        const existing = new Set(current.collections.map((c) => c.collection.id))
        for (const collectionId of new Set(collectionIds.filter((c) => !existing.has(c)))) {
          const max = await tx.collectionProduct.aggregate({
            where: { collectionId },
            _max: { position: true },
          })
          await tx.collectionProduct.create({
            data: { collectionId, productId: id, position: (max._max.position ?? -1) + 1 },
          })
        }
        // Mudança só em coleções também deve atualizar a data da bolsa.
        if (Object.keys(fields).length === 0)
          await tx.product.update({ where: { id }, data: { updatedAt: new Date() } })
      }
    })

    const meta: Record<string, string | number | boolean | null> = {
      productId: id,
      fields: Object.keys(input).join(','),
    }
    if (input.priceCents !== undefined && input.priceCents !== current.priceCents) {
      meta.priceFrom = current.priceCents
      meta.priceTo = input.priceCents
    }
    await auditChange(prisma, request, actorOf(request).id, 'product_updated', meta)
    if (current.status === 'active') notify('product_updated')
    return { data: toAdminProduct(await loadDetail(id), assetUrl) }
  })

  // --- Status ----------------------------------------------------------------
  async function changeStatus(request: FastifyRequest, to: 'active' | 'draft' | 'inactive') {
    const { id } = idParams.parse(request.params)
    const current = await loadDetail(id)
    if (to === 'active' && !current.variants.some((v) => v.status === 'active')) {
      throw conflict('Cadastre ao menos uma variação ativa antes de publicar.')
    }
    if (current.status !== to) {
      await prisma.product.update({
        where: { id },
        data: {
          status: to,
          ...(to === 'active' && !current.publishedAt ? { publishedAt: new Date() } : {}),
        },
      })
      await auditChange(prisma, request, actorOf(request).id, 'product_status_changed', {
        productId: id,
        from: current.status,
        to,
      })
      notify('product_status_changed')
    }
    return { data: toAdminProduct(await loadDetail(id), assetUrl) }
  }
  app.post('/v1/admin/products/:id/publish', { preHandler: write }, (r) =>
    changeStatus(r, 'active'),
  )
  app.post('/v1/admin/products/:id/unpublish', { preHandler: write }, (r) =>
    changeStatus(r, 'draft'),
  )
  app.post('/v1/admin/products/:id/deactivate', { preHandler: write }, (r) =>
    changeStatus(r, 'inactive'),
  )

  // --- Variações -------------------------------------------------------------
  app.post('/v1/admin/products/:id/variants', { preHandler: write }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const { initialStock, ...input } = adminVariantCreateSchema.parse(request.body)
    const product = await loadDetail(id)
    const actor = actorOf(request)
    const variantId = await prisma.$transaction(async (tx) => {
      const v = await tx.productVariant.create({
        data: { ...input, productId: id, position: input.position || product.variants.length },
        select: { id: true },
      })
      await tx.inventory.create({ data: { variantId: v.id } })
      if (initialStock > 0) {
        await recordMovement(
          prisma,
          v.id,
          {
            type: 'inbound',
            quantityDelta: initialStock,
            reason: 'Estoque inicial no cadastro da variação',
            source: 'admin',
            actorId: actor.id,
          },
          { tx },
        )
      }
      return v.id
    })
    await auditChange(prisma, request, actor.id, 'variant_created', {
      productId: id,
      variantId,
      sku: input.sku,
      initialStock,
    })
    if (product.status === 'active') notify('variant_created')
    return reply.status(201).send({ data: toAdminProduct(await loadDetail(id), assetUrl) })
  })

  app.patch('/v1/admin/variants/:id', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params)
    const input = adminVariantUpdateSchema.parse(request.body)
    const variant = await prisma.productVariant.findUnique({
      where: { id },
      include: { product: { include: { variants: true } } },
    })
    if (!variant) throw notFound('Variação não encontrada')
    if (
      input.status === 'inactive' &&
      variant.status === 'active' &&
      variant.product.status === 'active' &&
      variant.product.variants.filter((v) => v.status === 'active').length === 1
    ) {
      throw conflict(
        'Esta é a última variação ativa de uma bolsa publicada. Retire a bolsa da loja antes de desativá-la.',
      )
    }
    await prisma.productVariant.update({ where: { id }, data: input })
    const meta: Record<string, string | number | boolean | null> = {
      productId: variant.productId,
      variantId: id,
      fields: Object.keys(input).join(','),
    }
    if (input.priceCents !== undefined && input.priceCents !== variant.priceCents) {
      meta.priceFrom = variant.priceCents
      meta.priceTo = input.priceCents
    }
    await auditChange(prisma, request, actorOf(request).id, 'variant_updated', meta)
    if (variant.product.status === 'active') notify('variant_updated')
    return { data: toAdminProduct(await loadDetail(variant.productId), assetUrl) }
  })

  // --- Fotos ---------------------------------------------------------------
  app.post('/v1/admin/products/:id/images', { preHandler: write }, async (request, reply) => {
    const { id } = idParams.parse(request.params)
    const product = await loadDetail(id)
    if (product.images.length >= MAX_IMAGES_PER_PRODUCT)
      throw conflict(`Limite de ${MAX_IMAGES_PER_PRODUCT} fotos por bolsa.`)

    const upload = await readUpload(request)
    const meta = adminImageUpdateSchema.safeParse({
      alt: upload.field('alt'),
      variantId: upload.field('variantId') || undefined,
    })
    if (!meta.success || !meta.data.alt)
      throw invalid('Descreva a foto (texto alternativo) antes de enviar.')
    const variantId = meta.data.variantId ?? null
    if (variantId && !product.variants.some((v) => v.id === variantId))
      throw invalid('A variação não pertence a esta bolsa.')

    const image = await processUploadedImage(upload.filename, upload.buffer)
    const key = newStorageKey('products')
    await storage.put(key, image.body, image.mimeType)

    let created
    try {
      created = await prisma.$transaction(async (tx) => {
        const agg = await tx.productImage.aggregate({
          where: { productId: id },
          _max: { position: true },
          _count: { _all: true },
        })
        return tx.productImage.create({
          data: {
            productId: id,
            variantId,
            storageKey: key,
            alt: meta.data.alt!,
            width: image.width,
            height: image.height,
            byteSize: image.byteSize,
            mimeType: image.mimeType,
            position: (agg._max.position ?? -1) + 1,
            isPrimary: agg._count._all === 0,
          },
        })
      })
    } catch (err) {
      await storage.delete(key).catch(() => undefined) // compensação: não deixa objeto órfão
      throw err
    }
    await auditChange(prisma, request, actorOf(request).id, 'image_uploaded', {
      productId: id,
      imageId: created.id,
      bytes: image.byteSize,
    })
    if (product.status === 'active') notify('image_uploaded')
    return reply.status(201).send({ data: toAdminImage(created, assetUrl) })
  })

  async function loadImage(productId: string, imageId: string) {
    const img = await prisma.productImage.findFirst({ where: { id: imageId, productId } })
    if (!img) throw notFound('Foto não encontrada')
    return img
  }

  app.patch('/v1/admin/products/:id/images/:imageId', { preHandler: write }, async (request) => {
    const { id, imageId } = imageParams.parse(request.params)
    const input = adminImageUpdateSchema.parse(request.body)
    await loadImage(id, imageId)
    if (input.variantId) {
      const ok = await prisma.productVariant.count({
        where: { id: input.variantId, productId: id },
      })
      if (!ok) throw invalid('A variação não pertence a esta bolsa.')
    }
    const updated = await prisma.productImage.update({ where: { id: imageId }, data: input })
    await auditChange(prisma, request, actorOf(request).id, 'image_updated', {
      productId: id,
      imageId,
      fields: Object.keys(input).join(','),
    })
    notify('image_updated')
    return { data: toAdminImage(updated, assetUrl) }
  })

  app.post(
    '/v1/admin/products/:id/images/:imageId/primary',
    { preHandler: write },
    async (request) => {
      const { id, imageId } = imageParams.parse(request.params)
      await loadImage(id, imageId)
      await prisma.$transaction([
        prisma.productImage.updateMany({
          where: { productId: id, isPrimary: true },
          data: { isPrimary: false },
        }),
        prisma.productImage.update({ where: { id: imageId }, data: { isPrimary: true } }),
      ])
      await auditChange(prisma, request, actorOf(request).id, 'image_updated', {
        productId: id,
        imageId,
        fields: 'isPrimary',
      })
      notify('image_primary')
      return { data: toAdminProduct(await loadDetail(id), assetUrl) }
    },
  )

  app.put('/v1/admin/products/:id/images/order', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params)
    const { imageIds } = imageOrderSchema.parse(request.body)
    const current = await prisma.productImage.findMany({
      where: { productId: id },
      select: { id: true },
    })
    const set = new Set(current.map((c) => c.id))
    if (
      imageIds.length !== set.size ||
      new Set(imageIds).size !== imageIds.length ||
      !imageIds.every((i) => set.has(i))
    ) {
      throw invalid('Envie a lista completa das fotos desta bolsa, sem repetições.')
    }
    await prisma.$transaction(
      imageIds.map((imgId, position) =>
        prisma.productImage.update({ where: { id: imgId }, data: { position } }),
      ),
    )
    await auditChange(prisma, request, actorOf(request).id, 'images_reordered', {
      productId: id,
      count: imageIds.length,
    })
    notify('images_reordered')
    return { data: toAdminProduct(await loadDetail(id), assetUrl) }
  })

  app.delete('/v1/admin/products/:id/images/:imageId', { preHandler: write }, async (request) => {
    const { id, imageId } = imageParams.parse(request.params)
    const img = await loadImage(id, imageId)
    await prisma.$transaction(async (tx) => {
      await tx.productImage.delete({ where: { id: imageId } })
      if (img.isPrimary) {
        const next = await tx.productImage.findFirst({
          where: { productId: id },
          orderBy: { position: 'asc' },
        })
        if (next)
          await tx.productImage.update({ where: { id: next.id }, data: { isPrimary: true } })
      }
    })
    // O objeto só é removido se nenhum outro registro ainda o utiliza.
    const object = await deleteObjectIfUnreferenced(prisma, storage, img.storageKey, request.log)
    await auditChange(prisma, request, actorOf(request).id, 'image_deleted', {
      productId: id,
      imageId,
      object,
    })
    notify('image_deleted')
    return { data: toAdminProduct(await loadDetail(id), assetUrl) }
  })
}
