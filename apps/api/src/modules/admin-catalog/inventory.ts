import {
  IDEMPOTENCY_HEADER,
  adminInventoryQuerySchema,
  adminMovementListQuerySchema,
  adminMovementSchema,
  idempotencyKeySchema,
  type AdminInventoryRow,
  type AdminMovement,
} from '@dona-linna/shared'
import type { FastifyInstance } from 'fastify'
import { Prisma } from '../../generated/prisma/client.js'
import { AppError, notFound } from '../../lib/app-error.js'
import { auditChange } from '../auth/audit.js'
import { requirePermission, requireSession } from '../auth/plugin.js'
import { getStockLevel, recordMovement } from '../inventory/service.js'
import { actorOf, type AdminCatalogDeps } from './context.js'

/**
 * Estoque administrativo. Reaproveita o serviço transacional da Rodada 01.A:
 * UPDATE condicional atômico (físico nunca abaixo do reservado), movimentação
 * gravada na mesma transação, histórico somente inserção (trigger).
 * Idempotência: cabeçalho Idempotency-Key, único no banco.
 */
export async function adminInventoryRoutes(app: FastifyInstance, deps: AdminCatalogDeps) {
  const { prisma, notify } = deps
  const session = requireSession(deps)
  const read = [session, requirePermission(deps, 'inventory:read')]
  const write = [session, requirePermission(deps, 'inventory:write')]

  app.get('/v1/admin/inventory', { preHandler: read }, async (request) => {
    const q = adminInventoryQuerySchema.parse(request.query)
    const where: Prisma.Sql[] = [Prisma.sql`TRUE`]
    if (q.productId) where.push(Prisma.sql`v.product_id = ${q.productId}::uuid`)
    if (q.q) {
      const like = `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
      where.push(Prisma.sql`(v.sku ILIKE ${like} OR v.color ILIKE ${like} OR p.name ILIKE ${like})`)
    }
    if (q.onlyAvailableBelow !== undefined) {
      where.push(Prisma.sql`COALESCE(i.on_hand - i.reserved, 0) < ${q.onlyAvailableBelow}`)
    }
    const offset = (q.page - 1) * q.pageSize
    const rows = await prisma.$queryRaw<
      {
        variant_id: string
        sku: string
        color: string
        model: string | null
        variant_status: 'active' | 'inactive'
        product_id: string
        product_name: string
        product_slug: string
        product_status: 'draft' | 'active' | 'inactive'
        on_hand: number
        reserved: number
        total: bigint
      }[]
    >`
      SELECT v.id AS variant_id, v.sku, v.color, v.model, v.status AS variant_status,
             p.id AS product_id, p.name AS product_name, p.slug AS product_slug, p.status AS product_status,
             COALESCE(i.on_hand, 0)::int AS on_hand, COALESCE(i.reserved, 0)::int AS reserved,
             COUNT(*) OVER () AS total
      FROM product_variants v
      JOIN products p ON p.id = v.product_id
      LEFT JOIN inventory i ON i.variant_id = v.id
      WHERE ${Prisma.join(where, ' AND ')}
      ORDER BY p.name, v.position, v.sku
      LIMIT ${q.pageSize} OFFSET ${offset}`
    const total = rows[0] ? Number(rows[0].total) : 0
    const data: AdminInventoryRow[] = rows.map((r) => ({
      variantId: r.variant_id,
      sku: r.sku,
      color: r.color,
      model: r.model,
      variantStatus: r.variant_status,
      product: {
        id: r.product_id,
        name: r.product_name,
        slug: r.product_slug,
        status: r.product_status,
      },
      stock: { onHand: r.on_hand, reserved: r.reserved, available: r.on_hand - r.reserved },
    }))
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

  app.get('/v1/admin/inventory/movements', { preHandler: read }, async (request) => {
    const q = adminMovementListQuerySchema.parse(request.query)
    const where: Prisma.InventoryMovementWhereInput = {
      ...(q.variantId ? { variantId: q.variantId } : {}),
      ...(q.productId ? { variant: { productId: q.productId } } : {}),
      ...(q.type ? { type: q.type } : {}),
    }
    const [total, rows] = await Promise.all([
      prisma.inventoryMovement.count({ where }),
      prisma.inventoryMovement.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          actor: { select: { id: true, name: true } },
          variant: {
            select: {
              id: true,
              sku: true,
              color: true,
              model: true,
              product: { select: { id: true, name: true } },
            },
          },
        },
      }),
    ])
    const data: AdminMovement[] = rows.map((m) => ({
      id: m.id,
      createdAt: m.createdAt.toISOString(),
      type: m.type,
      quantityDelta: m.quantityDelta,
      onHandAfter: m.onHandAfter,
      reason: m.reason,
      source: m.source,
      actor: m.actor,
      variant: {
        id: m.variant.id,
        sku: m.variant.sku,
        color: m.variant.color,
        model: m.variant.model,
      },
      product: m.variant.product,
    }))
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

  app.post('/v1/admin/inventory/movements', { preHandler: write }, async (request, reply) => {
    const key = idempotencyKeySchema.parse(request.headers[IDEMPOTENCY_HEADER])
    const input = adminMovementSchema.parse(request.body)
    const actor = actorOf(request)

    /** A mesma chave só pode repetir EXATAMENTE a mesma movimentação. */
    async function replay() {
      const existing = await prisma.inventoryMovement.findUnique({ where: { idempotencyKey: key } })
      if (!existing) return null
      const same =
        existing.variantId === input.variantId &&
        existing.type === input.type &&
        existing.quantityDelta === input.quantityDelta &&
        existing.reason === input.reason
      if (!same)
        throw new AppError(
          409,
          'CONFLICT',
          'Esta chave de idempotência já foi usada para outra movimentação.',
        )
      const stock = await getStockLevel(prisma, existing.variantId)
      return reply
        .status(200)
        .header('idempotent-replayed', 'true')
        .send({ data: { movementId: existing.id, stock } })
    }

    const previous = await replay()
    if (previous) return previous

    const variant = await prisma.productVariant.findUnique({
      where: { id: input.variantId },
      select: { id: true, sku: true, product: { select: { status: true } } },
    })
    if (!variant) throw notFound('Variação não encontrada')

    let result
    try {
      result = await recordMovement(
        prisma,
        input.variantId,
        { ...input, source: 'admin', actorId: actor.id },
        { idempotencyKey: key },
      )
    } catch (err) {
      // Duas requisições simultâneas com a mesma chave: uma grava, a outra cai aqui
      // (transação desfeita por inteiro) e devolve a movimentação já registrada.
      if ((err as { code?: string }).code === 'P2002') {
        const again = await replay()
        if (again) return again
      }
      throw err
    }

    await auditChange(prisma, request, actor.id, 'inventory_movement_recorded', {
      movementId: result.movementId,
      variantId: input.variantId,
      sku: variant.sku,
      type: input.type,
      quantityDelta: input.quantityDelta,
    })
    if (variant.product.status === 'active') notify('inventory_movement')
    return reply.status(201).send({
      data: {
        movementId: result.movementId,
        stock: {
          onHand: result.onHand,
          reserved: result.reserved,
          available: result.onHand - result.reserved,
        },
      },
    })
  })
}
