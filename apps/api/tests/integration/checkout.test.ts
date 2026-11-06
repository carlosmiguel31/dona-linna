import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { QuoteResponse } from '@dona-linna/shared'
import { testApp } from './auth-helpers.js'
import { createCollection, createProduct, createVariant } from './factories.js'
import { openTestDb, resetData } from './test-db.js'

/**
 * Cotação da sacola (Rodada 04) contra PostgreSQL real (*_test). Dados de TESTE.
 * Garante: preços e estoque do banco, cupom só como prévia e NENHUM efeito comercial.
 */
const db = openTestDb()
const prisma = db.prisma
let app: FastifyInstance
let logs: string[] = []

beforeAll(async () => {
  app = await testApp(
    db,
    { CHECKOUT_QUOTE_RATE_LIMIT_PER_MINUTE: '1000' },
    {
      write: (l) => void logs.push(l),
    },
  )
})
beforeEach(async () => {
  await resetData(db)
  logs = []
})
afterAll(async () => {
  await app.close()
  await db.close()
})

type Line = { productSlug: string; sku: string; quantity: number; seenPriceCents?: number | null }
const quote = (items: Line[], couponCode?: string | null, extra: Record<string, unknown> = {}) =>
  app.inject({
    method: 'POST',
    url: '/v1/store/checkout/quote',
    payload: { items, ...(couponCode !== undefined ? { couponCode } : {}), ...extra },
  })
const ok = async (items: Line[], couponCode?: string | null) => {
  const res = await quote(items, couponCode)
  expect(res.statusCode, res.body).toBe(200)
  return res.json().data as QuoteResponse
}

/** Bolsa publicada com duas cores (preço próprio na segunda) e estoque. */
async function bag(opts: { slug?: string; price?: number; stock?: number; stock2?: number } = {}) {
  const p = await createProduct(prisma, {
    slug: opts.slug ?? 'agata-teste',
    name: 'Ágata Teste',
    priceCents: opts.price ?? 28990,
    compareAtPriceCents: 34990,
  })
  const black = await createVariant(prisma, p.id, {
    sku: `${(opts.slug ?? 'agata-teste').toUpperCase()}-PRETO`,
    color: 'Preto',
    stock: opts.stock ?? 5,
  })
  const caramel = await createVariant(prisma, p.id, {
    sku: `${(opts.slug ?? 'agata-teste').toUpperCase()}-CARAMELO`,
    color: 'Caramelo',
    priceCents: 30990,
    stock: opts.stock2 ?? 2,
  })
  return { p, black, caramel }
}

async function coupon(over: Record<string, unknown> = {}) {
  return prisma.coupon.create({
    data: {
      code: 'TESTE10',
      type: 'percent',
      percentOff: 10,
      status: 'active',
      combinable: false,
      ...over,
    },
  })
}

/** Tudo que um pedido/reserva/pagamento alteraria. */
async function sideEffects() {
  const inv = await prisma.inventory.aggregate({ _sum: { onHand: true, reserved: true } })
  const tables = await prisma.$queryRaw<{ table_name: string }[]>`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name ~* '(order|pedido|payment|pagamento|cart|sacola)'`
  return {
    reservations: await prisma.stockReservation.count(),
    movements: await prisma.inventoryMovement.count(),
    onHand: inv._sum.onHand,
    reserved: inv._sum.reserved,
    coupons: await prisma.coupon.findMany({ select: { code: true, updatedAt: true } }),
    audit: await prisma.adminAuditLog.count(),
    commerceTables: tables.map((t) => t.table_name),
  }
}

