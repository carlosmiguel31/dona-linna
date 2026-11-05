import { describe, expect, it } from 'vitest'
import {
  adminCollectionCreateSchema,
  adminMovementSchema,
  adminProductCreateSchema,
  adminProductListQuerySchema,
  adminProductUpdateSchema,
  adminVariantUpdateSchema,
  idempotencyKeySchema,
} from '../src/index.js'

const variant = {
  sku: 'tst-01',
  color: 'Preto',
  weightG: 500,
  heightMm: 200,
  widthMm: 300,
  lengthMm: 100,
}
const bag = {
  name: 'Bolsa Teste',
  slug: 'bolsa-teste',
  description: 'Descrição',
  priceCents: 18990,
  firstVariant: variant,
}
const uuid = '00000000-0000-4000-8000-000000000001'

describe('adminProductCreateSchema', () => {
  it('aceita o mínimo e aplica padrões (rascunho implícito, estoque 0, sem coleções)', () => {
    const r = adminProductCreateSchema.parse(bag)
    expect(r).toMatchObject({ initialStock: 0, collectionIds: [], isFeatured: false })
    expect(r.firstVariant.sku).toBe('TST-01')
    expect('status' in r).toBe(false)
  })
  it.each([
    ['status enviado pelo cliente', { status: 'active' }],
    ['preço "de" menor', { compareAtPriceCents: 100 }],
    ['estoque inicial negativo', { initialStock: -1 }],
    ['estoque inicial fracionado', { initialStock: 1.5 }],
    ['coleção com id inválido', { collectionIds: ['abc'] }],
    ['resumo longo demais', { shortDescription: 'x'.repeat(301) }],
  ])('recusa %s', (_l, extra) => {
    expect(adminProductCreateSchema.safeParse({ ...bag, ...extra }).success).toBe(false)
  })
  it('resumo em branco vira ausente', () => {
    expect(
      adminProductCreateSchema.parse({ ...bag, shortDescription: '   ' }).shortDescription,
    ).toBeUndefined()
  })
})

describe('edição', () => {
  it('produto: exige ao menos um campo, aceita null para limpar e recusa status', () => {
    expect(adminProductUpdateSchema.safeParse({}).success).toBe(false)
    expect(adminProductUpdateSchema.parse({ compareAtPriceCents: null })).toEqual({
      compareAtPriceCents: null,
    })
    expect(adminProductUpdateSchema.safeParse({ status: 'active' }).success).toBe(false)
  })
  it('variação: peso e dimensões continuam validados', () => {
    expect(adminVariantUpdateSchema.safeParse({ weightG: 0 }).success).toBe(false)
    expect(adminVariantUpdateSchema.safeParse({ heightMm: -5 }).success).toBe(false)
    expect(adminVariantUpdateSchema.parse({ priceCents: null })).toEqual({ priceCents: null })
  })
})

describe('estoque', () => {
  it('movimentação: tipos manuais apenas, quantidade inteira não nula, motivo obrigatório', () => {
    const ok = { variantId: uuid, type: 'inbound', quantityDelta: 3, reason: 'Recebimento' }
    expect(adminMovementSchema.parse(ok)).toEqual(ok)
    expect(adminMovementSchema.safeParse({ ...ok, type: 'sale' }).success).toBe(false)
    expect(adminMovementSchema.safeParse({ ...ok, quantityDelta: 0 }).success).toBe(false)
    expect(adminMovementSchema.safeParse({ ...ok, quantityDelta: 1.5 }).success).toBe(false)
    expect(adminMovementSchema.safeParse({ ...ok, reason: 'ok' }).success).toBe(false)
  })
  it('chave de idempotência: 16–80 caracteres seguros', () => {
    expect(idempotencyKeySchema.safeParse('a'.repeat(16)).success).toBe(true)
    expect(idempotencyKeySchema.safeParse('curta').success).toBe(false)
    expect(idempotencyKeySchema.safeParse(`${'a'.repeat(20)}/../`).success).toBe(false)
    expect(idempotencyKeySchema.safeParse(undefined).success).toBe(false)
  })
})

describe('coleções e listagem', () => {
  it('coleção exige nome e slug válido', () => {
    expect(
      adminCollectionCreateSchema.safeParse({ name: 'Inverno', slug: 'inverno' }).success,
    ).toBe(true)
    expect(adminCollectionCreateSchema.safeParse({ name: '', slug: 'inverno' }).success).toBe(false)
    expect(adminCollectionCreateSchema.safeParse({ name: 'X', slug: 'Inverno 2026' }).success).toBe(
      false,
    )
  })
  it('listagem: paginação com teto', () => {
    expect(adminProductListQuerySchema.parse({})).toMatchObject({ page: 1, pageSize: 20 })
    expect(adminProductListQuerySchema.safeParse({ pageSize: '1000' }).success).toBe(false)
  })
})
