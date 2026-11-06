import { describe, expect, it } from 'vitest'
import {
  CART_LIMITS,
  addItem,
  acknowledgePrices,
  cartItemCount,
  checkoutAddressSchema,
  checkoutContactSchema,
  emptyCart,
  parseStoredCart,
  quoteRequestSchema,
  removeItem,
  setQuantity,
  type CartItem,
} from '../src/index.js'

const item = (sku: string, quantity = 1, over: Partial<CartItem> = {}): CartItem => ({
  productSlug: 'bolsa-teste',
  sku,
  quantity,
  seenPriceCents: 19990,
  ...over,
})

describe('sacola (navegador)', () => {
  it('adiciona uma bolsa, várias bolsas e soma a mesma cor', () => {
    let s = addItem(emptyCart(), item('BT-PRETA')).state
    s = addItem(s, item('BT-CARAMELO', 2, { productSlug: 'outra-bolsa' })).state
    s = addItem(s, item('BT-PRETA', 2)).state
    expect(s.items).toHaveLength(2)
    expect(s.items.find((i) => i.sku === 'BT-PRETA')!.quantity).toBe(3)
    expect(cartItemCount(s)).toBe(5)
  })

  it('respeita os limites por cor e de cores diferentes', () => {
    const r = addItem(addItem(emptyCart(), item('A1', 8)).state, item('A1', 5))
    expect(r).toMatchObject({ added: 2, outcome: 'limited' })
    expect(r.state.items[0]!.quantity).toBe(CART_LIMITS.maxQuantityPerLine)
    expect(addItem(r.state, item('A1')).outcome).toBe('limited')
    let s = emptyCart()
    for (let i = 0; i < CART_LIMITS.maxLines; i++) s = addItem(s, item(`SKU-${i}`)).state
    expect(addItem(s, item('SKU-EXTRA')).outcome).toBe('full')
  })

  it('altera quantidade (só valores válidos), remove e esvazia', () => {
    let s = addItem(emptyCart(), item('A1', 2)).state
    s = setQuantity(s, 'A1', 4)
    expect(s.items[0]!.quantity).toBe(4)
    for (const bad of [0, -1, 1.5, 11, Number.NaN]) expect(setQuantity(s, 'A1', bad)).toBe(s)
    expect(removeItem(s, 'A1').items).toEqual([])
  })

  it('persistência: lê o que salvou e descarta conteúdo adulterado', () => {
    const s = addItem(emptyCart(), item('A1', 2)).state
    expect(parseStoredCart(JSON.stringify({ ...s, couponCode: ' bem vinda ' }))).toEqual({
      ...s,
      couponCode: 'BEMVINDA',
    })
    for (const bad of [null, '', '{', '[]', '{"version":2,"items":[]}'])
      expect(parseStoredCart(bad)).toEqual(emptyCart())
    const tampered = parseStoredCart(
      JSON.stringify({
        version: 1,
        items: [
          item('A1', 999),
          item('<script>', 1),
          { ...item('A2'), productSlug: '../admin' },
          { ...item('A3'), seenPriceCents: -5 },
          { ...item('A3'), quantity: 2 }, // repetido: soma
          'lixo',
        ],
      }),
    )
    // Preço negativo descartado; o repetido traz um preço válido.
    expect(tampered.items).toEqual([item('A3', 3)])
  })

  it('preço visto só é atualizado quando a pessoa confirma o aviso', () => {
    const s = addItem(emptyCart(), item('A1')).state
    expect(acknowledgePrices(s, { A1: 21990 }).items[0]!.seenPriceCents).toBe(21990)
  })
})

describe('pedido de cotação', () => {
  const ok = { productSlug: 'bolsa-teste', sku: 'BT-PRETA', quantity: 1 }
  it('aceita identificadores e quantidades; normaliza o cupom', () => {
    expect(quoteRequestSchema.parse({ items: [ok], couponCode: ' bem vinda10 ' })).toEqual({
      items: [ok],
      couponCode: 'BEMVINDA10',
    })
  })
  it.each([
    ['quantidade zero', { ...ok, quantity: 0 }],
    ['quantidade negativa', { ...ok, quantity: -2 }],
    ['quantidade fracionada', { ...ok, quantity: 1.5 }],
    ['quantidade exagerada', { ...ok, quantity: 11 }],
    ['quantidade como texto', { ...ok, quantity: '2' }],
    ['preço enviado pelo cliente', { ...ok, unitPriceCents: 1 }],
    ['desconto enviado pelo cliente', { ...ok, discountCents: 999 }],
    ['SKU inválido', { ...ok, sku: "x' OR 1=1" }],
    ['slug inválido', { ...ok, productSlug: '../../etc' }],
  ])('recusa %s', (_l, line) => {
    expect(quoteRequestSchema.safeParse({ items: [line] }).success).toBe(false)
  })
  it('recusa campos extras e sacola grande demais', () => {
    expect(quoteRequestSchema.safeParse({ items: [ok], totalCents: 1 }).success).toBe(false)
    const many = Array.from({ length: 21 }, (_, i) => ({ ...ok, sku: `SKU-${i}` }))
    expect(quoteRequestSchema.safeParse({ items: many }).success).toBe(false)
  })
})

describe('etapas do checkout', () => {
  const contact = { name: 'Maria Teste', email: 'MARIA@Teste.Local ', phone: '(31) 99999-0000' }
  const address = {
    cep: '30130-010',
    street: 'Rua de Teste',
    number: '100',
    complement: '',
    district: 'Centro',
    city: 'Cidade Teste',
    uf: 'mg',
  }
  it('normaliza dados válidos', () => {
    expect(checkoutContactSchema.parse(contact)).toEqual({
      name: 'Maria Teste',
      email: 'maria@teste.local',
      phone: '31999990000',
    })
    expect(checkoutAddressSchema.parse(address)).toMatchObject({
      cep: '30130010',
      uf: 'MG',
      complement: null,
    })
    expect(checkoutAddressSchema.parse({ ...address, number: 's/n' }).number).toBe('s/n')
  })
  it.each([
    ['nome sem sobrenome', { ...contact, name: 'Maria' }],
    ['e-mail inválido', { ...contact, email: 'maria@' }],
    ['telefone sem DDD', { ...contact, phone: '9999-0000' }],
    ['HTML no nome', { ...contact, name: 'Maria <script>' }],
  ])('identificação: recusa %s', (_l, v) => {
    expect(checkoutContactSchema.safeParse(v).success).toBe(false)
  })
  it.each([
    ['CEP curto', { ...address, cep: '3013' }],
    ['CEP repetido', { ...address, cep: '00000000' }],
    ['UF inexistente', { ...address, uf: 'XX' }],
    ['número com texto', { ...address, number: 'cem' }],
    ['bairro vazio', { ...address, district: ' ' }],
  ])('entrega: recusa %s', (_l, v) => {
    expect(checkoutAddressSchema.safeParse(v).success).toBe(false)
  })
})
