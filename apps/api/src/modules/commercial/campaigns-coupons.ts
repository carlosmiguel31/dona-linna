import {
  adminCampaignCreateSchema,
  adminCampaignUpdateSchema,
  adminCouponCreateSchema,
  adminCouponListQuerySchema,
  adminCouponUpdateSchema,
  couponConsistencyIssues,
  isWithinPeriod,
  type AdminCampaign,
  type AdminCoupon,
} from '@dona-linna/shared'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js'
import { AppError, notFound } from '../../lib/app-error.js'
import { actorOf, type AdminCatalogDeps } from '../admin-catalog/context.js'
import { auditChange } from '../auth/audit.js'
import { requirePermission, requireSession } from '../auth/plugin.js'

const idParams = z.object({ id: z.uuid() }).strict()
const conflict = (m: string) => new AppError(409, 'CONFLICT', m)
const invalid = (m: string) => new AppError(400, 'VALIDATION_ERROR', m)

async function assertIds(prisma: PrismaClient, productIds?: string[], collectionIds?: string[]) {
  if (productIds?.length) {
    const unique = new Set(productIds)
    if (unique.size !== productIds.length) throw invalid('Lista com bolsas repetidas.')
    if ((await prisma.product.count({ where: { id: { in: productIds } } })) !== unique.size)
      throw invalid('Uma ou mais bolsas não existem.')
  }
  if (collectionIds?.length) {
    const unique = new Set(collectionIds)
    if (unique.size !== collectionIds.length) throw invalid('Lista com coleções repetidas.')
    if ((await prisma.collection.count({ where: { id: { in: collectionIds } } })) !== unique.size)
      throw invalid('Uma ou mais coleções não existem.')
  }
}

/** Período combinado (edição pode mandar só um dos lados). */
function mergedPeriod(
  current: { startsAt: Date | null; endsAt: Date | null },
  input: { startsAt?: string | null; endsAt?: string | null },
) {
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
  return { startsAt, endsAt }
}

// --- Campanhas ---------------------------------------------------------------------

const campaignInclude = {
  products: {
    orderBy: { position: 'asc' },
    include: { product: { select: { id: true, name: true, slug: true, status: true } } },
  },
  collections: {
    orderBy: { position: 'asc' },
    include: { collection: { select: { id: true, name: true, slug: true, status: true } } },
  },
  banners: {
    select: { id: true, internalName: true, status: true },
    orderBy: { priority: 'desc' },
  },
} as const satisfies Prisma.CampaignInclude
type CampaignRecord = Prisma.CampaignGetPayload<{ include: typeof campaignInclude }>

export function toAdminCampaign(c: CampaignRecord, now = new Date()): AdminCampaign {
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    title: c.title,
    description: c.description,
    status: c.status,
    startsAt: c.startsAt?.toISOString() ?? null,
    endsAt: c.endsAt?.toISOString() ?? null,
    live: c.status === 'active' && isWithinPeriod(c, now),
    products: c.products.map((p) => p.product),
    collections: c.collections.map((x) => x.collection),
    banners: c.banners,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  }
}

