import { describe, expect, it } from 'vitest'
import {
  adminBannerCreateSchema,
  adminCampaignCreateSchema,
  adminCouponCreateSchema,
  adminCouponUpdateSchema,
  adminContentPublishSchema,
  adminSettingsSchema,
  evaluateCoupon,
  hasPermission,
  isSafeHref,
  isWithinPeriod,
  normalizeCouponCode,
  parseContentBlocks,
  storeLocalToUtc,
  utcToStoreLocal,
  type CouponContext,
  type CouponRule,
} from '../src/index.js'

describe('permissões comerciais', () => {
  it('MANAGER gerencia marketing; configurações só OWNER; VIEWER só lê', () => {
    expect(hasPermission('MANAGER', 'marketing:write')).toBe(true)
    expect(hasPermission('MANAGER', 'settings:write')).toBe(false)
    expect(hasPermission('MANAGER', 'settings:read')).toBe(true)
    expect(hasPermission('VIEWER', 'marketing:read')).toBe(true)
    expect(hasPermission('VIEWER', 'marketing:write')).toBe(false)
    expect(hasPermission('OWNER', 'settings:write')).toBe(true)
  })
})

describe('fuso horário da loja (America/Sao_Paulo)', () => {
  it('converte horário local ⇄ UTC', () => {
    expect(storeLocalToUtc('2026-12-01T09:00')).toBe('2026-12-01T12:00:00.000Z')
    expect(utcToStoreLocal('2026-12-01T12:00:00.000Z')).toBe('2026-12-01T09:00')
    expect(storeLocalToUtc('2027-01-01T00:00')).toBe('2027-01-01T03:00:00.000Z')
    expect(() => storeLocalToUtc('01/12/2026')).toThrow()
  })
  it('respeita horário de verão de outros fusos (cálculo pelo próprio fuso)', () => {
    expect(storeLocalToUtc('2026-07-01T12:00', 'Europe/London')).toBe('2026-07-01T11:00:00.000Z')
    expect(storeLocalToUtc('2026-01-01T12:00', 'Europe/London')).toBe('2026-01-01T12:00:00.000Z')
  })
  it('vigência: início inclusivo, término exclusivo, limites opcionais', () => {
    const p = { startsAt: '2026-12-01T12:00:00Z', endsAt: '2026-12-02T12:00:00Z' }
    expect(isWithinPeriod(p, new Date('2026-12-01T11:59:59Z'))).toBe(false)
    expect(isWithinPeriod(p, new Date('2026-12-01T12:00:00Z'))).toBe(true)
    expect(isWithinPeriod(p, new Date('2026-12-02T12:00:00Z'))).toBe(false)
    expect(isWithinPeriod({ startsAt: null, endsAt: null })).toBe(true)
  })
})

describe('links seguros', () => {
  it.each([
    '/bolsas',
    '/bolsas?cor=Preto&disponivel=1',
    '/colecoes/verao#topo',
    'https://instagram.com/x',
    'https://loja.com.br:8443/a',
  ])('aceita %s', (u) => expect(isSafeHref(u)).toBe(true))
  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<b>x</b>',
    'vbscript:x',
    '//evil.com',
    '/\\evil.com',
    'http://exemplo.com',
    'https://',
    'https://localhost',
    '/a b',
    '/x"onmouseover=alert(1)',
    'bolsas',
    'https://x.com/<script>',
  ])('recusa %s', (u) => expect(isSafeHref(u)).toBe(false))
})

