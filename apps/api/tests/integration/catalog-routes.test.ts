import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../../src/app.js'
import { loadEnv } from '../../src/config/env.js'
import { recordMovement } from '../../src/modules/inventory/service.js'
import { createCollection, createProduct, createVariant } from './factories.js'
import { openTestDb, resetData, testDatabaseUrl } from './test-db.js'

const db = openTestDb()
const prisma = db.prisma
let app: FastifyInstance

const env = (extra: Record<string, string> = {}) =>
  loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: testDatabaseUrl(),
    RATE_LIMIT_MAX: '10000',
    ADMIN_SESSION_SECRET: 'segredo-de-integracao-com-mais-de-32-caracteres',
    ...extra,
  })

beforeAll(async () => {
  await resetData(db)

  // Visíveis
  const gisa = await createProduct(prisma, {
    slug: 'bolsa-gisa-teste',
    name: 'Bolsa Gisa Teste',
    priceCents: 25000,
    compareAtPriceCents: 30000,
    isFeatured: true,
    description: 'Couro com 100% de acabamento manual',
  })
  await createVariant(prisma, gisa.id, {
    sku: 'GISA-PRETO',
    color: 'Preto',
    colorHex: '#000000',
    stock: 2,
  })
  await createVariant(prisma, gisa.id, { sku: 'GISA-NUDE', color: 'Nude', priceCents: 22000 }) // sem estoque
  await prisma.productImage.create({
    data: {
      productId: gisa.id,
      storageKey: 'products/00000000-0000-4000-8000-000000000001.webp',
      alt: 'Bolsa Gisa preta, vista frontal',
      isPrimary: true,
      width: 900,
      height: 1600,
    },
  })

  const esther = await createProduct(prisma, {
    slug: 'bag-esther-teste',
    name: 'Bag Esther Teste',
    priceCents: 18000,
  })
  await createVariant(prisma, esther.id, { sku: 'ESTHER-CARAMELO', color: 'Caramelo' }) // esgotada

  const nina = await createProduct(prisma, {
    slug: 'clutch-nina-teste',
    name: 'Clutch Nina Teste',
    priceCents: 12000,
  })
  await createVariant(prisma, nina.id, { sku: 'NINA-DOURADO', color: 'Dourado', stock: 1 })

  // Invisíveis
  const rascunho = await createProduct(prisma, { slug: 'rascunho-teste', status: 'draft' })
  await createVariant(prisma, rascunho.id, { stock: 5 })
  const inativo = await createProduct(prisma, { slug: 'inativo-teste', status: 'inactive' })
  await createVariant(prisma, inativo.id, { stock: 5 })
  const semVariacao = await createProduct(prisma, { slug: 'sem-variacao-ativa-teste' })
  await createVariant(prisma, semVariacao.id, { status: 'inactive', stock: 5 })

  // Coleções
  const verao = await createCollection(prisma, {
    slug: 'verao-teste',
    name: 'Verão Teste',
    position: 1,
  })
  const rascunhoCol = await createCollection(prisma, {
    slug: 'colecao-rascunho',
    status: 'draft',
    position: 2,
  })
  await prisma.collectionProduct.createMany({
    data: [
      { collectionId: verao.id, productId: gisa.id, position: 0 },
      { collectionId: verao.id, productId: rascunho.id, position: 1 }, // não conta
      { collectionId: rascunhoCol.id, productId: nina.id },
    ],
  })

  app = await buildApp({ env: env(), db })
})

afterAll(async () => {
  await app.close() // fecha também a conexão do banco
})

const get = (url: string) => app.inject({ method: 'GET', url })

