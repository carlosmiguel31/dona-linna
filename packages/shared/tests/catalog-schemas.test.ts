import { describe, expect, it } from 'vitest'
import {
  catalogQuerySchema,
  inventoryMovementInputSchema,
  productInputSchema,
  reservationInputSchema,
  variantInputSchema,
} from '../src/index.js'

const product = {
  name: 'Bolsa Teste',
  slug: 'bolsa-teste',
  description: 'Descrição',
  priceCents: 18990,
}

const variant = {
  sku: 'bt-001-car',
  color: 'Caramelo',
  weightG: 450,
  heightMm: 250,
  widthMm: 120,
  lengthMm: 320,
}

describe('produto', () => {
  it('aceita produto válido e aplica padrões', () => {
    const p = productInputSchema.parse(product)
    expect(p.status).toBe('draft')
    expect(p.isFeatured).toBe(false)
  })

  it.each([
    ['preço zero', { priceCents: 0 }],
    ['preço negativo', { priceCents: -100 }],
    ['preço fracionário', { priceCents: 189.9 }],
    ['preço como texto', { priceCents: '18990' }],
    ['preço acima do teto', { priceCents: 100_000_001 }],
    ['preço "de" menor que o preço', { compareAtPriceCents: 10000 }],
    ['slug com maiúsculas', { slug: 'Bolsa-Teste' }],
    ['slug com espaço', { slug: 'bolsa teste' }],
    ['slug com hífen duplo', { slug: 'bolsa--teste' }],
    ['nome em branco', { name: '   ' }],
    ['status desconhecido', { status: 'published' }],
  ])('rejeita %s', (_label, patch) => {
    expect(productInputSchema.safeParse({ ...product, ...patch }).success).toBe(false)
  })
})

describe('variação', () => {
  it('normaliza SKU e cor hexadecimal', () => {
    const v = variantInputSchema.parse({ ...variant, colorHex: '#c8a27a' })
    expect(v.sku).toBe('BT-001-CAR')
    expect(v.colorHex).toBe('#C8A27A')
  })

  it.each([
    ['peso zero', { weightG: 0 }],
    ['peso fracionário', { weightG: 450.5 }],
    ['peso acima de 30 kg', { weightG: 30_001 }],
    ['altura zero', { heightMm: 0 }],
    ['largura negativa', { widthMm: -10 }],
    ['comprimento acima de 1 m', { lengthMm: 1_001 }],
    ['dimensão fracionária (cm por engano)', { heightMm: 25.5 }],
    ['SKU curto', { sku: 'A' }],
    ['SKU com espaço', { sku: 'BT 001' }],
    ['cor hex inválida', { colorHex: 'vermelho' }],
    ['preço próprio negativo', { priceCents: -1 }],
  ])('rejeita %s', (_label, patch) => {
    expect(variantInputSchema.safeParse({ ...variant, ...patch }).success).toBe(false)
  })
})

describe('movimentação de estoque', () => {
  const base = { reason: 'Contagem', source: 'admin' as const }

  it('exige sinal coerente com o tipo', () => {
    expect(
      inventoryMovementInputSchema.safeParse({ ...base, type: 'inbound', quantityDelta: 5 })
        .success,
    ).toBe(true)
    expect(
      inventoryMovementInputSchema.safeParse({ ...base, type: 'inbound', quantityDelta: -5 })
        .success,
    ).toBe(false)
    expect(
      inventoryMovementInputSchema.safeParse({ ...base, type: 'loss', quantityDelta: 2 }).success,
    ).toBe(false)
    expect(
      inventoryMovementInputSchema.safeParse({ ...base, type: 'adjustment', quantityDelta: -3 })
        .success,
    ).toBe(true)
  })

  it('rejeita quantidade zero, fracionária e motivo vazio', () => {
    expect(
      inventoryMovementInputSchema.safeParse({ ...base, type: 'adjustment', quantityDelta: 0 })
        .success,
    ).toBe(false)
    expect(
      inventoryMovementInputSchema.safeParse({ ...base, type: 'inbound', quantityDelta: 1.5 })
        .success,
    ).toBe(false)
    expect(
      inventoryMovementInputSchema.safeParse({
        ...base,
        reason: ' ',
        type: 'inbound',
        quantityDelta: 1,
      }).success,
    ).toBe(false)
  })

  it('reserva exige quantidade positiva e prazo', () => {
    const r = { referenceType: 'order', referenceId: 'x', ttlMinutes: 30 }
    expect(reservationInputSchema.safeParse({ ...r, quantity: 0 }).success).toBe(false)
    expect(reservationInputSchema.safeParse({ ...r, quantity: -1 }).success).toBe(false)
    expect(reservationInputSchema.safeParse({ ...r, quantity: 1 }).success).toBe(true)
  })
})

describe('consulta do catálogo', () => {
  it('aplica padrões e converte texto em número', () => {
    expect(catalogQuerySchema.parse({})).toMatchObject({
      page: 1,
      pageSize: 12,
      sort: 'featured',
      availability: 'all',
      featured: false,
    })
    expect(
      catalogQuerySchema.parse({ page: '3', pageSize: '24', minPriceCents: '10000' }),
    ).toMatchObject({ page: 3, pageSize: 24, minPriceCents: 10000 })
    expect(catalogQuerySchema.parse({ q: '  ' }).q).toBeUndefined()
  })

  it.each([
    ['página zero', { page: '0' }],
    ['página negativa', { page: '-1' }],
    ['página não numérica', { page: 'abc' }],
    ['página fracionária', { page: '1.5' }],
    ['página acima do limite', { page: '1001' }],
    ['pageSize acima do limite', { pageSize: '49' }],
    ['ordenação desconhecida', { sort: 'random' }],
    ['faixa de preço invertida', { minPriceCents: '20000', maxPriceCents: '10000' }],
    ['coleção com slug inválido', { collection: 'Verão 2027' }],
    ['busca longa demais', { q: 'x'.repeat(81) }],
    ['parâmetro desconhecido', { foo: 'bar' }],
  ])('rejeita %s', (_label, query) => {
    expect(catalogQuerySchema.safeParse(query).success).toBe(false)
  })
})
