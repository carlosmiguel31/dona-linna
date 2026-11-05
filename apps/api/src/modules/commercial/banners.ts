import {
  BANNER_IMAGE_SLOTS,
  adminBannerCreateSchema,
  adminBannerListQuerySchema,
  adminBannerUpdateSchema,
  isWithinPeriod,
  type AdminBanner,
} from '@dona-linna/shared'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Prisma } from '../../generated/prisma/client.js'
import { AppError, notFound } from '../../lib/app-error.js'
import { actorOf, type AdminCatalogDeps } from '../admin-catalog/context.js'
import { readUpload } from '../admin-catalog/products.js'
import { auditChange } from '../auth/audit.js'
import { requirePermission, requireSession } from '../auth/plugin.js'
import { processUploadedImage } from '../media/images.js'
import { deleteObjectIfUnreferenced } from '../media/service.js'
import { newStorageKey } from '../media/storage.js'

const idParams = z.object({ id: z.uuid() }).strict()
const imageParams = z.object({ id: z.uuid(), slot: z.enum(BANNER_IMAGE_SLOTS) }).strict()
const orderSchema = z.object({ bannerIds: z.array(z.uuid()).min(1).max(100) }).strict()
const conflict = (m: string) => new AppError(409, 'CONFLICT', m)
const invalid = (m: string) => new AppError(400, 'VALIDATION_ERROR', m)

/** Saída das imagens: desktop até 2400 px (largura total em telas densas); celular até 1200 px. */
const OUTPUT_MAX_SIDE = { desktop: 2400, mobile: 1200 } as const

const include = { campaign: { select: { id: true, name: true, slug: true } } } as const
type BannerRecord = Prisma.BannerGetPayload<{ include: typeof include }>

