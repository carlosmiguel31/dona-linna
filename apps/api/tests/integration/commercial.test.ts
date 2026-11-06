import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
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
import { createCollection, createProduct, createVariant } from './factories.js'
import { openTestDb, resetData } from './test-db.js'

/**
 * Administração comercial (Rodada 03) contra PostgreSQL real (*_test).
 * Dados de TESTE ("… Teste") somente neste banco.
 */
const db = openTestDb()
const prisma = db.prisma
let app: FastifyInstance
let storageDir: string
let notified: string[] = []
let owner: Auth
let manager: Auth
let viewer: Auth

const H = 3600_000
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString()

beforeAll(async () => {
  storageDir = await mkdtemp(join(tmpdir(), 'dl-commercial-'))
  app = await testApp(
    db,
    {
      STOREFRONT_REVALIDATE_URL: 'http://127.0.0.1:59998/api/revalidate',
      REVALIDATE_SECRET: 'segredo-de-revalidacao-de-teste-com-32+',
    },
    undefined,
    {
      storage: new LocalDiskStorage(storageDir),
      fetchImpl: async (_u, init) => {
        notified.push(String(init?.body))
        return new Response('{}')
      },
    },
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

const wide = (w = 1600, h = 600) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 160, b: 140 } } })
    .jpeg()
    .toBuffer()

async function createBanner(extra: Record<string, unknown> = {}, as: Auth = manager) {
  const res = await authed(app, as, 'POST', '/v1/admin/banners', {
    payload: {
      internalName: 'Banner Teste',
      title: 'Título Teste',
      ctaLabel: 'Ver bolsas',
      ctaHref: '/bolsas',
      ...extra,
    },
  })
  expect(res.statusCode, res.body).toBe(201)
  return res.json().data as { id: string; status: string }
}

async function upload(
  id: string,
  slot: 'desktop' | 'mobile',
  alt = 'Imagem de teste',
  as: Auth = manager,
) {
  return authed(app, as, 'POST', `/v1/admin/banners/${id}/images/${slot}`, {
    multipart: multipart(
      { alt },
      {
        filename: `${slot}.jpg`,
        contentType: 'image/jpeg',
        data: await wide(slot === 'desktop' ? 2600 : 800, slot === 'desktop' ? 900 : 1000),
      },
    ),
  })
}

async function readyBanner(extra: Record<string, unknown> = {}) {
  const b = await createBanner(extra)
  expect((await upload(b.id, 'desktop')).statusCode).toBe(200)
  return b
}

const publicBanners = async (placement = 'home_hero') =>
  (await app.inject(`/v1/store/banners?placement=${placement}`)).json().data as {
    id: string
    title: string | null
  }[]

