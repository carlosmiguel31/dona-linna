import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { reserveStock } from '../../src/modules/inventory/service.js'
import { createCollection, createProduct, createVariant } from './factories.js'
import { testApp } from './auth-helpers.js'
import { openTestDb, resetData } from './test-db.js'

/**
 * Catálogo público da Rodada 02 (vitrine) contra PostgreSQL real.
 * Dados de TESTE ("Bolsa … Teste") somente no banco *_test.
 */
const db = openTestDb()
const prisma = db.prisma
let app: FastifyInstance
const KEY = (n: number) => `products/00000000-0000-4000-8000-${String(n).padStart(12, '0')}.webp`

beforeAll(async () => {
  await resetData(db)
  app = await testApp(db)

  const verao = await createCollection(prisma, {
    slug: 'verao-teste',
    name: 'Verão Teste',
    position: 1,
  })
  const noite = await createCollection(prisma, {
    slug: 'noite-teste',
    name: 'Coleção Média Teste',
    position: 2,
  })
  const rascunho = await createCollection(prisma, { slug: 'rascunho-col-teste', status: 'draft' })

  const agata = await createProduct(prisma, {
    slug: 'agata-teste',
    name: 'Bolsa Ágata Teste',
    priceCents: 28990,
    publishedAt: new Date('2026-10-01T10:00:00Z'),
  })
  const caramelo = await createVariant(prisma, agata.id, {
    sku: 'AG-CAR',
    color: 'Caramelo',
    stock: 3,
  })
  const preto = await createVariant(prisma, agata.id, { sku: 'AG-PRE', color: 'Preto', stock: 0 })
  const inativa = await createVariant(prisma, agata.id, {
    sku: 'AG-AZU',
    color: 'Azul',
    status: 'inactive',
    stock: 5,
  })
  // Todas as fotos ligadas a cores (caso comum): o card precisa mostrar foto mesmo assim.
  await prisma.productImage.createMany({
    data: [
      {
        productId: agata.id,
        variantId: caramelo.id,
        storageKey: KEY(1),
        alt: 'Ágata caramelo',
        position: 0,
      },
      {
        productId: agata.id,
        variantId: preto.id,
        storageKey: KEY(2),
        alt: 'Ágata preta',
        position: 1,
      },
      {
        productId: agata.id,
        variantId: inativa.id,
        storageKey: KEY(3),
        alt: 'Ágata azul',
        position: 2,
      },
    ],
  })

  const sacola = await createProduct(prisma, {
    slug: 'sacola-teste',
    name: 'Sacola Couro Teste',
    priceCents: 34990,
    publishedAt: new Date('2026-10-05T10:00:00Z'),
  })
  await createVariant(prisma, sacola.id, { sku: 'SC-MAR', color: 'Marrom', stock: 2 })
  await createVariant(prisma, sacola.id, {
    sku: 'SC-PRE',
    color: 'PRETO',
    priceCents: 36990,
    stock: 4,
  })

  const clutch = await createProduct(prisma, {
    slug: 'clutch-teste',
    name: 'Clutch Noite Teste',
    priceCents: 15990,
    publishedAt: new Date('2026-10-03T10:00:00Z'),
  })
  await createVariant(prisma, clutch.id, { sku: 'CL-DOU', color: 'Dourado', stock: 1 })

  const oculta = await createProduct(prisma, {
    slug: 'rascunho-teste',
    name: 'Bolsa Ágata Rascunho Teste',
    status: 'draft',
  })
  await createVariant(prisma, oculta.id, { sku: 'RS-PRE', color: 'Preto', stock: 9 })
  const inativaP = await createProduct(prisma, {
    slug: 'inativa-teste',
    name: 'Bolsa Inativa Teste',
    status: 'inactive',
  })
  await createVariant(prisma, inativaP.id, { sku: 'IN-PRE', color: 'Preto', stock: 9 })

  // Ordem definida no painel: sacola (0), clutch (1), ágata (2).
  await prisma.collectionProduct.createMany({
    data: [
      { collectionId: verao.id, productId: sacola.id, position: 0 },
      { collectionId: verao.id, productId: clutch.id, position: 1 },
      { collectionId: verao.id, productId: agata.id, position: 2 },
      { collectionId: verao.id, productId: oculta.id, position: 3 },
      { collectionId: noite.id, productId: clutch.id, position: 0 },
      { collectionId: rascunho.id, productId: agata.id, position: 0 },
      { collectionId: rascunho.id, productId: sacola.id, position: 1 },
    ],
  })
})

afterAll(async () => {
  await app.close()
  await db.close()
})

const get = (url: string) => app.inject({ method: 'GET', url })
const slugs = async (url: string) => {
  const res = await get(url)
  expect(res.statusCode, res.body).toBe(200)
  return (res.json().data as { slug: string }[]).map((p) => p.slug)
}

