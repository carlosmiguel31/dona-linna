#!/usr/bin/env node
/**
 * Dados de TESTE para avaliar a vitrine (Rodada 02). Somente banco *_test (ver test-env.mjs).
 * Tudo passa pela API administrativa (mesmas regras do painel). Nomes e slugs começam com
 * "Bolsa Teste"/"teste-"; fotos geradas com o texto "FOTO DE TESTE". Reexecutar não duplica.
 *
 * Uso: pnpm e2e:seed   (API, loja e painel em execução, API ligada ao banco de teste)
 */
import { adminApi, testPhoto } from './test-env.mjs'

const { call } = await adminApi()

async function ok(res, what) {
  if (res.status >= 400)
    throw new Error(`${what}: ${res.status} ${JSON.stringify(res.json?.error ?? res.json)}`)
  return res.json?.data
}

const dims = { weightG: 600, heightMm: 260, widthMm: 340, lengthMm: 130 }

const COLLECTIONS = [
  {
    slug: 'teste-verao',
    name: 'Coleção Teste Verão',
    description: 'Coleção de TESTE para homologação.',
    cover: [214, 170, 140],
    status: 'publish',
  },
  {
    slug: 'teste-noite',
    name: 'Coleção Teste Noite',
    description: 'Coleção de TESTE para homologação.',
    status: 'publish',
  },
  {
    slug: 'teste-arquivada',
    name: 'Coleção Teste Arquivada',
    description: 'Não deve aparecer na loja.',
    status: 'archive',
  },
]

const BAGS = [
  {
    slug: 'teste-agata',
    name: 'Bolsa Teste Ágata',
    price: 28990,
    compareAt: 34990,
    featured: true,
    collections: ['teste-verao', 'teste-arquivada'],
    variants: [
      {
        sku: 'TST-AGATA-CAR',
        color: 'Caramelo',
        colorHex: '#A86B3C',
        stock: 3,
        rgb: [190, 130, 85],
      },
      { sku: 'TST-AGATA-PRE', color: 'Preto', colorHex: '#1F1A17', stock: 0, rgb: [70, 62, 58] },
    ],
  },
  {
    slug: 'teste-media-tiracolo',
    name: 'Bolsa Teste Média Tiracolo',
    price: 19990,
    collections: ['teste-verao', 'teste-noite'],
    variants: [
      {
        sku: 'TST-MEDIA-OFF',
        color: 'Off-white',
        colorHex: '#EFE7DA',
        stock: 5,
        rgb: [230, 220, 205],
      },
    ],
  },
  {
    slug: 'teste-clutch-noite',
    name: 'Bolsa Teste Clutch Noite',
    price: 15990,
    collections: ['teste-noite'],
    variants: [
      {
        sku: 'TST-CLUTCH-DOU',
        color: 'Dourado',
        colorHex: '#C9A24B',
        stock: 0,
        rgb: [200, 165, 90],
      },
    ],
  },
  {
    slug: 'teste-sacola-couro',
    name: 'Bolsa Teste Sacola Couro',
    price: 34990,
    material: 'Couro (dado de teste)',
    collections: ['teste-verao'],
    variants: [
      { sku: 'TST-SACOLA-MAR', color: 'Marrom', colorHex: '#6B4226', stock: 2, rgb: [120, 80, 55] },
      {
        sku: 'TST-SACOLA-PRE',
        color: 'Preto',
        colorHex: '#1F1A17',
        stock: 4,
        priceCents: 36990,
        rgb: [60, 55, 52],
      },
    ],
  },
  {
    slug: 'teste-mini-bag',
    name: 'Bolsa Teste Mini Bag',
    price: 12990,
    featured: true,
    collections: [],
    variants: [
      { sku: 'TST-MINI-ROS', color: 'Rosa', colorHex: '#E4A9A0', stock: 6, rgb: [228, 170, 160] },
    ],
  },
  {
    slug: 'teste-shopper',
    name: 'Bolsa Teste Shopper',
    price: 24990,
    collections: ['teste-noite'],
    variants: [
      { sku: 'TST-SHOP-PRE', color: 'preto', colorHex: '#1F1A17', stock: 1, rgb: [80, 72, 68] },
    ],
  },
  {
    slug: 'teste-rascunho',
    name: 'Bolsa Teste Rascunho',
    price: 9990,
    draft: true,
    collections: ['teste-verao'],
    variants: [
      { sku: 'TST-RASC-AZU', color: 'Azul', colorHex: '#3D5A80', stock: 2, rgb: [61, 90, 128] },
    ],
  },
]