describe('banners', () => {
  it('rascunho não aparece; publicado aparece; despublicado e arquivado somem; notifica a loja', async () => {
    const b = await readyBanner()
    expect(await publicBanners()).toEqual([])
    const pub = await authed(app, manager, 'POST', `/v1/admin/banners/${b.id}/publish`)
    expect(pub.statusCode, pub.body).toBe(200)
    expect(pub.json().data).toMatchObject({ status: 'published', live: true })
    expect((await publicBanners()).map((x) => x.id)).toEqual([b.id])
    expect(notified.length).toBeGreaterThan(0)

    await authed(app, manager, 'POST', `/v1/admin/banners/${b.id}/unpublish`)
    expect(await publicBanners()).toEqual([])
    await authed(app, manager, 'POST', `/v1/admin/banners/${b.id}/publish`)
    await authed(app, manager, 'POST', `/v1/admin/banners/${b.id}/archive`)
    expect(await publicBanners()).toEqual([])
    expect(
      (await authed(app, manager, 'POST', `/v1/admin/banners/${b.id}/publish`)).statusCode,
    ).toBe(409)
    expect(
      (
        await authed(app, manager, 'PATCH', `/v1/admin/banners/${b.id}`, {
          payload: { title: 'x' },
        })
      ).statusCode,
    ).toBe(409)
    const audit = await prisma.adminAuditLog.findMany({ where: { event: 'banner_status_changed' } })
    expect(audit.length).toBe(4)
  })

  it('não publica sem imagem principal; imagens desktop e celular com chave gerada pelo servidor', async () => {
    const b = await createBanner()
    expect(
      (await authed(app, manager, 'POST', `/v1/admin/banners/${b.id}/publish`)).statusCode,
    ).toBe(409)
    const d = await upload(b.id, 'desktop')
    expect(d.statusCode, d.body).toBe(200)
    expect(d.json().data.desktopImage.storageKey).toMatch(/^banners\/[0-9a-f-]{36}\.webp$/)
    const m = await upload(b.id, 'mobile')
    expect(m.json().data.mobileImage.storageKey).toMatch(/^banners\/[0-9a-f-]{36}\.webp$/)
    const desktopMeta = await sharp(
      (await app.inject(`/media/${d.json().data.desktopImage.storageKey}`)).rawPayload,
    ).metadata()
    expect(desktopMeta.width).toBe(2400) // desktop até 2400 px
    await authed(app, manager, 'POST', `/v1/admin/banners/${b.id}/publish`)
    const [pub] = await publicBanners()
    expect(pub).toMatchObject({
      desktopImage: { url: expect.stringContaining('/media/banners/') },
      mobileImage: { url: expect.stringContaining('/media/banners/') },
    })
    // Imagem principal de banner publicado não pode ser removida.
    expect(
      (await authed(app, manager, 'DELETE', `/v1/admin/banners/${b.id}/images/desktop`)).statusCode,
    ).toBe(409)
  })

  it('trocar a imagem atualiza a loja e apaga o arquivo antigo', async () => {
    const b = await readyBanner()
    const first = (await authed(app, manager, 'GET', `/v1/admin/banners/${b.id}`)).json().data
      .desktopImage.storageKey
    await authed(app, manager, 'POST', `/v1/admin/banners/${b.id}/publish`)
    notified = []
    const second = (await upload(b.id, 'desktop', 'Nova imagem')).json().data.desktopImage
      .storageKey
    expect(second).not.toBe(first)
    expect((await app.inject(`/media/${first}`)).statusCode).toBe(404)
    expect(notified.length).toBe(1)
    const edit = await authed(app, manager, 'PATCH', `/v1/admin/banners/${b.id}`, {
      payload: { title: 'Título Novo Teste' },
    })
    expect(edit.statusCode).toBe(200)
    expect((await publicBanners())[0]).toMatchObject({
      title: 'Título Novo Teste',
      imageAlt: 'Nova imagem',
    })
  })

  it.each([
    ['javascript:', 'javascript:alert(1)'],
    ['JavaScript maiúsculo', 'JaVaScRiPt:alert(1)'],
    ['data:', 'data:text/html,<script>alert(1)</script>'],
    ['protocol-relative', '//evil.com'],
    ['http sem TLS', 'http://exemplo.com'],
    ['barra invertida', '/\\evil.com'],
    ['aspas', '/x"onmouseover=alert(1)'],
  ])('recusa destino inseguro: %s', async (_l, href) => {
    const res = await authed(app, manager, 'POST', '/v1/admin/banners', {
      payload: { internalName: 'T', ctaLabel: 'Ver', ctaHref: href },
    })
    expect(res.statusCode).toBe(400)
  })

  it('texto com HTML é guardado e entregue como texto puro (a loja nunca interpreta)', async () => {
    const xss = '<img src=x onerror=alert(1)>'
    const b = await readyBanner({ title: xss, subtitle: '<script>alert(1)</script>' })
    await authed(app, manager, 'POST', `/v1/admin/banners/${b.id}/publish`)
    const res = await app.inject('/v1/store/banners')
    expect(res.headers['content-type']).toContain('application/json')
    expect(res.json().data[0]).toMatchObject({ title: xss, subtitle: '<script>alert(1)</script>' })
  })

  it('agendamento e expiração; período inválido recusado', async () => {
    const future = await readyBanner({ internalName: 'Futuro', startsAt: iso(2 * H) })
    const past = await readyBanner({
      internalName: 'Passado',
      startsAt: iso(-3 * H),
      endsAt: iso(4 * H),
    })
    await authed(app, manager, 'POST', `/v1/admin/banners/${future.id}/publish`)
    await authed(app, manager, 'POST', `/v1/admin/banners/${past.id}/publish`)
    expect((await publicBanners()).map((x) => x.id)).toEqual([past.id])
    // Expira: término no passado (ajuste direto no banco simula a passagem do tempo).
    await prisma.banner.update({
      where: { id: past.id },
      data: { endsAt: new Date(Date.now() - 1000) },
    })
    expect(await publicBanners()).toEqual([])
    const list = (await authed(app, viewer, 'GET', '/v1/admin/banners')).json().data
    expect(list.find((x: { id: string }) => x.id === past.id).live).toBe(false)
    // Período invertido (criação e edição) e publicação de banner já vencido.
    expect(
      (
        await authed(app, manager, 'POST', '/v1/admin/banners', {
          payload: { internalName: 'X', startsAt: iso(2 * H), endsAt: iso(H) },
        })
      ).statusCode,
    ).toBe(400)
    expect(
      (
        await authed(app, manager, 'PATCH', `/v1/admin/banners/${future.id}`, {
          payload: { endsAt: iso(H) },
        })
      ).statusCode,
    ).toBe(400)
    await authed(app, manager, 'POST', `/v1/admin/banners/${past.id}/unpublish`)
    expect(
      (await authed(app, manager, 'POST', `/v1/admin/banners/${past.id}/publish`)).statusCode,
    ).toBe(409)
  })

  it('ordem determinística: prioridade, depois publicação mais recente; reordenar', async () => {
    const a = await readyBanner({ internalName: 'A', priority: 10 })
    const b = await readyBanner({ internalName: 'B', priority: 50 })
    const c = await readyBanner({ internalName: 'C', priority: 10 })
    for (const x of [a, b, c])
      await authed(app, manager, 'POST', `/v1/admin/banners/${x.id}/publish`)
    expect((await publicBanners()).map((x) => x.id)).toEqual([b.id, c.id, a.id])
    const order = await authed(app, manager, 'PUT', '/v1/admin/banners/order', {
      payload: { bannerIds: [a.id, c.id, b.id] },
    })
    expect(order.statusCode, order.body).toBe(200)
    expect((await publicBanners()).map((x) => x.id)).toEqual([a.id, c.id, b.id])
    // Posições separadas: faixa secundária não aparece no destaque.
    const s = await readyBanner({ internalName: 'S', placement: 'home_secondary' })
    await authed(app, manager, 'POST', `/v1/admin/banners/${s.id}/publish`)
    expect((await publicBanners('home_secondary')).map((x) => x.id)).toEqual([s.id])
    expect((await publicBanners()).some((x) => x.id === s.id)).toBe(false)
  })

  it('banner de campanha só aparece com a campanha vigente', async () => {
    const camp = (
      await authed(app, manager, 'POST', '/v1/admin/campaigns', {
        payload: { name: 'C', slug: 'campanha-teste', title: 'Campanha Teste' },
      })
    ).json().data
    const b = await readyBanner({ campaignId: camp.id })
    await authed(app, manager, 'POST', `/v1/admin/banners/${b.id}/publish`)
    expect(await publicBanners()).toEqual([]) // campanha em rascunho
    await authed(app, manager, 'POST', `/v1/admin/campaigns/${camp.id}/activate`)
    expect((await publicBanners()).map((x) => x.id)).toEqual([b.id])
    await authed(app, manager, 'POST', `/v1/admin/campaigns/${camp.id}/deactivate`)
    expect(await publicBanners()).toEqual([])
  })
})