export async function adminCampaignRoutes(app: FastifyInstance, deps: AdminCatalogDeps) {
  const { prisma, notify } = deps
  const session = requireSession(deps)
  const read = [session, requirePermission(deps, 'marketing:read')]
  const write = [session, requirePermission(deps, 'marketing:write')]

  async function load(id: string) {
    const c = await prisma.campaign.findUnique({ where: { id }, include: campaignInclude })
    if (!c) throw notFound('Campanha não encontrada')
    return c
  }

  app.get('/v1/admin/campaigns', { preHandler: read }, async () => {
    const rows = await prisma.campaign.findMany({
      orderBy: [{ startsAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      include: campaignInclude,
    })
    const now = new Date()
    return { data: rows.map((c) => toAdminCampaign(c, now)) }
  })

  app.get('/v1/admin/campaigns/:id', { preHandler: read }, async (request) => {
    const { id } = idParams.parse(request.params)
    return { data: toAdminCampaign(await load(id)) }
  })

  app.post('/v1/admin/campaigns', { preHandler: write }, async (request, reply) => {
    const {
      productIds = [],
      collectionIds = [],
      ...input
    } = adminCampaignCreateSchema.parse(request.body)
    await assertIds(prisma, productIds, collectionIds)
    const c = await prisma.campaign.create({
      data: {
        ...input,
        status: 'draft',
        products: { create: productIds.map((productId, position) => ({ productId, position })) },
        collections: {
          create: collectionIds.map((collectionId, position) => ({ collectionId, position })),
        },
      },
      include: campaignInclude,
    })
    await auditChange(prisma, request, actorOf(request).id, 'campaign_created', {
      campaignId: c.id,
      slug: c.slug,
    })
    return reply.status(201).send({ data: toAdminCampaign(c) })
  })

  app.patch('/v1/admin/campaigns/:id', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params)
    const { productIds, collectionIds, ...input } = adminCampaignUpdateSchema.parse(request.body)
    const current = await load(id)
    if (current.status === 'archived') throw conflict('Campanha arquivada não pode ser editada.')
    mergedPeriod(current, input)
    await assertIds(prisma, productIds, collectionIds)
    await prisma.$transaction(async (tx) => {
      if (Object.keys(input).length > 0) await tx.campaign.update({ where: { id }, data: input })
      if (productIds) {
        await tx.campaignProduct.deleteMany({ where: { campaignId: id } })
        await tx.campaignProduct.createMany({
          data: productIds.map((productId, position) => ({ campaignId: id, productId, position })),
        })
      }
      if (collectionIds) {
        await tx.campaignCollection.deleteMany({ where: { campaignId: id } })
        await tx.campaignCollection.createMany({
          data: collectionIds.map((collectionId, position) => ({
            campaignId: id,
            collectionId,
            position,
          })),
        })
      }
      if (Object.keys(input).length === 0)
        await tx.campaign.update({ where: { id }, data: { updatedAt: new Date() } })
    })
    const fields = Object.keys(input)
    await auditChange(
      prisma,
      request,
      actorOf(request).id,
      productIds || collectionIds ? 'campaign_items_changed' : 'campaign_updated',
      {
        campaignId: id,
        fields: fields.join(','),
        products: productIds?.length ?? null,
        collections: collectionIds?.length ?? null,
      },
    )
    if (current.status === 'active') notify('campaign_updated')
    return { data: toAdminCampaign(await load(id)) }
  })

  async function changeStatus(request: FastifyRequest, to: 'active' | 'inactive' | 'archived') {
    const { id } = idParams.parse(request.params)
    const current = await load(id)
    if (current.status === 'archived' && to !== 'archived')
      throw conflict('Campanha arquivada não pode ser reativada.')
    if (to === 'active' && current.endsAt && current.endsAt <= new Date())
      throw conflict('O período da campanha já terminou. Ajuste as datas antes de ativar.')
    if (current.status === to) return { data: toAdminCampaign(current) }
    await prisma.campaign.update({ where: { id }, data: { status: to } })
    await auditChange(prisma, request, actorOf(request).id, 'campaign_status_changed', {
      campaignId: id,
      from: current.status,
      to,
    })
    notify('campaign_status_changed')
    return { data: toAdminCampaign(await load(id)) }
  }
  app.post('/v1/admin/campaigns/:id/activate', { preHandler: write }, (r) =>
    changeStatus(r, 'active'),
  )
  app.post('/v1/admin/campaigns/:id/deactivate', { preHandler: write }, (r) =>
    changeStatus(r, 'inactive'),
  )
  app.post('/v1/admin/campaigns/:id/archive', { preHandler: write }, (r) =>
    changeStatus(r, 'archived'),
  )
}

// --- Cupons ------------------------------------------------------------------------

const couponInclude = {
  products: { include: { product: { select: { id: true, name: true } } } },
  collections: { include: { collection: { select: { id: true, name: true } } } },
} as const satisfies Prisma.CouponInclude
type CouponRecord = Prisma.CouponGetPayload<{ include: typeof couponInclude }>

function toAdminCoupon(c: CouponRecord, now = new Date()): AdminCoupon {
  return {
    id: c.id,
    code: c.code,
    description: c.description,
    type: c.type,
    percentOff: c.percentOff,
    amountOffCents: c.amountOffCents,
    minOrderCents: c.minOrderCents,
    maxUses: c.maxUses,
    maxUsesPerCustomer: c.maxUsesPerCustomer,
    combinable: c.combinable,
    status: c.status,
    startsAt: c.startsAt?.toISOString() ?? null,
    endsAt: c.endsAt?.toISOString() ?? null,
    live: c.status === 'active' && isWithinPeriod(c, now),
    products: c.products.map((p) => p.product),
    collections: c.collections.map((x) => x.collection),
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  }
}

/**
 * Cupons: só cadastro e regras. NÃO há resgate, registro de uso nem rota pública
 * (o checkout ainda não existe). Nenhuma escrita aqui toca preço ou estoque.
 */
