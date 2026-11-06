import { createHmac } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { QuoteResponse, ShippingQuoteResponse } from '@dona-linna/shared'
import { PASSWORDS, authed, loginOk, seedAdmins, testApp } from './auth-helpers.js'
import { createProduct, createVariant } from './factories.js'
import { openTestDb, resetData } from './test-db.js'

/**
 * Frete (Rodada 05) contra PostgreSQL real (*_test). O Melhor Envio é SIMULADO aqui por um
 * fetch determinístico — isto NÃO é homologação no Sandbox real (ver docs/SHIPPING.md).
 */
const db = openTestDb()
const prisma = db.prisma
const SECRET = 'segredo-de-frete-de-teste-com-mais-de-32-caracteres'
const ORIGIN = '01001000'
const jwt = () =>
  [
    Buffer.from('{"alg":"none"}').toString('base64url'),
    Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 30 * 86400 })).toString(
      'base64url',
    ),
    'assinatura-de-teste',
  ].join('.')
const TOKEN = jwt()

const baseEnv = {
  MELHOR_ENVIO_ENV: 'sandbox',
  MELHOR_ENVIO_ACCESS_TOKEN: TOKEN,
  MELHOR_ENVIO_TOKEN_FILE: '/tmp/dl-nao-existe/melhor-envio.json',
  MELHOR_ENVIO_CONTACT_EMAIL: 'tecnico@teste.local',
  SHIPPING_ORIGIN_CEP: ORIGIN,
  SHIPPING_QUOTE_SECRET: SECRET,
  SHIPPING_QUOTE_RATE_LIMIT_PER_MINUTE: '1000',
  CHECKOUT_QUOTE_RATE_LIMIT_PER_MINUTE: '1000',
}

type Call = { url: string; body: Record<string, unknown>; headers: Record<string, string> }
let calls: Call[] = []
let reply: () => Response = () => ok()
let logs: string[] = []
const services = [
  {
    id: 2,
    name: 'SEDEX',
    custom_price: '45.10',
    custom_delivery_range: { min: 2, max: 3 },
    packages: [{}],
    company: { name: 'Correios' },
  },
  {
    id: 1,
    name: 'PAC',
    custom_price: '27.50',
    custom_delivery_range: { min: 7, max: 8 },
    packages: [{}],
    company: { name: 'Correios' },
  },
  {
    id: 3,
    name: '.Com',
    error: 'Serviço indisponível para o trecho.',
    company: { name: 'Jadlog' },
  },
]
const ok = (body: unknown = services) => new Response(JSON.stringify(body), { status: 200 })
const shippingFetch = (async (url: string, init: RequestInit) => {
  calls.push({
    url: String(url),
    body: JSON.parse(String(init.body)),
    headers: init.headers as Record<string, string>,
  })
  return reply()
}) as unknown as typeof fetch

let app: FastifyInstance
const makeApp = (extra: Record<string, string> = {}) =>
  testApp(
    db,
    { ...baseEnv, ...extra },
    { write: (l) => void logs.push(l) },
    {
      shippingFetch,
      shippingSleep: async () => undefined,
    },
  )

beforeAll(async () => {
  app = await makeApp()
})
beforeEach(async () => {
  await resetData(db)
  calls = []
  logs = []
  reply = () => ok()
  // Cache do frete é por instância: app novo por teste evita interferência.
  await app.close()
  app = await makeApp()
})
afterAll(async () => {
  await app.close()
  await db.close()
})

async function bag(opts: { price?: number; stock?: number } = {}) {
  const p = await createProduct(prisma, {
    slug: 'agata-teste',
    name: 'Ágata Teste',
    priceCents: opts.price ?? 28990,
  })
  const v = await createVariant(prisma, p.id, {
    sku: 'AGATA-PRETO',
    color: 'Preto',
    stock: opts.stock ?? 3,
  })
  return { p, v }
}
const item = (quantity = 1) => ({ productSlug: 'agata-teste', sku: 'AGATA-PRETO', quantity })
const shipQuote = (body: Record<string, unknown>, a = app) =>
  a.inject({ method: 'POST', url: '/v1/store/shipping/quote', payload: body })
const shipOk = async (cep = '30130-010', items = [item()], a = app) => {
  const res = await shipQuote({ cep, items }, a)
  expect(res.statusCode, res.body).toBe(200)
  return res.json().data as ShippingQuoteResponse
}
const cartQuote = async (body: Record<string, unknown>, a = app) => {
  const res = await a.inject({ method: 'POST', url: '/v1/store/checkout/quote', payload: body })
  expect(res.statusCode, res.body).toBe(200)
  return res.json().data as QuoteResponse
}
async function sideEffects() {
  const inv = await prisma.inventory.aggregate({ _sum: { onHand: true, reserved: true } })
  const tables = await prisma.$queryRaw<{ table_name: string }[]>`
    SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
    AND table_name ~* '(order|pedido|payment|pagamento|label|etiqueta|shipment|frete)'`
  return {
    reservations: await prisma.stockReservation.count(),
    movements: await prisma.inventoryMovement.count(),
    onHand: inv._sum.onHand,
    reserved: inv._sum.reserved,
    tables: tables.map((t) => t.table_name),
  }
}