describe('cotação da sacola', () => {
  it('recalcula com preços do banco: várias bolsas, variantes diferentes, subtotais em centavos', async () => {
    const a = await bag()
    const b = await bag({ slug: 'gisa-teste', price: 19990 })
    const q = await ok([
      { productSlug: 'agata-teste', sku: a.black.sku, quantity: 2 },
      { productSlug: 'agata-teste', sku: a.caramel.sku, quantity: 1 },
      { productSlug: 'gisa-teste', sku: b.black.sku, quantity: 1 },
    ])
    expect(q.lines.map((l) => [l.sku, l.status, l.unitPriceCents, l.lineTotalCents])).toEqual([
      [a.black.sku, 'ok', 28990, 57980],
      [a.caramel.sku, 'ok', 30990, 30990],
      [b.black.sku, 'ok', 19990, 19990],
    ])
    expect(q).toMatchObject({
      itemCount: 4,
      subtotalCents: 108960,
      discountCents: 0,
      totalBeforeShippingCents: 108960,
      readyForCheckout: true,
      canPlaceOrder: false,
      shipping: { status: 'not_selected' },
      totalEstimatedCents: null,
      payment: { status: 'pending_integration' },
      coupon: null,
    })
    expect(q.lines[0]).toMatchObject({
      name: 'Ágata Teste',
      color: 'Preto',
      compareAtPriceCents: 34990,
    })
  })

  it('ignora preço/desconto manipulado: campos extras são recusados e o preço visto não entra no cálculo', async () => {
    const a = await bag()
    const manipulated = await quote([
      { productSlug: 'agata-teste', sku: a.black.sku, quantity: 1, unitPriceCents: 1 } as Line,
    ])
    expect(manipulated.statusCode).toBe(400)
    expect((await quote([], null, { discountCents: 99999 })).statusCode).toBe(400)
    expect((await quote([], null, { totalCents: 1 })).statusCode).toBe(400)
    const q = await ok([
      { productSlug: 'agata-teste', sku: a.black.sku, quantity: 1, seenPriceCents: 1 },
    ])
    expect(q.subtotalCents).toBe(28990)
    expect(q.lines[0]!.priceChanged).toEqual({ previousCents: 1, currentCents: 28990 })
  })

  it('mudança de preço depois de adicionar gera aviso e usa o preço novo', async () => {
    const a = await bag()
    await prisma.product.update({ where: { id: a.p.id }, data: { priceCents: 31990 } })
    const q = await ok([
      { productSlug: 'agata-teste', sku: a.black.sku, quantity: 1, seenPriceCents: 28990 },
    ])
    expect(q.lines[0]).toMatchObject({
      unitPriceCents: 31990,
      priceChanged: { previousCents: 28990, currentCents: 31990 },
    })
    expect(q.warnings.join(' ')).toMatch(/mudou de R\$\s?289,90 para R\$\s?319,90/)
    expect(q.readyForCheckout).toBe(true)
  })

  it('estoque insuficiente informa o máximo; esgotado e cor desativada bloqueiam o checkout', async () => {
    const a = await bag({ stock: 3, stock2: 0 })
    const q = await ok([
      { productSlug: 'agata-teste', sku: a.black.sku, quantity: 5 },
      { productSlug: 'agata-teste', sku: a.caramel.sku, quantity: 1 },
    ])
    expect(q.lines.map((l) => [l.status, l.maxQuantity, l.lineTotalCents])).toEqual([
      ['insufficient_stock', 3, 0],
      ['out_of_stock', null, 0],
    ])
    expect(q).toMatchObject({ readyForCheckout: false, subtotalCents: 0, itemCount: 0 })
    // Quantidade dentro do disponível: não revela o estoque.
    const within = await ok([{ productSlug: 'agata-teste', sku: a.black.sku, quantity: 2 }])
    expect(within.lines[0]).toMatchObject({ status: 'ok', maxQuantity: null })
    expect(JSON.stringify(within)).not.toMatch(/onHand|reserved|"stock"/)

    await prisma.productVariant.update({ where: { id: a.black.id }, data: { status: 'inactive' } })
    const off = await ok([{ productSlug: 'agata-teste', sku: a.black.sku, quantity: 1 }])
    expect(off.lines[0]).toMatchObject({ status: 'unavailable', name: null, unitPriceCents: null })
    expect(off.readyForCheckout).toBe(false)
  })

  it('reservas existentes reduzem o disponível (on_hand − reserved)', async () => {
    const a = await bag({ stock: 2 })
    await prisma.inventory.update({ where: { variantId: a.black.id }, data: { reserved: 2 } })
    const q = await ok([{ productSlug: 'agata-teste', sku: a.black.sku, quantity: 1 }])
    expect(q.lines[0]!.status).toBe('out_of_stock')
  })

  it('bolsa despublicada, rascunho, inexistente ou cor de outra bolsa: indisponível', async () => {
    const a = await bag()
    const b = await bag({ slug: 'gisa-teste' })
    await createProduct(prisma, { slug: 'rascunho-teste', status: 'draft' })
    await prisma.product.update({ where: { id: b.p.id }, data: { status: 'inactive' } })
    const q = await ok([
      { productSlug: 'gisa-teste', sku: b.black.sku, quantity: 1 },
      { productSlug: 'rascunho-teste', sku: 'RASCUNHO-X', quantity: 1 },
      { productSlug: 'nao-existe', sku: 'NAO-EXISTE', quantity: 1 },
      // SKU real, mas de outra bolsa:
      { productSlug: 'agata-teste', sku: b.caramel.sku, quantity: 1 },
    ])
    expect(q.lines.every((l) => l.status === 'unavailable' && l.name === null)).toBe(true)
    expect(q).toMatchObject({ readyForCheckout: false, subtotalCents: 0 })
    expect(a.p.id).toBeTruthy()
    expect(JSON.stringify(q)).not.toContain(b.p.id) // nenhum id interno
  })

  it('validação e limites da API', async () => {
    const a = await bag()
    const line = { productSlug: 'agata-teste', sku: a.black.sku, quantity: 1 }
    for (const bad of [0, -1, 1.5, 11, 1e9]) {
      expect((await quote([{ ...line, quantity: bad }])).statusCode).toBe(400)
    }
    expect((await quote([line, line])).statusCode).toBe(400) // cor repetida
    const many = Array.from({ length: 21 }, (_, i) => ({ ...line, sku: `SKU-${i}` }))
    expect((await quote(many)).statusCode).toBe(400)
    expect((await quote([{ ...line, sku: "X'; DROP TABLE products;--" }])).statusCode).toBe(400)
    const huge = await app.inject({
      method: 'POST',
      url: '/v1/store/checkout/quote',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ items: [], pad: 'x'.repeat(20_000) }),
    })
    expect(huge.statusCode).toBe(413)
    const empty = await ok([])
    expect(empty).toMatchObject({ lines: [], readyForCheckout: false, subtotalCents: 0 })
    // Erros sem detalhes internos do banco.
    const res = await quote([{ ...line, quantity: -1 }])
    expect(res.body).not.toMatch(/prisma|postgres|SELECT|stack/i)
    expect(res.headers['cache-control']).toBe('no-store')
    expect((await quote([line])).headers['cache-control']).toBe('no-store')
  })

  it('CORS: a loja pode chamar a cotação; origem desconhecida não', async () => {
    const preflight = (origin: string) =>
      app.inject({
        method: 'OPTIONS',
        url: '/v1/store/checkout/quote',
        headers: {
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type',
        },
      })
    const store = await preflight('http://localhost:3000')
    expect(store.headers['access-control-allow-origin']).toBe('http://localhost:3000')
    const evil = await preflight('https://site-malicioso.exemplo')
    expect(evil.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('limite de requisições por IP (429 previsível)', async () => {
    const limited = await testApp(db, { CHECKOUT_QUOTE_RATE_LIMIT_PER_MINUTE: '3' })
    try {
      const codes: number[] = []
      for (let i = 0; i < 5; i++)
        codes.push(
          (
            await limited.inject({
              method: 'POST',
              url: '/v1/store/checkout/quote',
              payload: { items: [] },
            })
          ).statusCode,
        )
      expect(codes).toEqual([200, 200, 200, 429, 429])
    } finally {
      await limited.close()
    }
  })
})

describe('prévia de cupom na cotação', () => {
  const lineOf = (sku: string, quantity = 1, productSlug = 'agata-teste') => ({
    productSlug,
    sku,
    quantity,
  })

  it('cupom válido: prévia calculada no servidor, código normalizado', async () => {
    const a = await bag()
    await coupon()
    const q = await ok([lineOf(a.black.sku, 2)], ' teste 10 ')
    expect(q.coupon).toMatchObject({
      code: 'TESTE10',
      status: 'applied',
      discountCents: 5798,
      preview: true,
      usageLimitsPending: false,
    })
    expect(q).toMatchObject({
      subtotalCents: 57980,
      discountCents: 5798,
      totalBeforeShippingCents: 52182,
    })
  })

  it('valor fixo nunca passa do valor elegível; total nunca negativo', async () => {
    const a = await bag({ price: 5000 })
    await coupon({ code: 'FIXO', type: 'fixed', percentOff: null, amountOffCents: 9000 })
    const q = await ok([lineOf(a.black.sku)], 'FIXO')
    expect(q).toMatchObject({
      subtotalCents: 5000,
      discountCents: 5000,
      totalBeforeShippingCents: 0,
    })
  })

  it('inexistente, inativo, expirado e futuro: mesma resposta genérica', async () => {
    const a = await bag()
    await coupon({ code: 'INATIVO', status: 'inactive' })
    await coupon({
      code: 'VENCIDO',
      startsAt: new Date(Date.now() - 2e8),
      endsAt: new Date(Date.now() - 1e8),
    })
    await coupon({ code: 'FUTURO', startsAt: new Date(Date.now() + 1e8) })
    const msgs = new Set<string>()
    for (const code of ['NAOEXISTE', 'INATIVO', 'VENCIDO', 'FUTURO']) {
      const q = await ok([lineOf(a.black.sku)], code)
      expect(q.coupon).toMatchObject({ status: 'rejected', reason: 'invalid' })
      expect(q.discountCents).toBe(0)
      msgs.add(q.coupon!.message)
    }
    expect(msgs.size).toBe(1)
  })

  it('compra mínima e restrição por bolsas/coleções', async () => {
    const a = await bag()
    const b = await bag({ slug: 'gisa-teste', price: 10000 })
    const col = await createCollection(prisma, { slug: 'verao-teste' })
    await prisma.collectionProduct.create({
      data: { collectionId: col.id, productId: b.p.id, position: 0 },
    })
    await coupon({ code: 'MINIMO', minOrderCents: 100000 })
    await coupon({ code: 'SOGISA', products: { create: { productId: b.p.id } } })
    await coupon({ code: 'VERAO', collections: { create: { collectionId: col.id } } })

    expect((await ok([lineOf(a.black.sku)], 'MINIMO')).coupon).toMatchObject({
      reason: 'min_order',
    })
    expect((await ok([lineOf(a.black.sku, 4)], 'MINIMO')).coupon).toMatchObject({
      status: 'applied',
    })
    expect((await ok([lineOf(a.black.sku)], 'SOGISA')).coupon).toMatchObject({
      reason: 'not_eligible',
    })
    for (const code of ['SOGISA', 'VERAO']) {
      const q = await ok([lineOf(a.black.sku), lineOf(b.black.sku, 1, 'gisa-teste')], code)
      // 10% só sobre a Gisa (10000), não sobre a Ágata.
      expect(q.coupon).toMatchObject({
        status: 'applied',
        discountCents: 1000,
        eligibleSubtotalCents: 10000,
      })
    }
  })

  it('cupom com limite de uso: prévia sinaliza que os limites dependem do pedido real', async () => {
    const a = await bag()
    await coupon({ code: 'LIMITADO', maxUses: 10, maxUsesPerCustomer: 1 })
    const q = await ok([lineOf(a.black.sku)], 'LIMITADO')
    expect(q.coupon).toMatchObject({ status: 'applied', usageLimitsPending: true })
    expect((q.coupon as { message: string }).message).toMatch(
      /limites de uso.*confirmados ao finalizar/,
    )
  })

  it('sacola sem itens válidos não aplica cupom', async () => {
    await coupon()
    const q = await ok([lineOf('NAO-EXISTE', 1, 'nao-existe')], 'TESTE10')
    expect(q.coupon).toMatchObject({ status: 'rejected', reason: 'cart_not_ready' })
  })
})

describe('sem efeitos comerciais', () => {
  it('cotações (com e sem cupom) não criam pedido, reserva, pagamento, movimento nem uso de cupom', async () => {
    const a = await bag()
    await coupon({ maxUses: 1 })
    const before = await sideEffects()
    for (let i = 0; i < 5; i++) {
      await ok([{ productSlug: 'agata-teste', sku: a.black.sku, quantity: 5 }], 'TESTE10')
      await ok([{ productSlug: 'agata-teste', sku: a.caramel.sku, quantity: 9 }])
    }
    const after = await sideEffects()
    expect(after).toEqual(before)
    expect(after.commerceTables).toEqual([]) // não existem tabelas de pedido/pagamento/sacola
    expect(after.reservations).toBe(0)
  })

  it('logs não registram o conteúdo da sacola nem o cupom', async () => {
    const a = await bag()
    await coupon()
    logs = []
    await ok([{ productSlug: 'agata-teste', sku: a.black.sku, quantity: 1 }], 'TESTE10')
    const all = logs.join('\n')
    expect(all).not.toContain('TESTE10')
    expect(all).not.toContain(a.black.sku)
  })

  it('outras rotas públicas continuam somente leitura', async () => {
    for (const url of ['/v1/store/products', '/v1/store/checkout/quote/x', '/v1/store/checkout']) {
      const res = await app.inject({ method: 'POST', url, payload: {} })
      expect([404, 405]).toContain(res.statusCode)
    }
    expect((await app.inject({ method: 'GET', url: '/v1/store/checkout/quote' })).statusCode).toBe(
      404,
    )
  })
})