describe('busca', () => {
  it.each([
    ['agata', ['agata-teste']],
    ['ÁGATA', ['agata-teste']],
    ['ágata', ['agata-teste']],
    ['caramelo', ['agata-teste']],
    ['preto', ['agata-teste', 'sacola-teste']],
    ['media', ['clutch-teste']], // nome da coleção "Coleção Média Teste"
    ['couro', ['sacola-teste']],
  ])('"%s" sem diferenciar maiúsculas e acentos', async (q, expected) => {
    expect(
      (await slugs(`/v1/store/products?q=${encodeURIComponent(q)}&sort=name_asc`)).sort(),
    ).toEqual([...expected].sort())
  })

  it('curingas são literais e rascunho/inativa nunca aparecem', async () => {
    expect(await slugs('/v1/store/products?q=%25')).toEqual([])
    expect(await slugs('/v1/store/products?q=_')).toEqual([])
    expect(await slugs('/v1/store/products?q=rascunho')).toEqual([])
    expect(await slugs('/v1/store/products?q=inativa')).toEqual([])
  })

  it('cor inativa não entra na busca', async () => {
    expect(await slugs('/v1/store/products?q=azul')).toEqual([])
  })
})

describe('filtros combinados, ordenação e paginação', () => {
  it('cor sem diferenciar maiúsculas; preço e disponibilidade valem para a cor escolhida', async () => {
    expect((await slugs('/v1/store/products?color=preto')).sort()).toEqual([
      'agata-teste',
      'sacola-teste',
    ])
    // Ágata preta está esgotada; a sacola preta tem estoque.
    expect(await slugs('/v1/store/products?color=Preto&availability=in_stock')).toEqual([
      'sacola-teste',
    ])
    // Sacola preta custa 369,90 (preço próprio): fora da faixa até 350.
    expect(await slugs('/v1/store/products?color=preto&maxPriceCents=35000')).toEqual([
      'agata-teste',
    ])
    expect(await slugs('/v1/store/products?color=azul')).toEqual([])
  })

  it('coleção + disponibilidade + faixa de preço', async () => {
    expect(
      await slugs(
        '/v1/store/products?collection=verao-teste&availability=in_stock&minPriceCents=20000&sort=price_asc',
      ),
    ).toEqual(['agata-teste', 'sacola-teste'])
  })

  it('ordenações por preço e novidades', async () => {
    expect(await slugs('/v1/store/products?sort=price_asc')).toEqual([
      'clutch-teste',
      'agata-teste',
      'sacola-teste',
    ])
    expect(await slugs('/v1/store/products?sort=price_desc')).toEqual([
      'sacola-teste',
      'agata-teste',
      'clutch-teste',
    ])
    expect(await slugs('/v1/store/products?sort=newest')).toEqual([
      'sacola-teste',
      'clutch-teste',
      'agata-teste',
    ])
  })

  it('paginação informa o total e páginas além do fim', async () => {
    const p2 = (await get('/v1/store/products?sort=price_asc&pageSize=2&page=2')).json()
    expect(p2.data.map((p: { slug: string }) => p.slug)).toEqual(['sacola-teste'])
    expect(p2.pagination).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 })
    const beyond = (await get('/v1/store/products?pageSize=2&page=9')).json()
    expect(beyond.data).toEqual([])
    expect(beyond.pagination.total).toBe(3)
  })

  it('coleção usa a ordem definida no painel por padrão (e só bolsas visíveis)', async () => {
    expect(await slugs('/v1/store/collections/verao-teste/products')).toEqual([
      'sacola-teste',
      'clutch-teste',
      'agata-teste',
    ])
    expect(await slugs('/v1/store/collections/verao-teste/products?sort=price_asc')).toEqual([
      'clutch-teste',
      'agata-teste',
      'sacola-teste',
    ])
    // "collection" sem coleção cai para destaques (não quebra).
    expect((await get('/v1/store/products?sort=collection')).statusCode).toBe(200)
  })

  it.each([
    ['cor longa demais', `/v1/store/products?color=${'x'.repeat(61)}`],
    ['ordem inválida', '/v1/store/products?sort=preco'],
    ['página grande demais', '/v1/store/products?page=100000'],
    ['página com texto', '/v1/store/products?page=abc'],
    ['tamanho de página acima do limite', '/v1/store/products?pageSize=500'],
    ['busca longa demais', `/v1/store/products?q=${'a'.repeat(81)}`],
    ['faixa invertida', '/v1/store/products?minPriceCents=500&maxPriceCents=100'],
    ['parâmetro desconhecido', '/v1/store/products?status=draft'],
    ['coleção inválida nas facetas', '/v1/store/facets?collection=../admin'],
    ['slug inválido', '/v1/store/products/..%2Fadmin'],
  ])('recusa %s com 400 (sem erro interno)', async (_l, url) => {
    const res = await get(url)
    expect(res.statusCode).toBe(400)
    expect(res.body).not.toMatch(/prisma|sql|stack/i)
  })
})