export async function adminCouponRoutes(app: FastifyInstance, deps: AdminCatalogDeps) {
  const { prisma } = deps
  const session = requireSession(deps)
  const read = [session, requirePermission(deps, 'marketing:read')]
  const write = [session, requirePermission(deps, 'marketing:write')]

  async function load(id: string) {
    const c = await prisma.coupon.findUnique({ where: { id }, include: couponInclude })
    if (!c) throw notFound('Cupom não encontrado')
    return c
  }

  app.get('/v1/admin/coupons', { preHandler: read }, async (request) => {
    const q = adminCouponListQuerySchema.parse(request.query)
    const rows = await prisma.coupon.findMany({
      where: {
        ...(q.status ? { status: q.status } : { status: { not: 'archived' } }),
        ...(q.q ? { code: { contains: q.q.toUpperCase() } } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: couponInclude,
    })
    const now = new Date()
    return { data: rows.map((c) => toAdminCoupon(c, now)) }
  })

  app.get('/v1/admin/coupons/:id', { preHandler: read }, async (request) => {
    const { id } = idParams.parse(request.params)
    return { data: toAdminCoupon(await load(id)) }
  })

  app.post('/v1/admin/coupons', { preHandler: write }, async (request, reply) => {
    const {
      productIds = [],
      collectionIds = [],
      ...input
    } = adminCouponCreateSchema.parse(request.body)
    await assertIds(prisma, productIds, collectionIds)
    const c = await prisma.coupon.create({
      data: {
        ...input,
        status: 'inactive', // nasce inativo: ativar é uma decisão explícita
        products: { create: productIds.map((productId) => ({ productId })) },
        collections: { create: collectionIds.map((collectionId) => ({ collectionId })) },
      },
      include: couponInclude,
    })
    await auditChange(prisma, request, actorOf(request).id, 'coupon_created', {
      couponId: c.id,
      code: c.code,
      type: c.type,
      value: c.type === 'percent' ? c.percentOff : c.amountOffCents,
    })
    return reply.status(201).send({ data: toAdminCoupon(c) })
  })

  app.patch('/v1/admin/coupons/:id', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params)
    const { productIds, collectionIds, ...input } = adminCouponUpdateSchema.parse(request.body)
    const current = await load(id)
    if (current.status === 'archived') throw conflict('Cupom arquivado não pode ser editado.')
    mergedPeriod(current, input)
    // Coerência com os valores atuais (o tipo não muda).
    const merged = {
      type: current.type,
      percentOff: input.percentOff === undefined ? current.percentOff : input.percentOff,
      amountOffCents:
        input.amountOffCents === undefined ? current.amountOffCents : input.amountOffCents,
      minOrderCents:
        input.minOrderCents === undefined ? current.minOrderCents : input.minOrderCents,
      maxUses: input.maxUses === undefined ? current.maxUses : input.maxUses,
      maxUsesPerCustomer:
        input.maxUsesPerCustomer === undefined
          ? current.maxUsesPerCustomer
          : input.maxUsesPerCustomer,
    }
    const issues = couponConsistencyIssues(merged)
    if (issues.length > 0)
      throw new AppError(400, 'VALIDATION_ERROR', issues[0]!.message, { fields: issues })
    await assertIds(prisma, productIds, collectionIds)
    await prisma.$transaction(async (tx) => {
      await tx.coupon.update({ where: { id }, data: { ...input, updatedAt: new Date() } })
      if (productIds) {
        await tx.couponProduct.deleteMany({ where: { couponId: id } })
        await tx.couponProduct.createMany({
          data: productIds.map((productId) => ({ couponId: id, productId })),
        })
      }
      if (collectionIds) {
        await tx.couponCollection.deleteMany({ where: { couponId: id } })
        await tx.couponCollection.createMany({
          data: collectionIds.map((collectionId) => ({ couponId: id, collectionId })),
        })
      }
    })
    const meta: Record<string, string | number | boolean | null> = {
      couponId: id,
      code: current.code,
      fields: Object.keys(input).join(','),
    }
    if (input.percentOff !== undefined) meta.percentFrom = current.percentOff
    if (input.percentOff !== undefined) meta.percentTo = input.percentOff
    if (input.amountOffCents !== undefined) meta.amountFrom = current.amountOffCents
    if (input.amountOffCents !== undefined) meta.amountTo = input.amountOffCents
    await auditChange(prisma, request, actorOf(request).id, 'coupon_updated', meta)
    return { data: toAdminCoupon(await load(id)) }
  })

  async function changeStatus(request: FastifyRequest, to: 'active' | 'inactive' | 'archived') {
    const { id } = idParams.parse(request.params)
    const current = await load(id)
    if (current.status === 'archived' && to !== 'archived')
      throw conflict('Cupom arquivado não pode ser reativado.')
    if (to === 'active' && current.endsAt && current.endsAt <= new Date())
      throw conflict('A validade do cupom já terminou. Ajuste as datas antes de ativar.')
    if (current.status === to) return { data: toAdminCoupon(current) }
    await prisma.coupon.update({ where: { id }, data: { status: to } })
    await auditChange(prisma, request, actorOf(request).id, 'coupon_status_changed', {
      couponId: id,
      code: current.code,
      from: current.status,
      to,
    })
    return { data: toAdminCoupon(await load(id)) }
  }
  app.post('/v1/admin/coupons/:id/activate', { preHandler: write }, (r) =>
    changeStatus(r, 'active'),
  )
  app.post('/v1/admin/coupons/:id/deactivate', { preHandler: write }, (r) =>
    changeStatus(r, 'inactive'),
  )
  app.post('/v1/admin/coupons/:id/archive', { preHandler: write }, (r) =>
    changeStatus(r, 'archived'),
  )
}