describe('cotação de frete', () => {
  it('usa preço, peso e medidas do banco; origem do servidor; devolve só modalidades cotadas', async () => {
    const { v } = await bag()
    await prisma.productVariant.update({
      where: { id: v.id },
      data: { weightG: 850, heightMm: 251, widthMm: 120, lengthMm: 320 },
    })
    const before = await sideEffects()
    const q = await shipOk()
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://sandbox.melhorenvio.com.br/api/v2/me/shipment/calculate')
    expect(calls[0]!.headers['user-agent']).toBe('Dona Linna Loja (tecnico@teste.local)')
    expect(calls[0]!.body).toEqual({
      from: { postal_code: ORIGIN },
      to: { postal_code: '30130010' },
      products: [
        {
          id: 'AGATA-PRETO',
          height: 26,
          width: 12,
          length: 32,
          weight: 0.85,
          insurance_value: 289.9,
          quantity: 1,
        },
      ],
      options: { receipt: false, own_hand: false },
    })
    expect(q.status).toBe('ok')
    expect(q.cep).toBe('30130010')
    expect(
      q.options.map((o) => [
        o.serviceId,
        o.carrier,
        o.serviceName,
        o.priceCents,
        o.deliveryDaysMin,
        o.deliveryDaysMax,
        o.simulated,
      ]),
    ).toEqual([
      ['1', 'Correios', 'PAC', 2750, 7, 8, false],
      ['2', 'Correios', 'SEDEX', 4510, 2, 3, false],
    ])
    expect(q.options.every((o) => o.selectionToken.length > 40)).toBe(true)
    expect(new Date(q.expiresAt!).getTime()).toBeGreaterThan(Date.now())
    // Sem efeitos: nenhum pedido, pagamento, etiqueta, reserva ou movimento.
    expect(await sideEffects()).toEqual(before)
    expect(before.tables).toEqual([])
    const raw = JSON.stringify(q)
    expect(raw).not.toContain(TOKEN)
    expect(raw).not.toContain(SECRET)
  })

  it('sem CEP de origem (ou segredo): recusa sem chamar o provedor', async () => {
    await bag()
    const variants: Record<string, string>[] = [
      { SHIPPING_ORIGIN_CEP: '' },
      { SHIPPING_QUOTE_SECRET: '' },
    ]
    for (const extra of variants) {
      const a = await makeApp(extra)
      const res = await shipQuote({ cep: '30130010', items: [item()] }, a)
      expect(res.statusCode).toBe(503)
      expect(res.json().error).toMatchObject({
        code: 'SERVICE_UNAVAILABLE',
        message: 'O cálculo de frete está indisponível no momento.',
      })
      await a.close()
    }
    expect(calls).toHaveLength(0)
  })

  it('produto despublicado, cor de outra bolsa e estoque insuficiente: não cota', async () => {
    const { p } = await bag({ stock: 1 })
    const other = await createProduct(prisma, { slug: 'gisa-teste' })
    await createVariant(prisma, other.id, { sku: 'GISA-NUDE', stock: 5 })
    expect((await shipOk('30130010', [item(2)])).status).toBe('cart_not_ready') // estoque 1
    expect(
      (await shipOk('30130010', [{ productSlug: 'agata-teste', sku: 'GISA-NUDE', quantity: 1 }]))
        .status,
    ).toBe('cart_not_ready')
    await prisma.product.update({ where: { id: p.id }, data: { status: 'inactive' } })
    expect((await shipOk()).status).toBe('cart_not_ready')
    expect(calls).toHaveLength(0)
  })

  it('mais de 1 bolsa no padrão seguro: bloqueia com a pendência explicada (sem chamar o provedor)', async () => {
    await bag()
    const q = await shipOk('30130010', [item(2)])
    expect(q).toMatchObject({ status: 'packaging_unavailable', options: [] })
    expect(q.message).toMatch(/1 bolsa por envio/)
    expect(calls).toHaveLength(0)
  })

  it('valores manipulados pelo cliente são recusados', async () => {
    await bag()
    for (const body of [
      { cep: '30130010', items: [{ ...item(), weightG: 1 }] },
      { cep: '30130010', items: [{ ...item(), heightMm: 1, widthMm: 1, lengthMm: 1 }] },
      { cep: '30130010', items: [item()], insuranceCents: 1 },
      { cep: '30130010', items: [item()], originCep: '99999000' },
      { cep: '30130010', items: [item()], shippingCents: 0 },
      { cep: '30130010', items: [item()], url: 'http://169.254.169.254/' },
      { cep: '1234', items: [item()] },
      { cep: "30130010'; --", items: [item()] },
    ]) {
      const res = await shipQuote(body)
      expect(res.statusCode, JSON.stringify(body)).toBe(400)
      expect(res.body).not.toMatch(/prisma|postgres|stack|melhorenvio/i)
    }
    expect(calls).toHaveLength(0)
  })

  it('falhas do provedor: mensagem clara, sem valor zero nem detalhes internos', async () => {
    await bag()
    const cases: [string, () => Response][] = [
      ['5xx', () => new Response('erro interno do provedor', { status: 502 })],
      ['json inválido', () => new Response('<html>', { status: 200 })],
      ['estrutura inesperada', () => ok({ data: 'x' })],
      ['401', () => new Response('{"message":"Unauthenticated."}', { status: 401 })],
      ['429', () => new Response('{}', { status: 429 })],
    ]
    for (const [label, r] of cases) {
      reply = r
      const a = await makeApp()
      const res = await shipQuote({ cep: '30130010', items: [item()] }, a)
      expect(res.statusCode, label).toBe(503)
      expect(res.json().error.message).toBe(
        'Não foi possível calcular o frete agora. Tente novamente em instantes.',
      )
      expect(res.body).not.toMatch(/Unauthenticated|html|provedor|melhorenvio|Bearer/i)
      await a.close()
    }
    // Nenhum log com o token.
    expect(logs.join('\n')).not.toContain(TOKEN)
  })

  it('timeout do provedor: 503 após uma nova tentativa', async () => {
    await bag()
    let n = 0
    reply = () => {
      n++
      throw Object.assign(new Error('timeout'), { name: 'TimeoutError' })
    }
    const res = await shipQuote({ cep: '30130010', items: [item()] })
    expect(res.statusCode).toBe(503)
    expect(n).toBe(2)
  })

  it('nenhuma modalidade e CEP recusado pelo provedor: "sem opções", nunca preço inventado', async () => {
    await bag()
    reply = () => ok([services[2]])
    expect(await shipOk()).toMatchObject({ status: 'no_options', options: [] })
    reply = () => new Response('{"message":"The given data was invalid."}', { status: 422 })
    expect(await shipOk('01310100')).toMatchObject({ status: 'no_options', options: [] })
  })

  it('cache curto: mesma sacola/CEP não chama de novo; CEP, medidas ou preço diferentes chamam', async () => {
    const { p, v } = await bag()
    await shipOk()
    await shipOk('30.130-010')
    expect(calls).toHaveLength(1)
    await shipOk('01310100')
    expect(calls).toHaveLength(2)
    await prisma.productVariant.update({ where: { id: v.id }, data: { weightG: 900 } })
    await shipOk()
    expect(calls).toHaveLength(3)
    await prisma.product.update({ where: { id: p.id }, data: { priceCents: 30990 } })
    await shipOk()
    expect(calls).toHaveLength(4)
    expect(calls[3]!.body.products).toEqual([expect.objectContaining({ insurance_value: 309.9 })])
  })

  it('limite de cotações por IP', async () => {
    await bag()
    const a = await makeApp({ SHIPPING_QUOTE_RATE_LIMIT_PER_MINUTE: '2' })
    const codes = []
    for (let i = 0; i < 4; i++)
      codes.push((await shipQuote({ cep: '30130010', items: [item()] }, a)).statusCode)
    expect(codes).toEqual([200, 200, 429, 429])
    await a.close()
  })
})