describe('GET /v1/store/products', () => {
  it('lista apenas bolsas publicadas com variação ativa', async () => {
    const res = await get('/v1/store/products')
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.data.map((p: { slug: string }) => p.slug).sort()).toEqual([
      'bag-esther-teste',
      'bolsa-gisa-teste',
      'clutch-nina-teste',
    ])
    expect(body.pagination).toEqual({ page: 1, pageSize: 12, total: 3, totalPages: 1 })
    expect(res.headers['cache-control']).toContain('public')
  })

  it('usa o menor preço efetivo e sinaliza disponibilidade', async () => {
    const body = (await get('/v1/store/products?sort=price_asc')).json()
    expect(body.data.map((p: { slug: string }) => p.slug)).toEqual([
      'clutch-nina-teste',
      'bag-esther-teste',
      'bolsa-gisa-teste',
    ])
    const gisa = body.data.find((p: { slug: string }) => p.slug === 'bolsa-gisa-teste')
    expect(gisa).toMatchObject({
      priceCents: 22000, // variação Nude com preço próprio
      priceVaries: true,
      compareAtPriceCents: 30000,
      available: true,
      isFeatured: true,
      colors: [
        { name: 'Preto', hex: '#000000' },
        { name: 'Nude', hex: null },
      ],
    })
    // Armazenamento local sem ASSETS_PUBLIC_BASE_URL: a própria API serve /media.
    expect(gisa.primaryImage).toMatchObject({
      url: 'http://127.0.0.1:3333/media/products/00000000-0000-4000-8000-000000000001.webp',
      alt: 'Bolsa Gisa preta, vista frontal',
    })
    const esther = body.data.find((p: { slug: string }) => p.slug === 'bag-esther-teste')
    expect(esther.available).toBe(false)
  })

  it('não expõe quantidades de estoque', async () => {
    const raw = (await get('/v1/store/products')).body
    expect(raw).not.toMatch(/onHand|reserved|on_hand|quantity/)
  })

  it('destaques primeiro por padrão', async () => {
    const body = (await get('/v1/store/products')).json()
    expect(body.data[0].slug).toBe('bolsa-gisa-teste')
  })

  it('filtra por faixa de preço (centavos)', async () => {
    const body = (await get('/v1/store/products?minPriceCents=15000&maxPriceCents=20000')).json()
    expect(body.data.map((p: { slug: string }) => p.slug)).toEqual(['bag-esther-teste'])
  })

  it('filtra por disponibilidade', async () => {
    const body = (await get('/v1/store/products?availability=in_stock&sort=name_asc')).json()
    expect(body.data.map((p: { slug: string }) => p.slug)).toEqual([
      'bolsa-gisa-teste',
      'clutch-nina-teste',
    ])
  })

  it('busca por texto, tratando curingas como literais', async () => {
    expect((await get('/v1/store/products?q=esther')).json().data).toHaveLength(1)
    expect((await get('/v1/store/products?q=100%25')).json().data).toHaveLength(1) // "100%" literal
    expect((await get('/v1/store/products?q=%25')).json().data).toHaveLength(1)
    expect((await get('/v1/store/products?q=inexistente')).json()).toMatchObject({
      data: [],
      pagination: { total: 0, totalPages: 0 },
    })
  })

  it('filtra por coleção publicada e ignora coleção em rascunho', async () => {
    expect((await get('/v1/store/products?collection=verao-teste')).json().data).toHaveLength(1)
    expect((await get('/v1/store/products?collection=colecao-rascunho')).json().data).toHaveLength(
      0,
    )
  })

  it('pagina e informa o total mesmo além da última página', async () => {
    const p1 = (await get('/v1/store/products?pageSize=2&sort=name_asc')).json()
    expect(p1.data).toHaveLength(2)
    expect(p1.pagination).toEqual({ page: 1, pageSize: 2, total: 3, totalPages: 2 })
    const p2 = (await get('/v1/store/products?pageSize=2&page=2&sort=name_asc')).json()
    expect(p2.data.map((p: { slug: string }) => p.slug)).toEqual(['clutch-nina-teste'])
    const p9 = (await get('/v1/store/products?pageSize=2&page=9')).json()
    expect(p9).toMatchObject({ data: [], pagination: { page: 9, total: 3, totalPages: 2 } })
  })

  it.each([
    'page=0',
    'page=-1',
    'page=abc',
    'pageSize=100',
    'sort=random',
    'minPriceCents=-1',
    'minPriceCents=5000&maxPriceCents=100',
    'collection=Inválida',
    'foo=bar',
    'page=1&page=2',
  ])('rejeita parâmetro inválido: %s', async (qs) => {
    const res = await get(`/v1/store/products?${qs}`)
    expect(res.statusCode).toBe(400)
    expect(res.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })
  })
})