async function upload(path, rgb, alt, variantId) {
  const form = new FormData()
  form.append('alt', alt)
  if (variantId) form.append('variantId', variantId)
  form.append('file', new Blob([await testPhoto(rgb)], { type: 'image/jpeg' }), 'foto-teste.jpg')
  return ok(await call('POST', path, form), `foto ${alt}`)
}

const existingCols = await ok(await call('GET', '/v1/admin/collections'), 'coleções')
const colId = {}
for (const c of COLLECTIONS) {
  let col = existingCols.find((x) => x.slug === c.slug)
  if (!col) {
    col = await ok(
      await call('POST', '/v1/admin/collections', {
        name: c.name,
        slug: c.slug,
        description: c.description,
      }),
      c.slug,
    )
    if (c.cover) {
      const f = new FormData()
      f.append('alt', `Capa da ${c.name}`)
      f.append(
        'file',
        new Blob([await testPhoto(c.cover, 'CAPA DE TESTE')], { type: 'image/jpeg' }),
        'capa.jpg',
      )
      await ok(await call('POST', `/v1/admin/collections/${col.id}/cover`, f), 'capa')
    }
  }
  colId[c.slug] = col.id
}

const existing = await ok(await call('GET', '/v1/admin/products?q=teste&pageSize=100'), 'lista')
for (const b of BAGS) {
  if (existing.some((p) => p.slug === b.slug)) {
    console.log(`= ${b.name} (já existe)`)
    continue
  }
  const [first, ...rest] = b.variants
  const vPayload = (v) => ({
    sku: v.sku,
    color: v.color,
    colorHex: v.colorHex,
    ...(v.priceCents ? { priceCents: v.priceCents } : {}),
    ...dims,
  })
  const p = await ok(
    await call('POST', '/v1/admin/products', {
      name: b.name,
      slug: b.slug,
      description: `${b.name} — descrição de TESTE para homologação da vitrine.\nNão é um produto real.`,
      shortDescription: 'Produto de teste da homologação.',
      priceCents: b.price,
      ...(b.compareAt ? { compareAtPriceCents: b.compareAt } : {}),
      ...(b.material ? { material: b.material } : {}),
      isFeatured: Boolean(b.featured),
      collectionIds: b.collections.map((s) => colId[s]),
      firstVariant: vPayload(first),
      initialStock: first.stock,
    }),
    b.slug,
  )
  let detail = p
  for (const v of rest) {
    detail = await ok(
      await call('POST', `/v1/admin/products/${p.id}/variants`, {
        ...vPayload(v),
        initialStock: v.stock,
      }),
      v.sku,
    )
  }
  for (const v of b.variants) {
    const id = detail.variants.find((x) => x.sku === v.sku).id
    await upload(
      `/v1/admin/products/${p.id}/images`,
      v.rgb,
      `${b.name} na cor ${v.color} (foto de teste)`,
      id,
    )
  }
  if (!b.draft) await ok(await call('POST', `/v1/admin/products/${p.id}/publish`), 'publicar')
  console.log(`+ ${b.name}${b.draft ? ' (rascunho)' : ''}`)
}

for (const c of COLLECTIONS) {
  await ok(
    await call('POST', `/v1/admin/collections/${colId[c.slug]}/${c.status}`),
    `${c.slug} ${c.status}`,
  )
}
console.log('Dados de teste prontos (somente no banco de teste).')