export async function adminBannerRoutes(app: FastifyInstance, deps: AdminCatalogDeps) {
  const { prisma, storage, assetUrl, notify } = deps
  const session = requireSession(deps)
  const read = [session, requirePermission(deps, 'marketing:read')]
  const write = [session, requirePermission(deps, 'marketing:write')]

  const toBanner = (b: BannerRecord, now = new Date()): AdminBanner => ({
    id: b.id,
    internalName: b.internalName,
    title: b.title,
    subtitle: b.subtitle,
    ctaLabel: b.ctaLabel,
    ctaHref: b.ctaHref,
    desktopImage: b.desktopImageKey
      ? { url: assetUrl(b.desktopImageKey), storageKey: b.desktopImageKey }
      : null,
    mobileImage: b.mobileImageKey
      ? { url: assetUrl(b.mobileImageKey), storageKey: b.mobileImageKey }
      : null,
    imageAlt: b.imageAlt,
    placement: b.placement,
    priority: b.priority,
    status: b.status,
    startsAt: b.startsAt?.toISOString() ?? null,
    endsAt: b.endsAt?.toISOString() ?? null,
    publishedAt: b.publishedAt?.toISOString() ?? null,
    live: b.status === 'published' && isWithinPeriod(b, now),
    campaign: b.campaign,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  })

  async function load(id: string) {
    const b = await prisma.banner.findUnique({ where: { id }, include })
    if (!b) throw notFound('Banner não encontrado')
    return b
  }

  async function assertCampaign(campaignId: string | null | undefined) {
    if (!campaignId) return
    const c = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { status: true },
    })
    if (!c) throw invalid('Campanha não encontrada.')
    if (c.status === 'archived') throw invalid('A campanha está arquivada.')
  }

  app.get('/v1/admin/banners', { preHandler: read }, async (request) => {
    const q = adminBannerListQuerySchema.parse(request.query)
    const rows = await prisma.banner.findMany({
      where: {
        ...(q.status ? { status: q.status } : { status: { not: 'archived' } }),
        ...(q.placement ? { placement: q.placement } : {}),
        ...(q.q
          ? {
              OR: [
                { internalName: { contains: q.q, mode: 'insensitive' } },
                { title: { contains: q.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      // Mesma ordem da loja: posição, prioridade (maior primeiro), publicação mais recente, id.
      orderBy: [
        { placement: 'asc' },
        { priority: 'desc' },
        { publishedAt: { sort: 'desc', nulls: 'last' } },
        { id: 'asc' },
      ],
      include,
    })
    const now = new Date()
    return { data: rows.map((b) => toBanner(b, now)) }
  })

  app.get('/v1/admin/banners/:id', { preHandler: read }, async (request) => {
    const { id } = idParams.parse(request.params)
    return { data: toBanner(await load(id)) }
  })

  app.post('/v1/admin/banners', { preHandler: write }, async (request, reply) => {
    const input = adminBannerCreateSchema.parse(request.body)
    await assertCampaign(input.campaignId)
    const b = await prisma.banner.create({ data: { ...input, status: 'draft' }, include })
    await auditChange(prisma, request, actorOf(request).id, 'banner_created', {
      bannerId: b.id,
      placement: b.placement,
    })
    return reply.status(201).send({ data: toBanner(b) })
  })

  app.patch('/v1/admin/banners/:id', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params)
    const input = adminBannerUpdateSchema.parse(request.body)
    const current = await load(id)
    if (current.status === 'archived') throw conflict('Banner arquivado não pode ser editado.')
    await assertCampaign(input.campaignId)
    // Período combinado (um lado pode vir só na edição).
    const startsAt =
      input.startsAt === undefined
        ? current.startsAt
        : input.startsAt
          ? new Date(input.startsAt)
          : null
    const endsAt =
      input.endsAt === undefined ? current.endsAt : input.endsAt ? new Date(input.endsAt) : null
    if (startsAt && endsAt && endsAt <= startsAt)
      throw invalid('O término precisa ser depois do início.')
    const ctaLabel = input.ctaLabel === undefined ? current.ctaLabel : input.ctaLabel
    const ctaHref = input.ctaHref === undefined ? current.ctaHref : input.ctaHref
    if (!ctaLabel !== !ctaHref) throw invalid('Informe o texto e o destino do botão juntos.')
    if (current.status === 'published' && input.imageAlt === null)
      throw invalid('Banner publicado precisa de texto alternativo.')
    const b = await prisma.banner.update({ where: { id }, data: input, include })
    await auditChange(prisma, request, actorOf(request).id, 'banner_updated', {
      bannerId: id,
      fields: Object.keys(input).join(','),
    })
    if (current.status === 'published') notify('banner_updated')
    return { data: toBanner(b) }
  })

  async function changeStatus(request: FastifyRequest, to: 'published' | 'draft' | 'archived') {
    const { id } = idParams.parse(request.params)
    const current = await load(id)
    if (to === 'published') {
      if (current.status === 'archived') throw conflict('Banner arquivado não pode ser publicado.')
      if (!current.desktopImageKey || !current.imageAlt)
        throw conflict('Envie a imagem principal e o texto alternativo antes de publicar.')
      if (current.endsAt && current.endsAt <= new Date())
        throw conflict('O período de exibição já terminou.')
      await assertCampaign(current.campaignId)
    }
    if (current.status === to) return { data: toBanner(current) }
    const b = await prisma.banner.update({
      where: { id },
      data: { status: to, ...(to === 'published' ? { publishedAt: new Date() } : {}) },
      include,
    })
    await auditChange(prisma, request, actorOf(request).id, 'banner_status_changed', {
      bannerId: id,
      from: current.status,
      to,
    })
    if (to === 'published' || current.status === 'published') notify('banner_status_changed')
    return { data: toBanner(b) }
  }
  app.post('/v1/admin/banners/:id/publish', { preHandler: write }, (r) =>
    changeStatus(r, 'published'),
  )
  app.post('/v1/admin/banners/:id/unpublish', { preHandler: write }, (r) =>
    changeStatus(r, 'draft'),
  )
  app.post('/v1/admin/banners/:id/archive', { preHandler: write }, (r) =>
    changeStatus(r, 'archived'),
  )

  /** Reordena banners de uma mesma posição: o primeiro da lista recebe a maior prioridade. */
  app.put('/v1/admin/banners/order', { preHandler: write }, async (request) => {
    const { bannerIds } = orderSchema.parse(request.body)
    if (new Set(bannerIds).size !== bannerIds.length) throw invalid('Lista com banners repetidos.')
    const rows = await prisma.banner.findMany({
      where: { id: { in: bannerIds } },
      select: { id: true, placement: true, status: true },
    })
    if (rows.length !== bannerIds.length) throw invalid('Um ou mais banners não existem.')
    if (new Set(rows.map((r) => r.placement)).size > 1)
      throw invalid('Reordene banners de uma posição por vez.')
    const n = bannerIds.length
    await prisma.$transaction(
      bannerIds.map((id, i) =>
        prisma.banner.update({ where: { id }, data: { priority: Math.min(1000, (n - i) * 10) } }),
      ),
    )
    await auditChange(prisma, request, actorOf(request).id, 'banner_updated', {
      fields: 'priority',
      count: n,
    })
    if (rows.some((r) => r.status === 'published')) notify('banners_reordered')
    const updated = await prisma.banner.findMany({ where: { id: { in: bannerIds } }, include })
    const now = new Date()
    return {
      data: bannerIds.map((id) =>
        toBanner(
          updated.find((u) => u.id === id)!,
          now,
        ),
      ),
    }
  })

  /** Imagem desktop ou celular. Chave gerada pelo servidor; a anterior só é apagada sem outros usos. */
  app.post('/v1/admin/banners/:id/images/:slot', { preHandler: write }, async (request) => {
    const { id, slot } = imageParams.parse(request.params)
    const current = await load(id)
    if (current.status === 'archived') throw conflict('Banner arquivado não pode ser editado.')
    const upload = await readUpload(request)
    const alt = upload.field('alt')?.trim()
    if (alt && alt.length > 250) throw invalid('Texto alternativo: até 250 caracteres.')
    if (!alt && !current.imageAlt)
      throw invalid('Descreva a imagem (texto alternativo) antes de enviar.')
    const image = await processUploadedImage(upload.filename, upload.buffer, {
      outputMaxSide: OUTPUT_MAX_SIDE[slot],
    })
    const key = newStorageKey('banners')
    await storage.put(key, image.body, image.mimeType)
    const column = slot === 'desktop' ? 'desktopImageKey' : 'mobileImageKey'
    let b
    try {
      b = await prisma.banner.update({
        where: { id },
        data: { [column]: key, ...(alt ? { imageAlt: alt } : {}) },
        include,
      })
    } catch (err) {
      await storage.delete(key).catch(() => undefined)
      throw err
    }
    const previous = current[column]
    if (previous) await deleteObjectIfUnreferenced(prisma, storage, previous, request.log)
    await auditChange(prisma, request, actorOf(request).id, 'banner_image_changed', {
      bannerId: id,
      slot,
      bytes: image.byteSize,
    })
    if (current.status === 'published') notify('banner_image_changed')
    return { data: toBanner(b) }
  })

  app.delete('/v1/admin/banners/:id/images/:slot', { preHandler: write }, async (request) => {
    const { id, slot } = imageParams.parse(request.params)
    const current = await load(id)
    if (slot === 'desktop' && current.status === 'published')
      throw conflict(
        'Banner publicado precisa da imagem principal. Retire da loja antes de removê-la.',
      )
    const column = slot === 'desktop' ? 'desktopImageKey' : 'mobileImageKey'
    const previous = current[column]
    if (!previous) return { data: toBanner(current) }
    const b = await prisma.banner.update({ where: { id }, data: { [column]: null }, include })
    await deleteObjectIfUnreferenced(prisma, storage, previous, request.log)
    await auditChange(prisma, request, actorOf(request).id, 'banner_image_changed', {
      bannerId: id,
      slot,
      removed: true,
    })
    if (current.status === 'published') notify('banner_image_changed')
    return { data: toBanner(b) }
  })
}