describe('GET /v1/store/products/:slug', () => {
  it('retorna detalhes da bolsa publicada', async () => {
    const res = await get('/v1/store/products/bolsa-gisa-teste')
    expect(res.statusCode).toBe(200)
    const { data } = res.json()
    expect(data).toMatchObject({
      slug: 'bolsa-gisa-teste',
      description: 'Couro com 100% de acabamento manual',
      collections: [{ slug: 'verao-teste', name: 'Verão Teste' }],
    })
    expect(data.variants).toEqual([
      {
        sku: 'GISA-PRETO',
        color: 'Preto',
        colorHex: '#000000',
        model: null,
        priceCents: 25000,
        available: true,
      },
      {
        sku: 'GISA-NUDE',
        color: 'Nude',
        colorHex: null,
        model: null,
        priceCents: 22000,
        available: false,
      },
    ])
    expect(data.images).toHaveLength(1)
  })

  it.each(['rascunho-teste', 'inativo-teste', 'sem-variacao-ativa-teste', 'nao-existe'])(
    'responde 404 para bolsa não publicada ou inexistente: %s',
    async (slug) => {
      const res = await get(`/v1/store/products/${slug}`)
      expect(res.statusCode).toBe(404)
      expect(res.json()).toMatchObject({ error: { code: 'NOT_FOUND' } })
      expect(res.headers['cache-control']).toBe('no-store')
    },
  )

  it('responde 400 para slug malformado', async () => {
    expect((await get('/v1/store/products/Slug%20Errado')).statusCode).toBe(400)
  })

  it('reflete esgotamento após movimentação real de estoque', async () => {
    const v = await prisma.productVariant.findUniqueOrThrow({ where: { sku: 'NINA-DOURADO' } })
    await recordMovement(prisma, v.id, {
      type: 'loss',
      quantityDelta: -1,
      reason: 'Teste',
      source: 'system',
    })
    const { data } = (await get('/v1/store/products/clutch-nina-teste')).json()
    expect(data.available).toBe(false)
    await recordMovement(prisma, v.id, {
      type: 'inbound',
      quantityDelta: 1,
      reason: 'Teste',
      source: 'system',
    })
  })
})

describe('coleções', () => {
  it('lista só coleções publicadas, contando bolsas visíveis', async () => {
    const res = await get('/v1/store/collections')
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toEqual([
      {
        slug: 'verao-teste',
        name: 'Verão Teste',
        description: null,
        seoTitle: null,
        seoDescription: null,
        productCount: 1,
        cover: null,
      },
    ])
  })

  it('detalhe e produtos de coleção publicada', async () => {
    expect((await get('/v1/store/collections/verao-teste')).json().data.productCount).toBe(1)
    const res = await get('/v1/store/collections/verao-teste/products')
    expect(res.json().data.map((p: { slug: string }) => p.slug)).toEqual(['bolsa-gisa-teste'])
  })

  it('coleção em rascunho ou inexistente responde 404', async () => {
    for (const url of [
      '/v1/store/collections/colecao-rascunho',
      '/v1/store/collections/colecao-rascunho/products',
      '/v1/store/collections/nao-existe/products',
    ]) {
      expect((await get(url)).statusCode, url).toBe(404)
    }
  })

  it('valida paginação também nos produtos da coleção', async () => {
    expect((await get('/v1/store/collections/verao-teste/products?page=0')).statusCode).toBe(400)
  })
})

describe('somente leitura', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    'não aceita %s no catálogo público',
    async (method) => {
      const res = await app.inject({
        method,
        url: '/v1/store/products',
        payload: { priceCents: 1 },
      })
      expect(res.statusCode).toBe(404)
    },
  )
})

describe('URLs de imagem', () => {
  it('monta a URL pública quando ASSETS_PUBLIC_BASE_URL está definida', async () => {
    const other = await buildApp({
      env: env({ ASSETS_PUBLIC_BASE_URL: 'https://cdn.exemplo/' }),
      db: { ...db, close: async () => {} },
    })
    const { data } = (
      await other.inject({ method: 'GET', url: '/v1/store/products/bolsa-gisa-teste' })
    ).json()
    expect(data.primaryImage.url).toBe(
      'https://cdn.exemplo/products/00000000-0000-4000-8000-000000000001.webp',
    )
    await other.close()
  })
})