describe('campanhas', () => {
  it('período inválido e itens inexistentes são recusados', async () => {
    expect(
      (
        await authed(app, manager, 'POST', '/v1/admin/campaigns', {
          payload: { name: 'C', slug: 'c-teste', title: 'T', startsAt: iso(2 * H), endsAt: iso(H) },
        })
      ).statusCode,
    ).toBe(400)
    expect(
      (
        await authed(app, manager, 'POST', '/v1/admin/campaigns', {
          payload: {
            name: 'C',
            slug: 'c-teste',
            title: 'T',
            productIds: ['00000000-0000-4000-8000-000000000999'],
          },
        })
      ).statusCode,
    ).toBe(400)
    expect(
      (
        await authed(app, manager, 'POST', '/v1/admin/campaigns', {
          payload: { name: 'C', slug: 'C Teste', title: 'T' },
        })
      ).statusCode,
    ).toBe(400)
  })

  it('associa bolsas e coleções; vitrine mostra só itens publicados; preços não mudam', async () => {
    const visivel = await createProduct(prisma, { slug: 'visivel-teste', priceCents: 25990 })
    await createVariant(prisma, visivel.id, { stock: 1 })
    const rascunho = await createProduct(prisma, { slug: 'rascunho-teste', status: 'draft' })
    await createVariant(prisma, rascunho.id)
    const daColecao = await createProduct(prisma, { slug: 'da-colecao-teste' })
    await createVariant(prisma, daColecao.id)
    const col = await createCollection(prisma, { slug: 'col-teste' })
    await prisma.collectionProduct.create({
      data: { collectionId: col.id, productId: daColecao.id },
    })
    const colRascunho = await createCollection(prisma, {
      slug: 'col-rascunho-teste',
      status: 'draft',
    })

    const c = await authed(app, manager, 'POST', '/v1/admin/campaigns', {
      payload: {
        name: 'Lançamento',
        slug: 'lancamento-teste',
        title: 'Lançamento Teste',
        productIds: [visivel.id, rascunho.id],
        collectionIds: [col.id, colRascunho.id],
        startsAt: iso(-H),
        endsAt: iso(24 * H),
      },
    })
    expect(c.statusCode, c.body).toBe(201)
    const id = c.json().data.id
    expect((await app.inject('/v1/store/campaigns/lancamento-teste')).statusCode).toBe(404) // rascunho
    expect(
      (await authed(app, manager, 'POST', `/v1/admin/campaigns/${id}/activate`)).statusCode,
    ).toBe(200)
    const pub = (await app.inject('/v1/store/campaigns/lancamento-teste')).json().data
    expect(pub.collections.map((x: { slug: string }) => x.slug)).toEqual(['col-teste'])
    const products = (await app.inject('/v1/store/campaigns/lancamento-teste/products')).json().data
    expect(products.map((p: { slug: string }) => p.slug)).toEqual([
      'visivel-teste',
      'da-colecao-teste',
    ])
    expect(products[0].priceCents).toBe(25990)
    expect((await prisma.product.findUniqueOrThrow({ where: { id: visivel.id } })).priceCents).toBe(
      25990,
    )
    expect(
      await prisma.adminAuditLog.count({
        where: { event: { in: ['campaign_created', 'campaign_status_changed'] } },
      }),
    ).toBe(2)
  })

  it('fora da vigência não aparece; não ativa campanha encerrada; arquivada não volta', async () => {
    const futura = (
      await authed(app, manager, 'POST', '/v1/admin/campaigns', {
        payload: { name: 'F', slug: 'futura-teste', title: 'F', startsAt: iso(5 * H) },
      })
    ).json().data
    await authed(app, manager, 'POST', `/v1/admin/campaigns/${futura.id}/activate`)
    expect((await app.inject('/v1/store/campaigns/futura-teste')).statusCode).toBe(404)
    const vencida = (
      await authed(app, manager, 'POST', '/v1/admin/campaigns', {
        payload: {
          name: 'V',
          slug: 'vencida-teste',
          title: 'V',
          startsAt: iso(-5 * H),
          endsAt: iso(5 * H),
        },
      })
    ).json().data
    await authed(app, manager, 'POST', `/v1/admin/campaigns/${vencida.id}/activate`)
    expect((await app.inject('/v1/store/campaigns/vencida-teste')).statusCode).toBe(200)
    await prisma.campaign.update({
      where: { id: vencida.id },
      data: { endsAt: new Date(Date.now() - 1000) },
    })
    expect((await app.inject('/v1/store/campaigns/vencida-teste')).statusCode).toBe(404)
    await authed(app, manager, 'POST', `/v1/admin/campaigns/${vencida.id}/deactivate`)
    expect(
      (await authed(app, manager, 'POST', `/v1/admin/campaigns/${vencida.id}/activate`)).statusCode,
    ).toBe(409)
    await authed(app, manager, 'POST', `/v1/admin/campaigns/${vencida.id}/archive`)
    expect(
      (
        await authed(app, manager, 'PATCH', `/v1/admin/campaigns/${vencida.id}`, {
          payload: { name: 'X' },
        })
      ).statusCode,
    ).toBe(409)
  })
})