describe('detalhe, fotos e relacionadas', () => {
  it('card usa foto ligada a cor quando não há foto geral', async () => {
    const res = (await get('/v1/store/products?q=agata')).json()
    expect(res.data[0].primaryImage).toMatchObject({ alt: 'Ágata caramelo' })
  })

  it('fotos trazem a cor (SKU); fotos e cores inativas ficam de fora', async () => {
    const d = (await get('/v1/store/products/agata-teste')).json().data
    expect(d.images.map((i: { variantSku: string }) => i.variantSku)).toEqual(['AG-CAR', 'AG-PRE'])
    expect(d.variants.map((v: { sku: string }) => v.sku)).toEqual(['AG-CAR', 'AG-PRE'])
    expect(d.variants.find((v: { sku: string }) => v.sku === 'AG-PRE').available).toBe(false)
    expect(d.collections.map((c: { slug: string }) => c.slug)).toEqual(['verao-teste'])
  })

  it('preço por variação no detalhe', async () => {
    const d = (await get('/v1/store/products/sacola-teste')).json().data
    expect(
      d.variants.map((v: { sku: string; priceCents: number }) => [v.sku, v.priceCents]),
    ).toEqual([
      ['SC-MAR', 34990],
      ['SC-PRE', 36990],
    ])
    expect(d).toMatchObject({ priceCents: 34990, priceVaries: true })
  })

  it('disponibilidade considera reservas', async () => {
    const clutch = await prisma.productVariant.findUniqueOrThrow({ where: { sku: 'CL-DOU' } })
    await reserveStock(prisma, clutch.id, {
      quantity: 1,
      ttlMinutes: 30,
      referenceType: 'test',
      referenceId: 'r-vitrine',
    })
    const d = (await get('/v1/store/products/clutch-teste')).json().data
    expect(d.available).toBe(false)
    expect(await slugs('/v1/store/products?availability=in_stock&sort=price_asc')).toEqual([
      'agata-teste',
      'sacola-teste',
    ])
  })

  it('relacionadas: só bolsas visíveis de coleções publicadas, sem a própria', async () => {
    // Coleção em rascunho não conta; empate desfeito pela mais recente.
    expect(await slugs('/v1/store/products/agata-teste/related')).toEqual([
      'sacola-teste',
      'clutch-teste',
    ])
    // Bolsa sem coleção compartilhada: lista vazia (nada inventado).
    expect(await slugs('/v1/store/products/nao-existe-teste/related')).toEqual([])
    expect(await slugs('/v1/store/products/rascunho-teste/related')).toEqual([])
  })

  it('rascunho e inativa respondem 404', async () => {
    expect((await get('/v1/store/products/rascunho-teste')).statusCode).toBe(404)
    expect((await get('/v1/store/products/inativa-teste')).statusCode).toBe(404)
    expect((await get('/v1/store/collections/rascunho-col-teste')).statusCode).toBe(404)
    expect((await get('/v1/store/collections/rascunho-col-teste/products')).statusCode).toBe(404)
  })
})

describe('facetas', () => {
  it('cores (agrupadas sem diferenciar maiúsculas) e faixa de preço só das bolsas visíveis', async () => {
    const f = (await get('/v1/store/facets')).json().data
    expect(f.total).toBe(3)
    expect(f.price).toEqual({ minCents: 15990, maxCents: 34990 })
    const byName = Object.fromEntries(
      f.colors.map((c: { name: string; count: number }) => [c.name.toLowerCase(), c.count]),
    )
    expect(byName).toEqual({ preto: 2, caramelo: 1, marrom: 1, dourado: 1 })
    const noite = (await get('/v1/store/facets?collection=noite-teste')).json().data
    expect(noite).toMatchObject({ total: 1, price: { minCents: 15990, maxCents: 15990 } })
    const vazia = (await get('/v1/store/facets?collection=nao-existe')).json().data
    expect(vazia).toEqual({ colors: [], price: null, total: 0 })
  })
})

describe('proteção de dados', () => {
  const FORBIDDEN =
    /"(id|productId|variantId|collectionId|onHand|reserved|inventory|actor|actorId|email|passwordHash|idempotencyKey|mimeType|byteSize|position|status|createdAt|updatedAt|weightG|heightMm|widthMm|lengthMm)"\s*:/

  it.each([
    '/v1/store/products',
    '/v1/store/products/agata-teste',
    '/v1/store/products/agata-teste/related',
    '/v1/store/collections',
    '/v1/store/collections/verao-teste',
    '/v1/store/collections/verao-teste/products',
    '/v1/store/facets',
  ])('%s não expõe dados internos ou administrativos', async (url) => {
    const res = await get(url)
    expect(res.statusCode).toBe(200)
    expect(res.body).not.toMatch(FORBIDDEN)
    expect(res.body).not.toMatch(/rascunho|inativa|AG-AZU|Azul/i)
  })

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    'rotas públicas são somente leitura (%s)',
    async (method) => {
      for (const url of [
        '/v1/store/products',
        '/v1/store/products/agata-teste',
        '/v1/store/collections/verao-teste',
        '/v1/store/facets',
      ]) {
        const res = await app.inject({ method, url, payload: { priceCents: 1 } })
        expect([404, 405]).toContain(res.statusCode)
      }
      expect((await get('/v1/store/products/agata-teste')).json().data.priceCents).toBe(28990)
    },
  )
})