describe('banners e campanhas', () => {
  const base = { internalName: 'Banner teste', placement: 'home_hero' as const }
  it('período inválido e botão incompleto são recusados', () => {
    expect(
      adminBannerCreateSchema.safeParse({
        ...base,
        startsAt: '2026-12-02T00:00:00Z',
        endsAt: '2026-12-01T00:00:00Z',
      }).success,
    ).toBe(false)
    expect(adminBannerCreateSchema.safeParse({ ...base, ctaLabel: 'Ver' }).success).toBe(false)
    expect(
      adminBannerCreateSchema.safeParse({
        ...base,
        ctaLabel: 'Ver',
        ctaHref: 'javascript:alert(1)',
      }).success,
    ).toBe(false)
    expect(
      adminBannerCreateSchema.safeParse({ ...base, startsAt: '2026-12-01 09:00' }).success,
    ).toBe(false) // sem fuso
    const ok = adminBannerCreateSchema.parse({
      ...base,
      ctaLabel: 'Ver bolsas',
      ctaHref: '/bolsas',
      title: '  ',
    })
    expect(ok).toMatchObject({ priority: 0, title: null })
  })
  it('texto com HTML é aceito como TEXTO (nunca interpretado)', () => {
    const v = adminBannerCreateSchema.parse({ ...base, title: '<img src=x onerror=alert(1)>' })
    expect(v.title).toBe('<img src=x onerror=alert(1)>')
  })
  it('campanha: slug e período', () => {
    expect(
      adminCampaignCreateSchema.safeParse({ name: 'C', slug: 'Lançamento!', title: 'T' }).success,
    ).toBe(false)
    expect(
      adminCampaignCreateSchema.safeParse({
        name: 'C',
        slug: 'c',
        title: 'T',
        startsAt: '2026-12-02T00:00:00-03:00',
        endsAt: '2026-12-02T00:00:00-03:00',
      }).success,
    ).toBe(false)
  })
})

describe('cupons', () => {
  const pct = { code: ' bem vinda10 ', type: 'percent' as const, percentOff: 10 }
  it('normaliza o código', () => {
    expect(normalizeCouponCode(' bem vinda10 ')).toBe('BEMVINDA10')
    expect(adminCouponCreateSchema.parse(pct).code).toBe('BEMVINDA10')
  })
  it.each([
    ['percentual zero', { ...pct, percentOff: 0 }],
    ['percentual acima do limite', { ...pct, percentOff: 95 }],
    ['percentual fracionado', { ...pct, percentOff: 10.5 }],
    ['percentual com valor fixo junto', { ...pct, amountOffCents: 500 }],
    ['fixo sem valor', { code: 'FIX', type: 'fixed' }],
    ['valor negativo', { code: 'FIX', type: 'fixed', amountOffCents: -100 }],
    ['valor fracionado', { code: 'FIX', type: 'fixed', amountOffCents: 10.5 }],
    [
      'desconto maior que a compra mínima',
      { code: 'FIX', type: 'fixed', amountOffCents: 6000, minOrderCents: 5000 },
    ],
    ['limite por cliente maior que o total', { ...pct, maxUses: 1, maxUsesPerCustomer: 3 }],
    ['limite zero', { ...pct, maxUses: 0 }],
    ['código curto', { ...pct, code: 'AB' }],
    ['código com símbolo', { ...pct, code: 'BEM!' }],
    [
      'período invertido',
      { ...pct, startsAt: '2026-12-02T00:00:00Z', endsAt: '2026-12-01T00:00:00Z' },
    ],
  ])('recusa %s', (_l, input) => {
    expect(adminCouponCreateSchema.safeParse(input).success).toBe(false)
  })
  it('edição não permite trocar código nem tipo', () => {
    expect(adminCouponUpdateSchema.safeParse({ code: 'OUTRO' }).success).toBe(false)
    expect(adminCouponUpdateSchema.safeParse({ type: 'fixed' }).success).toBe(false)
  })

  const rule = (p: Partial<CouponRule> = {}): CouponRule => ({
    status: 'active',
    type: 'percent',
    percentOff: 10,
    amountOffCents: null,
    minOrderCents: null,
    maxUses: null,
    maxUsesPerCustomer: null,
    combinable: false,
    startsAt: null,
    endsAt: null,
    productIds: [],
    collectionIds: [],
    ...p,
  })
  const lines = [
    { productId: 'p1', collectionIds: ['c1'], unitPriceCents: 19990, quantity: 1 },
    { productId: 'p2', collectionIds: [], unitPriceCents: 10005, quantity: 2 },
  ]
  const now = new Date('2026-12-01T12:00:00Z')

  it('percentual arredonda para baixo; fixo limitado ao subtotal elegível', () => {
    expect(evaluateCoupon(rule(), { now, lines })).toEqual({
      ok: true,
      discountCents: 4000,
      eligibleSubtotalCents: 40000,
      subtotalCents: 40000,
    })
    expect(evaluateCoupon(rule({ percentOff: 15 }), { now, lines: [lines[1]!] })).toMatchObject({
      discountCents: 3001,
    }) // 20010*0,15=3001,5
    expect(
      evaluateCoupon(rule({ type: 'fixed', percentOff: null, amountOffCents: 50000 }), {
        now,
        lines,
      }),
    ).toMatchObject({ discountCents: 40000 })
  })
  it('restrição por bolsa ou coleção', () => {
    expect(evaluateCoupon(rule({ collectionIds: ['c1'] }), { now, lines })).toMatchObject({
      eligibleSubtotalCents: 19990,
      discountCents: 1999,
    })
    expect(evaluateCoupon(rule({ productIds: ['p2'] }), { now, lines })).toMatchObject({
      eligibleSubtotalCents: 20010,
    })
    expect(evaluateCoupon(rule({ productIds: ['outra'] }), { now, lines })).toEqual({
      ok: false,
      reason: 'not_eligible',
    })
  })
  it.each([
    ['inativo', rule({ status: 'inactive' }), {}, 'inactive'],
    ['ainda não começou', rule({ startsAt: '2026-12-02T00:00:00Z' }), {}, 'not_started'],
    ['vencido (término exclusivo)', rule({ endsAt: '2026-12-01T12:00:00Z' }), {}, 'expired'],
    ['compra mínima', rule({ minOrderCents: 50000 }), {}, 'min_order'],
    ['limite total atingido', rule({ maxUses: 10 }), { usesSoFar: 10 }, 'usage_limit'],
    [
      'limite por cliente atingido',
      rule({ maxUsesPerCustomer: 1 }),
      { customerUsesSoFar: 1 },
      'customer_limit',
    ],
    ['não combinável', rule(), { hasOtherPromotion: true }, 'not_combinable'],
    ['carrinho vazio', rule(), { lines: [] }, 'empty'],
  ] as const)('recusa: %s', (_l, r, extra, reason) => {
    const ctx: CouponContext = { now, lines, ...(extra as Partial<CouponContext>) }
    expect(evaluateCoupon(r, ctx)).toEqual({ ok: false, reason })
  })
  it('combinável aceita outra promoção; limite ainda não atingido passa', () => {
    expect(
      evaluateCoupon(rule({ combinable: true, maxUses: 10 }), {
        now,
        lines,
        hasOtherPromotion: true,
        usesSoFar: 9,
      }).ok,
    ).toBe(true)
  })
  it('recusa preços inválidos (nunca confia em valores do cliente)', () => {
    expect(() =>
      evaluateCoupon(rule(), {
        now,
        lines: [{ productId: 'p', collectionIds: [], unitPriceCents: 10.5, quantity: 1 }],
      }),
    ).toThrow()
  })
})