describe('cupons (sem checkout: só cadastro e regras)', () => {
  const pct = { code: 'bemvinda10', type: 'percent', percentOff: 10 }

  it('cria inativo com código normalizado; duplicado (mesmo normalizado) → 409', async () => {
    const res = await authed(app, manager, 'POST', '/v1/admin/coupons', { payload: pct })
    expect(res.statusCode, res.body).toBe(201)
    expect(res.json().data).toMatchObject({ code: 'BEMVINDA10', status: 'inactive', live: false })
    const dup = await authed(app, manager, 'POST', '/v1/admin/coupons', {
      payload: { ...pct, code: ' BemVinda10 ' },
    })
    expect(dup.statusCode).toBe(409)
    expect(dup.json().error.message).toBe('Já existe um cupom com este código.')
  })

  it.each([
    ['percentual 0', { ...pct, percentOff: 0 }],
    ['percentual 95', { ...pct, percentOff: 95 }],
    ['valor negativo', { code: 'FIX10', type: 'fixed', amountOffCents: -1 }],
    ['valor fracionado', { code: 'FIX10', type: 'fixed', amountOffCents: 10.5 }],
    ['tipo e valor incoerentes', { code: 'FIX10', type: 'fixed', percentOff: 10 }],
    [
      'desconto maior que a compra mínima',
      { code: 'FIX10', type: 'fixed', amountOffCents: 6000, minOrderCents: 5000 },
    ],
    ['limite por cliente acima do total', { ...pct, maxUses: 2, maxUsesPerCustomer: 3 }],
    ['período invertido', { ...pct, startsAt: iso(2 * H), endsAt: iso(H) }],
  ])('recusa %s (400)', async (_l, payload) => {
    expect((await authed(app, manager, 'POST', '/v1/admin/coupons', { payload })).statusCode).toBe(
      400,
    )
  })

  it('edição mantém a coerência com o que já existe; ativação respeita validade; nada toca estoque', async () => {
    const p = await createProduct(prisma)
    const v = await createVariant(prisma, p.id, { stock: 3 })
    const c = (
      await authed(app, manager, 'POST', '/v1/admin/coupons', {
        payload: {
          code: 'FIXO20',
          type: 'fixed',
          amountOffCents: 2000,
          minOrderCents: 10000,
          maxUses: 100,
          productIds: [p.id],
        },
      })
    ).json().data
    expect(
      (
        await authed(app, manager, 'PATCH', `/v1/admin/coupons/${c.id}`, {
          payload: { amountOffCents: 20000 },
        })
      ).statusCode,
    ).toBe(400)
    expect(
      (
        await authed(app, manager, 'PATCH', `/v1/admin/coupons/${c.id}`, {
          payload: { maxUsesPerCustomer: 101 },
        })
      ).statusCode,
    ).toBe(400)
    expect(
      (
        await authed(app, manager, 'PATCH', `/v1/admin/coupons/${c.id}`, {
          payload: { code: 'OUTRO' },
        })
      ).statusCode,
    ).toBe(400)
    const ok = await authed(app, manager, 'PATCH', `/v1/admin/coupons/${c.id}`, {
      payload: { amountOffCents: 2500, maxUses: 50 },
    })
    expect(ok.json().data).toMatchObject({
      amountOffCents: 2500,
      maxUses: 50,
      products: [{ id: p.id }],
    })
    expect(
      (await authed(app, manager, 'POST', `/v1/admin/coupons/${c.id}/activate`)).json().data.live,
    ).toBe(true)
    await prisma.coupon.update({
      where: { id: c.id },
      data: { endsAt: new Date(Date.now() - 1000), status: 'inactive' },
    })
    expect(
      (await authed(app, manager, 'POST', `/v1/admin/coupons/${c.id}/activate`)).statusCode,
    ).toBe(409)
    expect((await prisma.inventory.findUniqueOrThrow({ where: { variantId: v.id } })).onHand).toBe(
      3,
    )
    const log = await prisma.adminAuditLog.findFirst({
      where: { event: 'coupon_updated' },
      orderBy: { createdAt: 'desc' },
    })
    expect(log?.metadata).toMatchObject({ code: 'FIXO20', amountFrom: 2000, amountTo: 2500 })
  })

  it('não existe rota pública de cupom (sem checkout real)', async () => {
    await authed(app, manager, 'POST', '/v1/admin/coupons', { payload: pct })
    for (const url of [
      '/v1/store/coupons',
      '/v1/store/coupons/BEMVINDA10',
      '/v1/store/coupons/validate',
    ])
      expect((await app.inject(url)).statusCode).toBe(404)
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/store/coupons/validate',
          payload: { code: 'BEMVINDA10' },
        })
      ).statusCode,
    ).toBe(404)
  })
})

