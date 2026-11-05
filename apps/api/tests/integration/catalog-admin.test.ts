import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { reserveStock } from '../../src/modules/inventory/service.js'
import { LocalDiskStorage } from '../../src/modules/media/storage.js'
import {
  PASSWORDS,
  authed,
  loginOk,
  multipart,
  seedAdmins,
  testApp,
  type Auth,
} from './auth-helpers.js'
import { openTestDb, resetData } from './test-db.js'

/**
 * Gestão administrativa (Rodada 01.C) contra PostgreSQL real (*_test).
 * Todos os dados são de TESTE ("Bolsa Teste …") e existem só neste banco.
 */
const db = openTestDb()
const prisma = db.prisma
const REVALIDATE_URL = 'http://127.0.0.1:59999/api/revalidate'
const REVALIDATE_SECRET = 'segredo-de-revalidacao-de-teste-com-32+'

let app: FastifyInstance
let storageDir: string
let notified: { url: string; body: string; secret: string | null }[] = []
let owner: Auth
let manager: Auth
let viewer: Auth
let seq = 0

const fakeFetch: typeof fetch = async (input, init) => {
  notified.push({
    url: String(input),
    body: String(init?.body ?? ''),
    secret: new Headers(init?.headers).get('x-revalidate-secret'),
  })
  return new Response('{"ok":true}', { status: 200 })
}

beforeAll(async () => {
  storageDir = await mkdtemp(join(tmpdir(), 'dl-storage-'))
  app = await testApp(
    db,
    { STOREFRONT_REVALIDATE_URL: REVALIDATE_URL, REVALIDATE_SECRET },
    undefined,
    { storage: new LocalDiskStorage(storageDir), fetchImpl: fakeFetch },
  )
})

beforeEach(async () => {
  await resetData(db)
  await seedAdmins(db)
  owner = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
  manager = await loginOk(app, 'manager@teste.local', PASSWORDS.manager)
  viewer = await loginOk(app, 'viewer@teste.local', PASSWORDS.viewer)
  notified = []
})

afterAll(async () => {
  await app.close()
  await db.close()
  await rm(storageDir, { recursive: true, force: true })
})

function bagPayload(extra: Record<string, unknown> = {}) {
  const n = ++seq
  return {
    name: `Bolsa Teste ${n}`,
    slug: `bolsa-teste-${n}`,
    description: 'Descrição de teste da bolsa.',
    priceCents: 25990,
    firstVariant: {
      sku: `TST-${n}-PRE`,
      color: 'Preto',
      weightG: 650,
      heightMm: 250,
      widthMm: 320,
      lengthMm: 120,
    },
    initialStock: 5,
    ...extra,
  }
}

async function createBag(extra: Record<string, unknown> = {}, as: Auth = owner) {
  const res = await authed(app, as, 'POST', '/v1/admin/products', { payload: bagPayload(extra) })
  expect(res.statusCode, res.body).toBe(201)
  return res.json().data as {
    id: string
    slug: string
    status: string
    variants: {
      id: string
      sku: string
      stock: { onHand: number; reserved: number; available: number }
    }[]
    images: { id: string; storageKey: string; isPrimary: boolean }[]
  }
}

const jpeg = (w = 800, h = 600) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 120, g: 80, b: 50 } } })
    .jpeg()
    .toBuffer()

function uploadImage(
  as: Auth,
  productId: string,
  data: Buffer,
  opts: { filename?: string; alt?: string; csrf?: string | null } = {},
) {
  const fields: Record<string, string> = {}
  if (opts.alt !== '') fields.alt = opts.alt ?? 'Foto de teste'
  return authed(app, as, 'POST', `/v1/admin/products/${productId}/images`, {
    multipart: multipart(fields, {
      filename: opts.filename ?? 'foto.jpg',
      contentType: 'image/jpeg',
      data,
    }),
    ...(opts.csrf !== undefined ? { csrf: opts.csrf } : {}),
  })
}

const movement = (
  as: Auth,
  payload: object,
  key = `chave-${Math.random().toString(36).slice(2)}-teste`,
) =>
  authed(app, as, 'POST', '/v1/admin/inventory/movements', {
    payload,
    headers: { 'idempotency-key': key },
  })

