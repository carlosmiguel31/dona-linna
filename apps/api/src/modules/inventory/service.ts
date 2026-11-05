import {
  inventoryMovementInputSchema,
  reservationInputSchema,
  type InventoryMovementInput,
  type ReservationInput,
} from '@dona-linna/shared'
import type { PrismaClient } from '../../generated/prisma/client.js'
import { AppError } from '../../lib/app-error.js'

/**
 * Serviço de estoque. Garantias:
 *  - on_hand só muda junto com um registro em inventory_movements (mesma transação);
 *  - toda alteração usa UPDATE condicional atômico, sem "ler e depois gravar"
 *    → sem sobrevenda sob concorrência;
 *  - o banco recusa on_hand < 0, reserved < 0 e reserved > on_hand (CHECKs).
 *
 * Ainda NÃO exposto por HTTP: será usado pelo admin autenticado (01.B) e pelos
 * pedidos (rodada de pedidos).
 */

export const insufficientStock = (details?: unknown) =>
  new AppError(409, 'INSUFFICIENT_STOCK', 'Estoque insuficiente', details)

export type MovementResult = { onHand: number; reserved: number; movementId: string }

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]

export type MovementOptions = {
  /** Chave de idempotência (única no banco): a mesma chave nunca gera duas movimentações. */
  idempotencyKey?: string
  /** Executa dentro de uma transação já aberta (ex.: criação de variação com estoque inicial). */
  tx?: Tx
}

async function applyMovement(
  tx: Tx,
  variantId: string,
  m: InventoryMovementInput,
  idempotencyKey?: string,
): Promise<MovementResult> {
  // Garante a linha de saldo (idempotente e segura sob concorrência).
  await tx.$executeRaw`
    INSERT INTO inventory (id, variant_id, on_hand, reserved, updated_at)
    VALUES (gen_random_uuid(), ${variantId}::uuid, 0, 0, now())
    ON CONFLICT (variant_id) DO NOTHING
  `
  // Atualização condicional: o novo saldo físico não pode ficar abaixo do reservado.
  const updated = await tx.$queryRaw<{ on_hand: number; reserved: number }[]>`
    UPDATE inventory
    SET on_hand = on_hand + ${m.quantityDelta}, updated_at = now()
    WHERE variant_id = ${variantId}::uuid AND on_hand + ${m.quantityDelta} >= reserved
    RETURNING on_hand, reserved
  `
  const row = updated[0]
  if (!row) throw insufficientStock({ variantId, quantityDelta: m.quantityDelta })

  const movement = await tx.inventoryMovement.create({
    data: {
      variantId,
      type: m.type,
      quantityDelta: m.quantityDelta,
      onHandAfter: row.on_hand,
      reason: m.reason,
      source: m.source,
      actorId: m.actorId ?? null,
      referenceType: m.referenceType ?? null,
      referenceId: m.referenceId ?? null,
      idempotencyKey: idempotencyKey ?? null,
    },
    select: { id: true },
  })
  return { onHand: row.on_hand, reserved: row.reserved, movementId: movement.id }
}

export async function recordMovement(
  prisma: PrismaClient,
  variantId: string,
  input: InventoryMovementInput,
  opts: MovementOptions = {},
): Promise<MovementResult> {
  const m = inventoryMovementInputSchema.parse(input)
  if (opts.tx) return applyMovement(opts.tx, variantId, m, opts.idempotencyKey)
  return prisma.$transaction((tx) => applyMovement(tx, variantId, m, opts.idempotencyKey))
}

export type ReservationResult = { id: string; expiresAt: Date }

/**
 * Reserva estoque de uma variação ativa de produto ativo.
 * O UPDATE condicional é a trava: duas reservas simultâneas nunca somam mais do
 * que o disponível (o PostgreSQL serializa as atualizações da mesma linha).
 */
export async function reserveStock(
  prisma: PrismaClient,
  variantId: string,
  input: ReservationInput,
): Promise<ReservationResult> {
  const r = reservationInputSchema.parse(input)

  return prisma.$transaction(async (tx) => {
    const updated = await tx.$queryRaw<{ variant_id: string }[]>`
      UPDATE inventory i
      SET reserved = i.reserved + ${r.quantity}, updated_at = now()
      FROM product_variants v
      JOIN products p ON p.id = v.product_id
      WHERE i.variant_id = ${variantId}::uuid
        AND v.id = i.variant_id
        AND v.status = 'active'
        AND p.status = 'active'
        AND i.on_hand - i.reserved >= ${r.quantity}
      RETURNING i.variant_id
    `
    if (updated.length === 0) throw insufficientStock({ variantId, quantity: r.quantity })

    const rows = await tx.$queryRaw<{ id: string; expires_at: Date }[]>`
      INSERT INTO stock_reservations
        (id, variant_id, quantity, status, expires_at, reference_type, reference_id, created_at, updated_at)
      VALUES
        (gen_random_uuid(), ${variantId}::uuid, ${r.quantity}, 'active',
         now() + make_interval(mins => ${r.ttlMinutes}::int), ${r.referenceType}, ${r.referenceId}, now(), now())
      RETURNING id, expires_at
    `
    const row = rows[0]!
    return { id: row.id, expiresAt: row.expires_at }
  })
}

/**
 * Libera uma reserva ativa (cancelamento ou expiração). Idempotente: se a
 * reserva já não estiver ativa, nada muda e retorna false.
 */
export async function releaseReservation(
  prisma: PrismaClient,
  reservationId: string,
  status: 'released' | 'expired' = 'released',
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ variant_id: string; quantity: number }[]>`
      UPDATE stock_reservations
      SET status = ${status}::"ReservationStatus", updated_at = now()
      WHERE id = ${reservationId}::uuid AND status = 'active'
      RETURNING variant_id, quantity
    `
    const row = rows[0]
    if (!row) return false
    await tx.$executeRaw`
      UPDATE inventory SET reserved = reserved - ${row.quantity}, updated_at = now()
      WHERE variant_id = ${row.variant_id}::uuid
    `
    return true
  })
}

/** Expira reservas vencidas (para um job periódico). Retorna quantas foram expiradas. */
export async function expireDueReservations(
  prisma: PrismaClient,
  batchSize = 100,
): Promise<number> {
  const due = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM stock_reservations
    WHERE status = 'active' AND expires_at <= now()
    ORDER BY expires_at
    LIMIT ${batchSize}
  `
  let expired = 0
  for (const { id } of due) {
    if (await releaseReservation(prisma, id, 'expired')) expired++
  }
  return expired
}

/** Saldo atual de uma variação: disponível é sempre derivado. */
export async function getStockLevel(prisma: PrismaClient, variantId: string) {
  const inv = await prisma.inventory.findUnique({
    where: { variantId },
    select: { onHand: true, reserved: true },
  })
  const onHand = inv?.onHand ?? 0
  const reserved = inv?.reserved ?? 0
  return { onHand, reserved, available: onHand - reserved }
}
