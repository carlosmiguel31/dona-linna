import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  expireDueReservations,
  getStockLevel,
  recordMovement,
  releaseReservation,
  reserveStock,
} from '../../src/modules/inventory/service.js'
import { createProduct, createVariant } from './factories.js'
import { openTestDb, resetData } from './test-db.js'

const db = openTestDb()
const prisma = db.prisma

beforeEach(() => resetData(db))
afterAll(() => db.close())

const reservation = (ref: string, quantity = 1) => ({
  quantity,
  ttlMinutes: 30,
  referenceType: 'test',
  referenceId: ref,
})

async function variantWithStock(stock: number) {
  const p = await createProduct(prisma)
  return createVariant(prisma, p.id, { stock })
}

describe('movimentações', () => {
  it('saldo físico é sempre a soma das movimentações', async () => {
    const v = await variantWithStock(10)
    await recordMovement(prisma, v.id, {
      type: 'loss',
      quantityDelta: -2,
      reason: 'Avaria',
      source: 'admin',
    })
    await recordMovement(prisma, v.id, {
      type: 'adjustment',
      quantityDelta: 1,
      reason: 'Contagem',
      source: 'admin',
    })

    const level = await getStockLevel(prisma, v.id)
    const sum = await prisma.inventoryMovement.aggregate({
      where: { variantId: v.id },
      _sum: { quantityDelta: true },
    })
    expect(level).toEqual({ onHand: 9, reserved: 0, available: 9 })
    expect(sum._sum.quantityDelta).toBe(9)

    const last = await prisma.inventoryMovement.findFirst({
      where: { variantId: v.id },
      orderBy: { createdAt: 'desc' },
    })
    expect(last?.onHandAfter).toBe(9)
  })

  it('recusa saída maior que o estoque sem alterar nada', async () => {
    const v = await variantWithStock(3)
    await expect(
      recordMovement(prisma, v.id, {
        type: 'loss',
        quantityDelta: -4,
        reason: 'Teste',
        source: 'admin',
      }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK', statusCode: 409 })
    expect((await getStockLevel(prisma, v.id)).onHand).toBe(3)
    expect(await prisma.inventoryMovement.count({ where: { variantId: v.id } })).toBe(1)
  })

  it('não deixa o físico ficar abaixo do reservado', async () => {
    const v = await variantWithStock(5)
    await reserveStock(prisma, v.id, reservation('r1', 4))
    await expect(
      recordMovement(prisma, v.id, {
        type: 'loss',
        quantityDelta: -2,
        reason: 'Teste',
        source: 'admin',
      }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' })
    expect(await getStockLevel(prisma, v.id)).toEqual({ onHand: 5, reserved: 4, available: 1 })
  })

  it('valida a entrada com Zod antes de tocar no banco', async () => {
    const v = await variantWithStock(1)
    await expect(
      recordMovement(prisma, v.id, {
        type: 'inbound',
        quantityDelta: -1,
        reason: 'x',
        source: 'admin',
      }),
    ).rejects.toThrow(/Sinal da quantidade/)
  })
})

describe('reservas e concorrência', () => {
  it('20 reservas simultâneas com 5 unidades: exatamente 5 confirmadas', async () => {
    const v = await variantWithStock(5)
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) => reserveStock(prisma, v.id, reservation(`c${i}`))),
    )
    const ok = results.filter((r) => r.status === 'fulfilled')
    const failed = results.filter((r) => r.status === 'rejected')
    expect(ok).toHaveLength(5)
    expect(failed).toHaveLength(15)
    for (const f of failed) {
      expect((f as PromiseRejectedResult).reason).toMatchObject({ code: 'INSUFFICIENT_STOCK' })
    }
    expect(await getStockLevel(prisma, v.id)).toEqual({ onHand: 5, reserved: 5, available: 0 })
    expect(
      await prisma.stockReservation.count({ where: { variantId: v.id, status: 'active' } }),
    ).toBe(5)
  })

  it('reservas e baixas concorrentes nunca deixam saldo inválido', async () => {
    const v = await variantWithStock(6)
    await Promise.allSettled([
      ...Array.from({ length: 6 }, (_, i) => reserveStock(prisma, v.id, reservation(`m${i}`))),
      ...Array.from({ length: 6 }, () =>
        recordMovement(prisma, v.id, {
          type: 'loss',
          quantityDelta: -1,
          reason: 'Concorrência',
          source: 'system',
        }),
      ),
    ])
    const level = await getStockLevel(prisma, v.id)
    const active = await prisma.stockReservation.aggregate({
      where: { variantId: v.id, status: 'active' },
      _sum: { quantity: true },
    })
    const sum = await prisma.inventoryMovement.aggregate({
      where: { variantId: v.id },
      _sum: { quantityDelta: true },
    })
    expect(level.onHand).toBeGreaterThanOrEqual(level.reserved)
    expect(level.reserved).toBe(active._sum.quantity ?? 0)
    expect(level.onHand).toBe(sum._sum.quantityDelta)
    expect(level.available).toBeGreaterThanOrEqual(0)
  })

  it('não reserva variação inativa nem produto não publicado', async () => {
    const draft = await createProduct(prisma, { status: 'draft' })
    const vDraft = await createVariant(prisma, draft.id, { stock: 5 })
    await expect(reserveStock(prisma, vDraft.id, reservation('d'))).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
    })
    const p = await createProduct(prisma)
    const vInactive = await createVariant(prisma, p.id, { stock: 5, status: 'inactive' })
    await expect(reserveStock(prisma, vInactive.id, reservation('i'))).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
    })
  })

  it('liberar reserva devolve o disponível e é idempotente', async () => {
    const v = await variantWithStock(2)
    const r = await reserveStock(prisma, v.id, reservation('l', 2))
    expect((await getStockLevel(prisma, v.id)).available).toBe(0)
    expect(await releaseReservation(prisma, r.id)).toBe(true)
    expect(await releaseReservation(prisma, r.id)).toBe(false)
    expect(await getStockLevel(prisma, v.id)).toEqual({ onHand: 2, reserved: 0, available: 2 })
  })

  it('expira apenas reservas vencidas', async () => {
    const v = await variantWithStock(3)
    const vencida = await reserveStock(prisma, v.id, reservation('venc'))
    const vigente = await reserveStock(prisma, v.id, reservation('vig'))
    // Simula a passagem do tempo para a reserva "vencida" (somente no banco de teste).
    await prisma.$executeRaw`UPDATE stock_reservations
      SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'
      WHERE id = ${vencida.id}::uuid`

    expect(await expireDueReservations(prisma)).toBe(1)
    const statuses = await prisma.stockReservation.findMany({ select: { id: true, status: true } })
    expect(statuses.find((s) => s.id === vencida.id)?.status).toBe('expired')
    expect(statuses.find((s) => s.id === vigente.id)?.status).toBe('active')
    expect(await getStockLevel(prisma, v.id)).toEqual({ onHand: 3, reserved: 1, available: 2 })
  })
})
