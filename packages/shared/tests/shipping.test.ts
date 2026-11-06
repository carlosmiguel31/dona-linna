import { describe, expect, it } from 'vitest'
import {
  deliveryLabel,
  isValidCep,
  maskCep,
  normalizeCep,
  quoteRequestSchema,
  shippingQuoteRequestSchema,
} from '../src/index.js'

describe('CEP', () => {
  it('normaliza, valida e mascara', () => {
    expect(normalizeCep(' 30.130-010 ')).toBe('30130010')
    expect(isValidCep('30130-010')).toBe(true)
    for (const bad of ['3013001', '301300100', '00000000', '11111-111', 'abcdefgh', ''])
      expect(isValidCep(bad)).toBe(false)
    expect(maskCep('3')).toBe('3')
    expect(maskCep('301300')).toBe('30130-0')
    expect(maskCep('30130010999')).toBe('30130-010')
  })

  it('prazo sem prometer data nem dias úteis', () => {
    expect(deliveryLabel(1, 1)).toBe('1 dia após a postagem')
    expect(deliveryLabel(4, 4)).toBe('4 dias após a postagem')
    expect(deliveryLabel(3, 6)).toBe('3 a 6 dias após a postagem')
  })
})

describe('pedido de cotação de frete', () => {
  const item = { productSlug: 'bolsa-teste', sku: 'BT-PRETA', quantity: 1 }
  it('aceita só CEP e itens; normaliza o CEP', () => {
    expect(shippingQuoteRequestSchema.parse({ cep: '30130-010', items: [item] })).toEqual({
      cep: '30130010',
      items: [item],
    })
  })
  it.each([
    ['CEP inválido', { cep: '123', items: [item] }],
    ['CEP repetido', { cep: '00000-000', items: [item] }],
    ['sacola vazia', { cep: '30130010', items: [] }],
    ['peso enviado pelo cliente', { cep: '30130010', items: [{ ...item, weightG: 1 }] }],
    ['dimensão enviada pelo cliente', { cep: '30130010', items: [{ ...item, heightMm: 1 }] }],
    ['valor declarado do cliente', { cep: '30130010', items: [item], insuranceCents: 1 }],
    ['CEP de origem do cliente', { cep: '30130010', items: [item], originCep: '01001000' }],
    ['serviço forçado', { cep: '30130010', items: [item], services: '1,2' }],
  ])('recusa %s', (_l, body) => {
    expect(shippingQuoteRequestSchema.safeParse(body).success).toBe(false)
  })
  it('a cotação da sacola aceita só CEP + vale; preço de frete do cliente é recusado', () => {
    const ok = { items: [item], shipping: { cep: '30130010', selectionToken: 'x'.repeat(40) } }
    expect(quoteRequestSchema.safeParse(ok).success).toBe(true)
    expect(
      quoteRequestSchema.safeParse({ ...ok, shipping: { ...ok.shipping, priceCents: 1 } }).success,
    ).toBe(false)
    expect(quoteRequestSchema.safeParse({ ...ok, shippingCents: 0 }).success).toBe(false)
  })
})