describe('configurações e páginas institucionais', () => {
  it('leitura para todos; alteração só OWNER; loja recebe só campos públicos', async () => {
    expect((await authed(app, viewer, 'GET', '/v1/admin/settings')).statusCode).toBe(200)
    // Campos internos: só OWNER lê.
    await authed(app, owner, 'PUT', '/v1/admin/settings', {
      payload: { publicStoreName: 'Dona Linna', internalNotes: 'SO-OWNER' },
    })
    for (const who of [viewer, manager]) {
      const body = (await authed(app, who, 'GET', '/v1/admin/settings')).json().data
      expect(body.internalVisible).toBe(false)
      expect(body.internalNotes).toBeNull()
      expect(JSON.stringify(body)).not.toContain('SO-OWNER')
    }
    const ownerView = (await authed(app, owner, 'GET', '/v1/admin/settings')).json().data
    expect(ownerView).toMatchObject({ internalVisible: true, internalNotes: 'SO-OWNER' })
    expect(
      (
        await authed(app, manager, 'PUT', '/v1/admin/settings', {
          payload: { publicStoreName: 'X' },
        })
      ).statusCode,
    ).toBe(403)
    const res = await authed(app, owner, 'PUT', '/v1/admin/settings', {
      payload: {
        publicStoreName: 'Dona Linna',
        publicEmail: 'Contato@Teste.Local',
        publicInstagram: '@donalinna.teste',
        publicAnnouncement: 'Aviso de teste',
        announcementActive: true,
        internalNotificationEmail: 'operacao@teste.local',
        internalNotes: 'nota interna de teste',
      },
    })
    expect(res.statusCode, res.body).toBe(200)
    const pub = await app.inject('/v1/store/settings')
    expect(pub.json().data).toMatchObject({
      email: 'contato@teste.local',
      instagram: 'donalinna.teste',
      announcement: 'Aviso de teste',
    })
    expect(pub.body).not.toMatch(/operacao@teste|nota interna|internal/i)
    // Campos de segredo não existem no contrato.
    expect(
      (
        await authed(app, owner, 'PUT', '/v1/admin/settings', {
          payload: { publicStoreName: 'X', mercadoPagoAccessToken: 'abc' },
        })
      ).statusCode,
    ).toBe(400)
    const log = await prisma.adminAuditLog.findFirst({ where: { event: 'settings_updated' } })
    expect(JSON.stringify(log?.metadata)).not.toContain('nota interna')
    // Aviso desligado não vai para a loja.
    await authed(app, owner, 'PUT', '/v1/admin/settings', {
      payload: { publicStoreName: 'Dona Linna', announcementActive: false },
    })
    expect((await app.inject('/v1/store/settings')).json().data.announcement).toBeNull()
  })

  it('página em rascunho não é pública; publicar exige texto e aprovação declarada (OWNER)', async () => {
    expect((await app.inject('/v1/store/pages/trocas_devolucoes')).statusCode).toBe(404)
    expect(
      (
        await authed(app, owner, 'POST', '/v1/admin/pages/trocas_devolucoes/publish', {
          payload: { approvalConfirmed: true },
        })
      ).statusCode,
    ).toBe(409) // vazio
    expect(
      (
        await authed(app, manager, 'PATCH', '/v1/admin/pages/trocas_devolucoes', {
          payload: { body: 'x' },
        })
      ).statusCode,
    ).toBe(403)
    const body = '## Prazo\nTexto de TESTE.\n\n<script>alert(1)</script>'
    expect(
      (
        await authed(app, owner, 'PATCH', '/v1/admin/pages/trocas_devolucoes', {
          payload: { body },
        })
      ).statusCode,
    ).toBe(200)
    expect(
      (
        await authed(app, owner, 'POST', '/v1/admin/pages/trocas_devolucoes/publish', {
          payload: {},
        })
      ).statusCode,
    ).toBe(400)
    const pub = await authed(app, owner, 'POST', '/v1/admin/pages/trocas_devolucoes/publish', {
      payload: { approvalConfirmed: true },
    })
    expect(pub.json().data).toMatchObject({
      status: 'published',
      approvedBy: { name: 'Owner Teste' },
    })
    const page = (await app.inject('/v1/store/pages/trocas_devolucoes')).json().data
    expect(page.body).toBe(body) // texto puro; a loja renderiza como texto
    expect((await app.inject('/v1/store/settings')).json().data.pages).toEqual([
      { key: 'trocas_devolucoes', title: 'Trocas e devoluções', path: '/trocas-e-devolucoes' },
    ])
    expect(
      (
        await authed(app, owner, 'PATCH', '/v1/admin/pages/trocas_devolucoes', {
          payload: { body: 'novo' },
        })
      ).statusCode,
    ).toBe(409)
    await authed(app, owner, 'POST', '/v1/admin/pages/trocas_devolucoes/unpublish')
    expect((await app.inject('/v1/store/pages/trocas_devolucoes')).statusCode).toBe(404)
    expect((await app.inject('/v1/store/pages/admin')).statusCode).toBe(400)
  })
})