describe('configurações', () => {
  it('normaliza contatos e exige texto para ativar aviso', () => {
    const v = adminSettingsSchema.parse({
      publicStoreName: 'Dona Linna',
      publicEmail: ' Contato@Loja.com ',
      publicWhatsapp: '+55 (11) 99999-0000',
      publicInstagram: 'https://instagram.com/dona.linna/',
      publicTagline: '',
    })
    expect(v).toMatchObject({
      publicEmail: 'contato@loja.com',
      publicWhatsapp: '5511999990000',
      publicInstagram: 'dona.linna',
      publicTagline: null,
    })
    expect(
      adminSettingsSchema.safeParse({ publicStoreName: 'X', announcementActive: true }).success,
    ).toBe(false)
    expect(
      adminSettingsSchema.safeParse({ publicStoreName: 'X', publicWhatsapp: '123' }).success,
    ).toBe(false)
    expect(
      adminSettingsSchema.safeParse({ publicStoreName: 'X', mercadoPagoToken: 'abc' }).success,
    ).toBe(false) // sem campos de segredo
  })
})

describe('conteúdo institucional', () => {
  it('blocos de texto: título, lista e parágrafos; HTML vira texto', () => {
    expect(
      parseContentBlocks(
        '## Prazo\nAté 7 dias.\n\n- item 1\n- item 2\n\n<script>alert(1)</script>',
      ),
    ).toEqual([
      { type: 'h2', text: 'Prazo' },
      { type: 'p', text: 'Até 7 dias.' },
      { type: 'ul', items: ['item 1', 'item 2'] },
      { type: 'p', text: '<script>alert(1)</script>' },
    ])
    expect(parseContentBlocks('')).toEqual([])
  })
  it('publicação exige confirmação explícita de aprovação', () => {
    expect(adminContentPublishSchema.safeParse({}).success).toBe(false)
    expect(adminContentPublishSchema.safeParse({ approvalConfirmed: false }).success).toBe(false)
    expect(adminContentPublishSchema.safeParse({ approvalConfirmed: true }).success).toBe(true)
  })
})