// ---------------------------------------------------------------------------
describe('cadastro de bolsas', () => {
  it('cria bolsa em rascunho com variação, estoque inicial e histórico', async () => {
    const bag = await createBag()
    expect(bag.status).toBe('draft')
    expect(bag.variants[0]!.stock).toEqual({ onHand: 5, reserved: 0, available: 5 })
    const moves = await prisma.inventoryMovement.findMany({
      where: { variantId: bag.variants[0]!.id },
    })
    expect(moves).toHaveLength(1)
    expect(moves[0]).toMatchObject({ type: 'inbound', quantityDelta: 5, source: 'admin' })
    expect(moves[0]!.actorId).not.toBeNull()
  })

  it.each([
    ['nome vazio', { name: '' }],
    ['preço negativo', { priceCents: -100 }],
    ['preço zero', { priceCents: 0 }],
    ['preço fracionado', { priceCents: 10.5 }],
    ['preço "de" menor que o de venda', { priceCents: 20000, compareAtPriceCents: 15000 }],
    ['slug inválido', { slug: 'Bolsa Com Espaço' }],
    ['campo desconhecido', { status: 'active' }],
  ])('rejeita %s (400)', async (_label, extra) => {
    const res = await authed(app, owner, 'POST', '/v1/admin/products', {
      payload: bagPayload(extra),
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('VALIDATION_ERROR')
  })

  it.each([
    ['peso zero', { weightG: 0 }],
    ['altura negativa', { heightMm: -1 }],
    ['largura fracionada', { widthMm: 10.5 }],
  ])('rejeita variação com %s', async (_label, v) => {
    const base = bagPayload()
    const res = await authed(app, owner, 'POST', '/v1/admin/products', {
      payload: { ...base, firstVariant: { ...base.firstVariant, ...v } },
    })
    expect(res.statusCode).toBe(400)
  })

  it('slug e SKU duplicados retornam 409 sem detalhes internos', async () => {
    const a = await createBag()
    const dupSlug = await authed(app, owner, 'POST', '/v1/admin/products', {
      payload: bagPayload({ slug: a.slug }),
    })
    expect(dupSlug.statusCode).toBe(409)
    expect(dupSlug.body).not.toMatch(/prisma|constraint|P2002|products_slug/i)

    const p = bagPayload()
    const dupSku = await authed(app, owner, 'POST', '/v1/admin/products', {
      payload: { ...p, firstVariant: { ...p.firstVariant, sku: a.variants[0]!.sku } },
    })
    expect(dupSku.statusCode).toBe(409)
    // Transação desfeita: a bolsa com SKU repetido não ficou pela metade.
    expect(await prisma.product.count({ where: { slug: p.slug } })).toBe(0)
  })

  it('variação: SKU duplicado e cor/modelo repetidos na mesma bolsa são recusados', async () => {
    const bag = await createBag()
    const v = { color: 'Caramelo', weightG: 600, heightMm: 200, widthMm: 300, lengthMm: 100 }
    const ok = await authed(app, owner, 'POST', `/v1/admin/products/${bag.id}/variants`, {
      payload: { ...v, sku: 'TST-NOVA-CAR', initialStock: 2 },
    })
    expect(ok.statusCode, ok.body).toBe(201)
    const dupSku = await authed(app, owner, 'POST', `/v1/admin/products/${bag.id}/variants`, {
      payload: { ...v, color: 'Azul', sku: 'TST-NOVA-CAR' },
    })
    expect(dupSku.statusCode).toBe(409)
    const dupColor = await authed(app, owner, 'POST', `/v1/admin/products/${bag.id}/variants`, {
      payload: { ...v, color: 'caramelo', sku: 'TST-NOVA-CAR2' },
    })
    expect(dupColor.statusCode).toBe(409)
  })

  it('edição valida preço "de" contra o valor combinado e registra auditoria', async () => {
    const bag = await createBag()
    const bad = await authed(app, owner, 'PATCH', `/v1/admin/products/${bag.id}`, {
      payload: { compareAtPriceCents: 1000 },
    })
    expect(bad.statusCode).toBe(400)
    const ok = await authed(app, manager, 'PATCH', `/v1/admin/products/${bag.id}`, {
      payload: { priceCents: 19990, shortDescription: 'Resumo curto' },
    })
    expect(ok.statusCode, ok.body).toBe(200)
    expect(ok.json().data).toMatchObject({ priceCents: 19990, shortDescription: 'Resumo curto' })
    const log = await prisma.adminAuditLog.findFirst({
      where: { event: 'product_updated' },
      include: { admin: true },
    })
    expect(log?.admin?.email).toBe('manager@teste.local')
    expect(log?.metadata).toMatchObject({ priceFrom: 25990, priceTo: 19990 })
  })

  it('busca por nome, SKU e filtra por status com paginação', async () => {
    const a = await createBag({ name: 'Bolsa Teste Alfa' })
    await createBag({ name: 'Bolsa Teste Beta' })
    const byName = await authed(app, viewer, 'GET', '/v1/admin/products?q=alfa')
    expect(byName.json().data.map((p: { id: string }) => p.id)).toEqual([a.id])
    const bySku = await authed(
      app,
      viewer,
      'GET',
      `/v1/admin/products?q=${a.variants[0]!.sku.toLowerCase()}`,
    )
    expect(bySku.json().data).toHaveLength(1)
    const page = await authed(
      app,
      viewer,
      'GET',
      '/v1/admin/products?pageSize=1&page=2&status=draft',
    )
    expect(page.json().pagination).toMatchObject({ page: 2, pageSize: 1, total: 2, totalPages: 2 })
    expect(page.json().data).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
describe('publicação e loja pública', () => {
  it('rascunho fica invisível; publicada aparece; despublicada some; notifica revalidação', async () => {
    const bag = await createBag()
    expect((await app.inject(`/v1/store/products/${bag.slug}`)).statusCode).toBe(404)

    const pub = await authed(app, owner, 'POST', `/v1/admin/products/${bag.id}/publish`)
    expect(pub.statusCode).toBe(200)
    expect(pub.json().data.publishedAt).not.toBeNull()
    const pubRes = await app.inject(`/v1/store/products/${bag.slug}`)
    expect(pubRes.statusCode).toBe(200)
    expect(pubRes.json().data).toMatchObject({
      name: expect.stringContaining('Bolsa Teste'),
      priceCents: 25990,
      available: true,
    })
    expect(notified.at(-1)).toMatchObject({ url: REVALIDATE_URL, secret: REVALIDATE_SECRET })
    expect(JSON.parse(notified.at(-1)!.body)).toEqual({ tags: ['catalog'] })

    await authed(app, owner, 'POST', `/v1/admin/products/${bag.id}/unpublish`)
    expect((await app.inject(`/v1/store/products/${bag.slug}`)).statusCode).toBe(404)

    await authed(app, owner, 'POST', `/v1/admin/products/${bag.id}/deactivate`)
    const row = await prisma.product.findUnique({ where: { id: bag.id } })
    expect(row?.status).toBe('inactive') // desativar não apaga: histórico preservado
  })

  it('não publica bolsa sem variação ativa e não desativa a última variação de bolsa publicada', async () => {
    const bag = await createBag()
    await authed(app, owner, 'POST', `/v1/admin/products/${bag.id}/publish`)
    const last = await authed(app, owner, 'PATCH', `/v1/admin/variants/${bag.variants[0]!.id}`, {
      payload: { status: 'inactive' },
    })
    expect(last.statusCode).toBe(409)

    const other = await createBag()
    await authed(app, owner, 'PATCH', `/v1/admin/variants/${other.variants[0]!.id}`, {
      payload: { status: 'inactive' },
    })
    const pub = await authed(app, owner, 'POST', `/v1/admin/products/${other.id}/publish`)
    expect(pub.statusCode).toBe(409)
  })

  it('bolsa sem estoque disponível aparece como indisponível', async () => {
    const bag = await createBag({ initialStock: 0 })
    await authed(app, owner, 'POST', `/v1/admin/products/${bag.id}/publish`)
    const res = await app.inject(`/v1/store/products/${bag.slug}`)
    expect(res.json().data.available).toBe(false)
  })
})

// ---------------------------------------------------------------------------
describe('coleções', () => {
  it('cria, associa bolsas, publica e só então aparece na loja', async () => {
    const res = await authed(app, manager, 'POST', '/v1/admin/collections', {
      payload: { name: 'Coleção Teste', slug: 'colecao-teste', description: 'Coleção de teste' },
    })
    expect(res.statusCode, res.body).toBe(201)
    const col = res.json().data
    expect(col.status).toBe('draft')

    const bag = await createBag({ collectionIds: [col.id] })
    const bag2 = await createBag()
    await authed(app, owner, 'POST', `/v1/admin/products/${bag.id}/publish`)
    await authed(app, owner, 'POST', `/v1/admin/products/${bag2.id}/publish`)
    const set = await authed(app, manager, 'PUT', `/v1/admin/collections/${col.id}/products`, {
      payload: { productIds: [bag2.id, bag.id] },
    })
    expect(set.json().data.products.map((p: { id: string }) => p.id)).toEqual([bag2.id, bag.id])

    expect((await app.inject('/v1/store/collections/colecao-teste')).statusCode).toBe(404)
    await authed(app, manager, 'POST', `/v1/admin/collections/${col.id}/publish`)
    expect((await app.inject('/v1/store/collections/colecao-teste')).statusCode).toBe(200)
    const prods = await app.inject('/v1/store/collections/colecao-teste/products')
    expect(prods.json().data).toHaveLength(2)

    // Bolsa em várias coleções.
    const col2 = (
      await authed(app, owner, 'POST', '/v1/admin/collections', {
        payload: { name: 'Outra Teste', slug: 'outra-teste' },
      })
    ).json().data
    const upd = await authed(app, owner, 'PATCH', `/v1/admin/products/${bag.id}`, {
      payload: { collectionIds: [col.id, col2.id] },
    })
    expect(upd.json().data.collections).toHaveLength(2)

    await authed(app, owner, 'POST', `/v1/admin/collections/${col.id}/archive`)
    expect((await app.inject('/v1/store/collections/colecao-teste')).statusCode).toBe(404)
    expect(
      await prisma.adminAuditLog.count({ where: { event: 'collection_status_changed' } }),
    ).toBe(2)
  })

  it('slug duplicado 409; coleção inexistente na bolsa 400; reordenação exige lista válida', async () => {
    await authed(app, owner, 'POST', '/v1/admin/collections', {
      payload: { name: 'A Teste', slug: 'a-teste' },
    })
    const dup = await authed(app, owner, 'POST', '/v1/admin/collections', {
      payload: { name: 'B Teste', slug: 'a-teste' },
    })
    expect(dup.statusCode).toBe(409)
    const bad = await authed(app, owner, 'POST', '/v1/admin/products', {
      payload: bagPayload({ collectionIds: ['00000000-0000-4000-8000-000000000999'] }),
    })
    expect(bad.statusCode).toBe(400)
    const order = await authed(app, owner, 'PUT', '/v1/admin/collections/order', {
      payload: { collectionIds: ['00000000-0000-4000-8000-000000000999'] },
    })
    expect(order.statusCode).toBe(400)
  })
})

// ---------------------------------------------------------------------------
describe('fotos', () => {
  it('upload válido: re-codifica para WebP, guarda com chave segura e serve pela API', async () => {
    const bag = await createBag()
    const res = await uploadImage(owner, bag.id, await jpeg(2400, 1800), {
      filename: '../../etc/passwd.jpg',
    })
    expect(res.statusCode, res.body).toBe(201)
    const img = res.json().data
    expect(img.storageKey).toMatch(/^products\/[0-9a-f-]{36}\.webp$/)
    expect(img.isPrimary).toBe(true)
    expect(Math.max(img.width, img.height)).toBe(1600) // otimizada
    const files = await readdir(join(storageDir, 'products'))
    expect(files).toContain(img.storageKey.split('/')[1])

    const served = await app.inject(`/media/${img.storageKey}`)
    expect(served.statusCode).toBe(200)
    expect(served.headers['content-type']).toBe('image/webp')
    expect(served.headers['x-content-type-options']).toBe('nosniff')
    expect((await app.inject('/media/products/..%2F..%2Fsegredo.webp')).statusCode).toBe(404)
  })

  it.each([
    [
      'assinatura falsa (texto com extensão .jpg)',
      async () => Buffer.from('<?php echo 1; ?>'.repeat(50)),
      'x.jpg',
    ],
    ['extensão não condiz com o conteúdo', async () => jpeg(), 'x.png'],
    ['extensão não permitida', async () => jpeg(), 'x.gif'],
    ['dimensões pequenas demais', async () => jpeg(100, 100), 'x.jpg'],
  ])('rejeita %s (400) sem gravar nada', async (_l, make, filename) => {
    const bag = await createBag()
    const res = await uploadImage(owner, bag.id, await make(), { filename })
    expect(res.statusCode).toBe(400)
    expect(await prisma.productImage.count()).toBe(0)
  })

  it('rejeita arquivo acima de 10 MB (413) e foto sem texto alternativo (400)', async () => {
    const bag = await createBag()
    const big = Buffer.concat([await jpeg(), Buffer.alloc(10 * 1024 * 1024 + 10)])
    expect((await uploadImage(owner, bag.id, big)).statusCode).toBe(413)
    expect((await uploadImage(owner, bag.id, await jpeg(), { alt: '' })).statusCode).toBe(400)
  })

  it('VIEWER não envia (403); sem CSRF não envia (403)', async () => {
    const bag = await createBag()
    expect((await uploadImage(viewer, bag.id, await jpeg())).statusCode).toBe(403)
    expect((await uploadImage(owner, bag.id, await jpeg(), { csrf: null })).statusCode).toBe(403)
    expect(await prisma.productImage.count()).toBe(0)
  })

  it('primária, reordenação e remoção promovem a próxima foto', async () => {
    const bag = await createBag()
    const a = (await uploadImage(owner, bag.id, await jpeg())).json().data
    const b = (await uploadImage(owner, bag.id, await jpeg())).json().data
    expect(b.isPrimary).toBe(false)
    await authed(app, owner, 'POST', `/v1/admin/products/${bag.id}/images/${b.id}/primary`)
    const order = await authed(app, owner, 'PUT', `/v1/admin/products/${bag.id}/images/order`, {
      payload: { imageIds: [b.id, a.id] },
    })
    expect(order.statusCode).toBe(200)
    const bad = await authed(app, owner, 'PUT', `/v1/admin/products/${bag.id}/images/order`, {
      payload: { imageIds: [a.id] },
    })
    expect(bad.statusCode).toBe(400)
    const del = await authed(app, owner, 'DELETE', `/v1/admin/products/${bag.id}/images/${b.id}`)
    expect(del.json().data.images).toEqual([expect.objectContaining({ id: a.id, isPrimary: true })])
  })

  it('não apaga o objeto do armazenamento enquanto outro registro ainda o usa', async () => {
    const bag = await createBag()
    const other = await createBag()
    const img = (await uploadImage(owner, bag.id, await jpeg())).json().data
    // Simula um segundo uso do mesmo objeto (ex.: foto reaproveitada em outra bolsa).
    await prisma.productImage.create({
      data: { productId: other.id, storageKey: img.storageKey, alt: 'Reuso', isPrimary: true },
    })
    await authed(app, owner, 'DELETE', `/v1/admin/products/${bag.id}/images/${img.id}`)
    expect((await app.inject(`/media/${img.storageKey}`)).statusCode).toBe(200)
    const log = await prisma.adminAuditLog.findFirst({ where: { event: 'image_deleted' } })
    expect(log?.metadata).toMatchObject({ object: 'kept' })

    const second = await prisma.productImage.findFirstOrThrow({ where: { productId: other.id } })
    await authed(app, owner, 'DELETE', `/v1/admin/products/${other.id}/images/${second.id}`)
    expect((await app.inject(`/media/${img.storageKey}`)).statusCode).toBe(404)
  })

  it('foto de variação precisa ser da mesma bolsa', async () => {
    const bag = await createBag()
    const other = await createBag()
    const m = multipart(
      { alt: 'Foto', variantId: other.variants[0]!.id },
      { filename: 'f.jpg', contentType: 'image/jpeg', data: await jpeg() },
    )
    const res = await authed(app, owner, 'POST', `/v1/admin/products/${bag.id}/images`, {
      multipart: m,
    })
    expect(res.statusCode).toBe(400)
  })
})

// ---------------------------------------------------------------------------
describe('estoque administrativo', () => {
  it('entrada, ajuste e perda com histórico, administrador e motivo', async () => {
    const bag = await createBag({ initialStock: 0 })
    const variantId = bag.variants[0]!.id
    expect(
      (
        await movement(manager, {
          variantId,
          type: 'inbound',
          quantityDelta: 10,
          reason: 'Recebimento de fornecedor',
        })
      ).statusCode,
    ).toBe(201)
    const loss = await movement(manager, {
      variantId,
      type: 'loss',
      quantityDelta: -2,
      reason: 'Avaria na costura',
    })
    expect(loss.json().data.stock).toEqual({ onHand: 8, reserved: 0, available: 8 })

    const hist = await authed(
      app,
      viewer,
      'GET',
      `/v1/admin/inventory/movements?variantId=${variantId}`,
    )
    expect(hist.json().data[0]).toMatchObject({
      type: 'loss',
      quantityDelta: -2,
      reason: 'Avaria na costura',
      actor: { name: 'Manager Teste' },
    })
    const rows = await authed(app, viewer, 'GET', `/v1/admin/inventory?productId=${bag.id}`)
    expect(rows.json().data[0].stock).toEqual({ onHand: 8, reserved: 0, available: 8 })
    expect(
      await prisma.adminAuditLog.count({ where: { event: 'inventory_movement_recorded' } }),
    ).toBe(2)
  })

  it('nunca deixa o estoque negativo nem o físico abaixo do reservado', async () => {
    const bag = await createBag({ initialStock: 3 })
    const variantId = bag.variants[0]!.id
    expect(
      (
        await movement(owner, {
          variantId,
          type: 'loss',
          quantityDelta: -4,
          reason: 'Teste negativo',
        })
      ).statusCode,
    ).toBe(409)
    await authed(app, owner, 'POST', `/v1/admin/products/${bag.id}/publish`)
    await reserveStock(prisma, variantId, {
      quantity: 2,
      ttlMinutes: 30,
      referenceType: 'test',
      referenceId: 'r1',
    })
    const adj = await movement(owner, {
      variantId,
      type: 'adjustment',
      quantityDelta: -2,
      reason: 'Contagem física',
    })
    expect(adj.statusCode).toBe(409) // 3 - 2 = 1 < 2 reservados
    const ok = await movement(owner, {
      variantId,
      type: 'adjustment',
      quantityDelta: -1,
      reason: 'Contagem física',
    })
    expect(ok.json().data.stock).toEqual({ onHand: 2, reserved: 2, available: 0 })
  })

  it('sinal incoerente com o tipo e tipo "sale" manual são recusados', async () => {
    const bag = await createBag()
    const variantId = bag.variants[0]!.id
    expect(
      (await movement(owner, { variantId, type: 'inbound', quantityDelta: -1, reason: 'Errado' }))
        .statusCode,
    ).toBe(400)
    expect(
      (await movement(owner, { variantId, type: 'sale', quantityDelta: -1, reason: 'Venda' }))
        .statusCode,
    ).toBe(400)
  })

  it('movimentações concorrentes não ultrapassam o saldo', async () => {
    const bag = await createBag({ initialStock: 5 })
    const variantId = bag.variants[0]!.id
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        movement(owner, { variantId, type: 'loss', quantityDelta: -1, reason: 'Concorrência' }),
      ),
    )
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(5)
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(5)
    const inv = await prisma.inventory.findUniqueOrThrow({ where: { variantId } })
    expect(inv.onHand).toBe(0)
  })

  it('idempotência: mesma chave não duplica; payload diferente com a mesma chave é 409; sem chave é 400', async () => {
    const bag = await createBag({ initialStock: 0 })
    const variantId = bag.variants[0]!.id
    const payload = { variantId, type: 'inbound', quantityDelta: 4, reason: 'Entrada idempotente' }
    const key = 'chave-idempotente-0001'
    const first = await movement(owner, payload, key)
    const again = await movement(owner, payload, key)
    expect(first.statusCode).toBe(201)
    expect(again.statusCode).toBe(200)
    expect(again.headers['idempotent-replayed']).toBe('true')
    expect(again.json().data.movementId).toBe(first.json().data.movementId)
    expect((await movement(owner, { ...payload, quantityDelta: 5 }, key)).statusCode).toBe(409)
    const noKey = await authed(app, owner, 'POST', '/v1/admin/inventory/movements', { payload })
    expect(noKey.statusCode).toBe(400)

    // Requisições simultâneas com a mesma chave: uma única movimentação.
    const key2 = 'chave-idempotente-0002'
    const burst = await Promise.all(Array.from({ length: 5 }, () => movement(owner, payload, key2)))
    expect(burst.every((r) => r.statusCode === 201 || r.statusCode === 200)).toBe(true)
    expect(await prisma.inventoryMovement.count({ where: { idempotencyKey: key2 } })).toBe(1)
    const inv = await prisma.inventory.findUniqueOrThrow({ where: { variantId } })
    expect(inv.onHand).toBe(8)
  })
})

// ---------------------------------------------------------------------------
describe('permissões', () => {
  it('VIEWER lê catálogo e estoque, mas não altera nada', async () => {
    const bag = await createBag()
    expect((await authed(app, viewer, 'GET', '/v1/admin/products')).statusCode).toBe(200)
    expect((await authed(app, viewer, 'GET', '/v1/admin/inventory')).statusCode).toBe(200)
    expect(
      (await authed(app, viewer, 'POST', '/v1/admin/products', { payload: bagPayload() }))
        .statusCode,
    ).toBe(403)
    expect(
      (
        await authed(app, viewer, 'PATCH', `/v1/admin/products/${bag.id}`, {
          payload: { name: 'X' },
        })
      ).statusCode,
    ).toBe(403)
    expect(
      (await authed(app, viewer, 'POST', `/v1/admin/products/${bag.id}/publish`)).statusCode,
    ).toBe(403)
    expect(
      (
        await movement(viewer, {
          variantId: bag.variants[0]!.id,
          type: 'inbound',
          quantityDelta: 1,
          reason: 'Tentativa',
        })
      ).statusCode,
    ).toBe(403)
    expect(await prisma.adminAuditLog.count({ where: { event: 'access_denied' } })).toBeGreaterThan(
      0,
    )
  })

  it('MANAGER gerencia catálogo e estoque, mas não administradores', async () => {
    const bag = await createBag({}, manager)
    expect(
      (await authed(app, manager, 'POST', `/v1/admin/products/${bag.id}/publish`)).statusCode,
    ).toBe(200)
    expect(
      (
        await movement(manager, {
          variantId: bag.variants[0]!.id,
          type: 'inbound',
          quantityDelta: 1,
          reason: 'Entrada',
        })
      ).statusCode,
    ).toBe(201)
    expect((await authed(app, manager, 'GET', '/v1/admin/admins')).statusCode).toBe(403)
  })

  it('sem sessão: 401; sem CSRF: 403; origem desconhecida: 403', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/admin/products' })).statusCode).toBe(401)
    expect(
      (
        await authed(app, owner, 'POST', '/v1/admin/products', {
          payload: bagPayload(),
          csrf: null,
        })
      ).statusCode,
    ).toBe(403)
    expect(
      (
        await authed(app, owner, 'POST', '/v1/admin/products', {
          payload: bagPayload(),
          origin: 'https://site-malicioso.exemplo',
        })
      ).statusCode,
    ).toBe(403)
  })

  it('id inválido 400 e inexistente 404', async () => {
    expect((await authed(app, owner, 'GET', '/v1/admin/products/nao-uuid')).statusCode).toBe(400)
    expect(
      (await authed(app, owner, 'GET', '/v1/admin/products/00000000-0000-4000-8000-000000000999'))
        .statusCode,
    ).toBe(404)
  })
})

describe('capa de coleção', () => {
  it('envia capa, aparece na loja quando publicada e troca remove o objeto antigo', async () => {
    const col = (
      await authed(app, owner, 'POST', '/v1/admin/collections', {
        payload: { name: 'Capa Teste', slug: 'capa-teste' },
      })
    ).json().data
    const send = async () =>
      authed(app, owner, 'POST', `/v1/admin/collections/${col.id}/cover`, {
        multipart: multipart(
          { alt: 'Capa de teste' },
          { filename: 'capa.jpg', contentType: 'image/jpeg', data: await jpeg(1200, 600) },
        ),
      })
    const first = await send()
    expect(first.statusCode, first.body).toBe(200)
    const key1 = first.json().data.cover.storageKey as string
    expect(key1).toMatch(/^collections\/[0-9a-f-]{36}\.webp$/)
    await authed(app, owner, 'POST', `/v1/admin/collections/${col.id}/publish`)
    const pub = await app.inject('/v1/store/collections/capa-teste')
    expect(pub.json().data.cover).toMatchObject({
      alt: 'Capa de teste',
      url: expect.stringContaining(key1),
    })

    const second = await send()
    expect(second.json().data.cover.storageKey).not.toBe(key1)
    expect((await app.inject(`/media/${key1}`)).statusCode).toBe(404)
    expect(
      (await authed(app, viewer, 'DELETE', `/v1/admin/collections/${col.id}/cover`)).statusCode,
    ).toBe(403)
    const del = await authed(app, owner, 'DELETE', `/v1/admin/collections/${col.id}/cover`)
    expect(del.json().data.cover).toBeNull()
  })
})