describe('permissões, CSRF e proteção de dados', () => {
  it('VIEWER só consulta; MANAGER opera marketing; sem sessão 401; sem CSRF 403', async () => {
    expect((await authed(app, viewer, 'GET', '/v1/admin/banners')).statusCode).toBe(200)
    expect((await authed(app, viewer, 'GET', '/v1/admin/coupons')).statusCode).toBe(200)
    expect(
      (await authed(app, viewer, 'POST', '/v1/admin/banners', { payload: { internalName: 'X' } }))
        .statusCode,
    ).toBe(403)
    expect(
      (await authed(app, viewer, 'POST', '/v1/admin/coupons', { payload: pctPayload() }))
        .statusCode,
    ).toBe(403)
    expect(
      (
        await authed(app, viewer, 'POST', '/v1/admin/campaigns', {
          payload: { name: 'C', slug: 'c', title: 'T' },
        })
      ).statusCode,
    ).toBe(403)
    expect((await app.inject({ method: 'GET', url: '/v1/admin/banners' })).statusCode).toBe(401)
    expect(
      (
        await authed(app, manager, 'POST', '/v1/admin/banners', {
          payload: { internalName: 'X' },
          csrf: null,
        })
      ).statusCode,
    ).toBe(403)
    expect(
      (
        await authed(app, owner, 'PUT', '/v1/admin/settings', {
          payload: { publicStoreName: 'X' },
          csrf: null,
        })
      ).statusCode,
    ).toBe(403)
    expect(await prisma.adminAuditLog.count({ where: { event: 'access_denied' } })).toBeGreaterThan(
      0,
    )
  })

  it('rotas públicas são somente leitura e não expõem dados internos', async () => {
    const b = await readyBanner({ internalName: 'NOME-INTERNO-SECRETO' })
    await authed(app, manager, 'POST', `/v1/admin/banners/${b.id}/publish`)
    await authed(app, owner, 'PUT', '/v1/admin/settings', {
      payload: { publicStoreName: 'Dona Linna', internalNotes: 'NOTA-INTERNA' },
    })
    for (const url of ['/v1/store/banners', '/v1/store/settings']) {
      const res = await app.inject(url)
      expect(res.body).not.toMatch(
        /NOME-INTERNO|NOTA-INTERNA|internalName|priority|status|storageKey|createdAt|email@|approvedBy/,
      )
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const)
        expect([404, 405]).toContain((await app.inject({ method, url, payload: {} })).statusCode)
    }
  })
})