describe('modalidade escolhida na cotação da sacola', () => {
  async function select(serviceIndex = 0, cep = '30130010') {
    const q = await shipOk(cep)
    return q.options[serviceIndex]!
  }
  const cartBody = (token: string, extra: Record<string, unknown> = {}, cep = '30130010') => ({
    items: [item()],
    shipping: { cep, selectionToken: token },
    ...extra,
  })

  it('vale válido: frete e total estimado calculados no servidor (com cupom só sobre produtos)', async () => {
    await bag()
    await prisma.coupon.create({
      data: { code: 'TESTE10', type: 'percent', percentOff: 10, status: 'active' },
    })
    const opt = await select()
    const q = await cartQuote(cartBody(opt.selectionToken, { couponCode: 'TESTE10' }))
    expect(q.shipping).toMatchObject({
      status: 'selected',
      cep: '30130010',
      option: {
        serviceId: '1',
        carrier: 'Correios',
        serviceName: 'PAC',
        priceCents: 2750,
        deliveryDaysMin: 7,
        deliveryDaysMax: 8,
      },
    })
    expect(q).toMatchObject({
      subtotalCents: 28990,
      discountCents: 2899, // 10% dos produtos; frete não recebe desconto
      totalBeforeShippingCents: 26091,
      totalEstimatedCents: 26091 + 2750,
      canPlaceOrder: false,
    })
    // Sem vale: sem frete no total.
    const none = await cartQuote({ items: [item()] })
    expect(none).toMatchObject({ shipping: { status: 'not_selected' }, totalEstimatedCents: null })
  })

  it('preço/serviço adulterado no vale → recusado', async () => {
    await bag()
    const opt = await select()
    const [body, sig] = opt.selectionToken.split('.')
    const p = JSON.parse(Buffer.from(body!, 'base64url').toString())
    const forged = `${Buffer.from(JSON.stringify({ ...p, p: 1, sid: '999' })).toString('base64url')}.${sig}`
    const q = await cartQuote(cartBody(forged))
    expect(q.shipping).toMatchObject({ status: 'invalid', reason: 'tampered' })
    expect(q.totalEstimatedCents).toBeNull()
    expect((await cartQuote(cartBody('nao-e-um-vale-valido'))).shipping).toMatchObject({
      status: 'invalid',
      reason: 'tampered',
    })
  })

  it('CEP, quantidade, medidas e preço alterados invalidam a seleção', async () => {
    const { p, v } = await bag()
    const opt = await select()
    expect((await cartQuote(cartBody(opt.selectionToken, {}, '01310100'))).shipping).toMatchObject({
      status: 'invalid',
      reason: 'cep_changed',
    })
    expect(
      (await cartQuote({ ...cartBody(opt.selectionToken), items: [item(2)] })).shipping,
    ).toMatchObject({ status: 'invalid', reason: 'items_changed' })
    await prisma.productVariant.update({ where: { id: v.id }, data: { heightMm: 400 } })
    expect((await cartQuote(cartBody(opt.selectionToken))).shipping).toMatchObject({
      status: 'invalid',
      reason: 'items_changed',
    })
    await prisma.productVariant.update({ where: { id: v.id }, data: { heightMm: 250 } })
    const opt2 = await select()
    await prisma.product.update({ where: { id: p.id }, data: { priceCents: 31990 } })
    const q = await cartQuote(cartBody(opt2.selectionToken))
    expect(q.shipping).toMatchObject({ status: 'invalid', reason: 'items_changed' })
    expect(q.warnings.join(' ')).toMatch(/Calcule o frete novamente/)
  })

  it('vale vencido e origem alterada invalidam', async () => {
    await bag()
    const opt = await select()
    // Mesmo vale com expiração no passado, reassinado com o segredo do servidor (simula o tempo).
    const [body] = opt.selectionToken.split('.')
    const p = JSON.parse(Buffer.from(body!, 'base64url').toString())
    const expiredBody = Buffer.from(
      JSON.stringify({ ...p, exp: Math.floor(Date.now() / 1000) - 1 }),
    ).toString('base64url')
    const expired = `${expiredBody}.${createHmac('sha256', SECRET).update(expiredBody).digest('base64url')}`
    expect((await cartQuote(cartBody(expired))).shipping).toMatchObject({
      status: 'invalid',
      reason: 'expired',
    })

    const moved = await makeApp({ SHIPPING_ORIGIN_CEP: '20040002' })
    expect((await cartQuote(cartBody(opt.selectionToken), moved)).shipping).toMatchObject({
      status: 'invalid',
      reason: 'origin_changed',
    })
    await moved.close()
  })

  it('item indisponível depois da escolha: seleção invalidada e sem total estimado', async () => {
    const { v } = await bag()
    const opt = await select()
    await prisma.productVariant.update({ where: { id: v.id }, data: { status: 'inactive' } })
    const q = await cartQuote(cartBody(opt.selectionToken))
    expect(q.shipping).toMatchObject({ status: 'invalid', reason: 'items_changed' })
    expect(q.totalEstimatedCents).toBeNull()
  })
})

describe('estado do frete no painel', () => {
  it('só OWNER vê; nunca devolve token nem segredo', async () => {
    await seedAdmins(db)
    const owner = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    const manager = await loginOk(app, 'manager@teste.local', PASSWORDS.manager)
    const viewer = await loginOk(app, 'viewer@teste.local', PASSWORDS.viewer)
    const res = await authed(app, owner, 'GET', '/v1/admin/shipping/status')
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toMatchObject({
      provider: 'sandbox',
      host: 'https://sandbox.melhorenvio.com.br',
      configured: true,
      missing: [],
      originCep: ORIGIN,
      strategy: 'single_unit_only',
      token: { source: 'env', refreshable: false },
    })
    expect(res.body).not.toContain(TOKEN)
    expect(res.body).not.toContain(SECRET)
    for (const who of [manager, viewer])
      expect((await authed(app, who, 'GET', '/v1/admin/shipping/status')).statusCode).toBe(403)
  })
})