function pctPayload() {
  return { code: 'PCT10', type: 'percent', percentOff: 10 }
}

describe('upload de imagens do banner (correção 03.1)', () => {
  const img = (format: 'jpeg' | 'png' | 'webp', w = 1800, h = 800) =>
    sharp({ create: { width: w, height: h, channels: 3, background: { r: 140, g: 100, b: 90 } } })
      .toFormat(format)
      .toBuffer()
  const send = (
    id: string,
    file: { filename: string; contentType: string; data: Buffer },
    as: Auth = owner,
    opts: { csrf?: null } = {},
  ) =>
    authed(app, as, 'POST', `/v1/admin/banners/${id}/images/desktop`, {
      multipart: multipart({ alt: 'Foto de teste' }, file),
      ...opts,
    })

  it.each([
    ['foto.jpg', 'image/jpeg', 'jpeg'],
    ['foto.PNG', 'image/png', 'png'],
    ['foto.webp', 'image/webp', 'webp'],
    ['foto.jfif', 'image/jpeg', 'jpeg'], // nome comum de JPEG no Windows
    ['sem-tipo.webp', 'application/octet-stream', 'webp'], // Windows sem tipo registrado
  ] as const)(
    'OWNER envia %s: processado em WebP e associado ao banner',
    async (filename, contentType, format) => {
      const b = await createBanner({}, owner)
      const res = await send(b.id, { filename, contentType, data: await img(format) })
      expect(res.statusCode, res.body).toBe(200)
      const key = res.json().data.desktopImage.storageKey as string
      expect(key).toMatch(/^banners\/[0-9a-f-]{36}\.webp$/)
      const stored = await app.inject(`/media/${key}`)
      expect(stored.statusCode).toBe(200)
      expect((await sharp(stored.rawPayload).metadata()).format).toBe('webp')
      const row = await prisma.banner.findUniqueOrThrow({ where: { id: b.id } })
      expect(row).toMatchObject({ desktopImageKey: key, imageAlt: 'Foto de teste' })
    },
  )

  it.each([
    ['GIF', { filename: 'a.gif', contentType: 'image/gif', data: Buffer.from('GIF89a') }, 400],
    [
      'texto com extensão .jpg',
      { filename: 'a.jpg', contentType: 'image/jpeg', data: Buffer.from('não sou imagem') },
      400,
    ],
    ['PNG com extensão .jpg', null, 400],
    ['pequena demais', null, 400],
    [
      'acima de 10 MB',
      {
        filename: 'a.jpg',
        contentType: 'image/jpeg',
        data: Buffer.alloc(10 * 1024 * 1024 + 10, 1),
      },
      413,
    ],
  ])('recusa %s sem alterar o banner', async (label, file, status) => {
    const b = await createBanner({}, owner)
    const f =
      file ??
      (label === 'PNG com extensão .jpg'
        ? { filename: 'a.jpg', contentType: 'image/jpeg', data: await img('png') }
        : { filename: 'a.jpg', contentType: 'image/jpeg', data: await img('jpeg', 300, 200) })
    const res = await send(b.id, f)
    expect(res.statusCode, res.body).toBe(status)
    expect(res.json().error.message).toBeTruthy()
    const row = await prisma.banner.findUniqueOrThrow({ where: { id: b.id } })
    expect(row.desktopImageKey).toBeNull()
  })

  it('sem sessão 401, VIEWER 403, sem CSRF 403; nada é gravado', async () => {
    const b = await createBanner({}, owner)
    const file = { filename: 'a.jpg', contentType: 'image/jpeg', data: await img('jpeg') }
    const body = multipart({ alt: 'x' }, file)
    const anon = await app.inject({
      method: 'POST',
      url: `/v1/admin/banners/${b.id}/images/desktop`,
      headers: {
        origin: 'http://localhost:5173',
        'content-type': `multipart/form-data; boundary=${body.boundary}`,
      },
      payload: body.body,
    })
    expect(anon.statusCode).toBe(401)
    expect((await send(b.id, file, viewer)).statusCode).toBe(403)
    expect((await send(b.id, file, owner, { csrf: null })).statusCode).toBe(403)
    expect(
      (await prisma.banner.findUniqueOrThrow({ where: { id: b.id } })).desktopImageKey,
    ).toBeNull()
  })

  it('OWNER envia, substitui, publica e o banner aparece na loja com as imagens novas', async () => {
    const b = await createBanner({}, owner)
    const first = (
      await send(b.id, { filename: 'a.png', contentType: 'image/png', data: await img('png') })
    ).json().data.desktopImage.storageKey
    const mobile = await authed(app, owner, 'POST', `/v1/admin/banners/${b.id}/images/mobile`, {
      multipart: multipart(
        {},
        { filename: 'm.webp', contentType: 'image/webp', data: await img('webp', 900, 1100) },
      ),
    })
    expect(mobile.statusCode, mobile.body).toBe(200)
    const second = (
      await send(b.id, { filename: 'b.jpg', contentType: 'image/jpeg', data: await img('jpeg') })
    ).json().data.desktopImage.storageKey
    expect(second).not.toBe(first)
    expect((await app.inject(`/media/${first}`)).statusCode).toBe(404) // antigo apagado
    expect((await authed(app, owner, 'POST', `/v1/admin/banners/${b.id}/publish`)).statusCode).toBe(
      200,
    )
    const [pub] = (await app.inject('/v1/store/banners?placement=home_hero')).json().data
    expect(pub.desktopImage.url).toContain(second)
    expect(pub.mobileImage.url).toContain('/media/banners/')
    expect(await prisma.adminAuditLog.count({ where: { event: 'banner_image_changed' } })).toBe(3)
  })
})
