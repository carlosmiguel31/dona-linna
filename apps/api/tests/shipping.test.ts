import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TtlCache } from '../src/modules/shipping/cache.js'
import {
  CALCULATE_PATH,
  MELHOR_ENVIO_HOSTS,
  ShippingProviderError,
  createCallLimiter,
  createMelhorEnvioClient,
  moneyToCents,
  normalizeServices,
} from '../src/modules/shipping/melhor-envio.js'
import {
  buildPackages,
  centsToReais,
  gToKg,
  mmToCm,
  type PackItem,
} from '../src/modules/shipping/packaging.js'
import {
  itemsHash,
  packHash,
  signSelection,
  verifySelection,
  type SelectionContext,
} from '../src/modules/shipping/selection.js'
import { createTokenStore, jwtExpiry } from '../src/modules/shipping/token-store.js'

/** JWT de TESTE montado em tempo de execução (sem assinatura válida; só "exp"). */
const fakeJwt = (expSeconds: number, sub = 'teste') =>
  [
    Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url'),
    Buffer.from(JSON.stringify({ sub, exp: expSeconds })).toString('base64url'),
    'assinatura-de-teste',
  ].join('.')

const bag = (over: Partial<PackItem> = {}): PackItem => ({
  sku: 'TST-PRETO',
  quantity: 1,
  weightG: 850,
  heightMm: 251,
  widthMm: 120,
  lengthMm: 320,
  unitPriceCents: 28990,
  ...over,
})

describe('conversões', () => {
  it('mm → cm sempre para cima; g → kg exato; centavos → reais', () => {
    expect(mmToCm(250)).toBe(25)
    expect(mmToCm(251)).toBe(26) // nunca declara medida menor
    expect(mmToCm(1)).toBe(1)
    expect(gToKg(850)).toBe(0.85)
    expect(gToKg(1)).toBe(0.001)
    expect(gToKg(30000)).toBe(30)
    expect(centsToReais(28990)).toBe(289.9)
    expect(centsToReais(1)).toBe(0.01)
  })

  it('valores do provedor viram centavos sem ponto flutuante', () => {
    expect(moneyToCents('15.47')).toBe(1547)
    expect(moneyToCents('15.4')).toBe(1540)
    expect(moneyToCents('15')).toBe(1500)
    expect(moneyToCents('15,47')).toBe(1547)
    expect(moneyToCents(15.47)).toBe(1547)
    expect(moneyToCents(0.1 + 0.2)).toBe(30)
    for (const bad of ['-1', 'abc', '1.234', '', 'NaN', Number.NaN, Number.POSITIVE_INFINITY])
      expect(moneyToCents(bad)).toBeNull()
  })
})

describe('embalagem', () => {
  it('1 bolsa: um volume com as medidas da bolsa embalada e valor declarado do servidor', () => {
    const r = buildPackages([bag()], 'single_unit_only')
    expect(r).toEqual({
      ok: true,
      volumes: 1,
      insuranceCents: 28990,
      products: [
        {
          id: 'TST-PRETO',
          height: 26,
          width: 12,
          length: 32,
          weight: 0.85,
          insurance_value: 289.9,
          quantity: 1,
        },
      ],
    })
  })

  it('padrão seguro: mais de 1 bolsa bloqueia a cotação (sem somar medidas)', () => {
    for (const items of [[bag({ quantity: 2 })], [bag(), bag({ sku: 'TST-NUDE' })]]) {
      const r = buildPackages(items, 'single_unit_only')
      expect(r).toMatchObject({ ok: false, reason: 'packaging_unavailable' })
    }
  })

  it('um volume por unidade: quantidades múltiplas mantêm as medidas unitárias; limite de volumes', () => {
    const r = buildPackages(
      [bag({ quantity: 2 }), bag({ sku: 'A-1', weightG: 400 })],
      'one_volume_per_unit',
    )
    expect(r.ok && r.volumes).toBe(3)
    expect(r.ok && r.products.map((p) => [p.id, p.quantity, p.height, p.weight])).toEqual([
      ['A-1', 1, 26, 0.4], // ordem estável por SKU
      ['TST-PRETO', 2, 26, 0.85],
    ])
    expect(r.ok && r.insuranceCents).toBe(28990 * 3)
    expect(buildPackages([bag({ quantity: 6 })], 'one_volume_per_unit')).toMatchObject({
      ok: false,
      reason: 'packaging_unavailable',
    })
  })

  it.each([
    ['peso zero', bag({ weightG: 0 })],
    ['peso acima do limite', bag({ weightG: 30_001 })],
    ['dimensão ausente', bag({ heightMm: 0 })],
    ['dimensão fracionada', bag({ widthMm: 12.5 })],
    ['dimensão absurda', bag({ lengthMm: 5000 })],
    ['preço inválido', bag({ unitPriceCents: 0 })],
  ])('recusa %s', (_l, item) => {
    expect(buildPackages([item], 'single_unit_only')).toMatchObject({
      ok: false,
      reason: 'invalid_dimensions',
    })
  })
})

describe('resposta do Melhor Envio', () => {
  const opts = { allowedServices: [], expectedVolumes: 1, strategy: 'single_unit_only' as const }
  const svc = (over: Record<string, unknown> = {}) => ({
    id: 1,
    name: 'PAC',
    price: '30.00',
    custom_price: '27.50',
    delivery_time: 7,
    custom_delivery_time: 8,
    delivery_range: { min: 6, max: 7 },
    custom_delivery_range: { min: 7, max: 8 },
    packages: [{}],
    company: { id: 1, name: 'Correios' },
    ...over,
  })

  it('usa custom_price e custom_delivery_range; ordena por preço, prazo e id', () => {
    const r = normalizeServices(
      [
        svc({
          id: 2,
          name: 'SEDEX',
          custom_price: '45.10',
          custom_delivery_range: { min: 2, max: 3 },
        }),
        svc(),
        svc({
          id: 3,
          name: '.Package',
          company: { name: 'Jadlog' },
          custom_price: 27.5,
          custom_delivery_range: { min: 5, max: 6 },
        }),
      ],
      opts,
    )
    expect(
      r.options.map((o) => [
        o.serviceId,
        o.carrier,
        o.priceCents,
        o.deliveryDaysMin,
        o.deliveryDaysMax,
      ]),
    ).toEqual([
      ['3', 'Jadlog', 2750, 5, 6],
      ['1', 'Correios', 2750, 7, 8],
      ['2', 'Correios', 4510, 2, 3],
    ])
    expect(r.options.every((o) => o.simulated === false)).toBe(true)
  })

  it('sem custom_*: usa price e delivery_time', () => {
    const r = normalizeServices(
      [
        svc({
          custom_price: undefined,
          custom_delivery_range: undefined,
          delivery_range: undefined,
          custom_delivery_time: undefined,
        }),
      ],
      opts,
    )
    expect(r.options[0]).toMatchObject({ priceCents: 3000, deliveryDaysMin: 7, deliveryDaysMax: 7 })
  })

  it('serviço com erro, malformado ou sem dados é descartado (nada é inventado)', () => {
    const r = normalizeServices(
      [
        svc({ id: 1, error: 'Serviço indisponível para o trecho.' }),
        svc({ id: 2, custom_price: 'grátis' }),
        svc({ id: 3, custom_price: '0.00' }),
        svc({ id: 4, custom_delivery_range: { min: 9, max: 2 } }),
        svc({ id: 5, company: undefined }),
        svc({ id: 'x; drop', name: 'Ataque' }),
        'lixo',
        null,
      ],
      opts,
    )
    expect(r.options).toEqual([])
    expect(r.unavailableServices).toBe(8)
  })

  it('resposta vazia = nenhuma modalidade; resposta que não é lista = inválida', () => {
    expect(normalizeServices([], opts).options).toEqual([])
    for (const bad of [{}, 'texto', null, { data: [] }])
      expect(() => normalizeServices(bad, opts)).toThrow(ShippingProviderError)
  })

  it('serviços permitidos filtram a lista; volume juntado é descartado em "um volume por unidade"', () => {
    expect(
      normalizeServices([svc(), svc({ id: 2 })], { ...opts, allowedServices: ['2'] }).options.map(
        (o) => o.serviceId,
      ),
    ).toEqual(['2'])
    const r = normalizeServices([svc({ packages: [{}] }), svc({ id: 2, packages: [{}, {}] })], {
      allowedServices: [],
      expectedVolumes: 2,
      strategy: 'one_volume_per_unit',
    })
    expect(r.options.map((o) => o.serviceId)).toEqual(['2'])
  })
})

describe('cliente HTTP do Melhor Envio', () => {
  const products = buildPackages([bag()], 'single_unit_only')
  const input = {
    fromCep: '01001000',
    toCep: '30130010',
    products: products.ok ? products.products : [],
    expectedVolumes: 1,
    strategy: 'single_unit_only' as const,
  }
  const okBody = [
    {
      id: 1,
      name: 'PAC',
      custom_price: '27.50',
      custom_delivery_range: { min: 7, max: 8 },
      company: { name: 'Correios' },
    },
  ]
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    })
  const tokens = (
    over: Partial<{ get: () => Promise<string | null>; unauth: () => Promise<boolean> }> = {},
  ) => ({
    getAccessToken: over.get ?? (async () => 'token-de-teste'),
    onUnauthorized: over.unauth ?? (async () => false),
  })
  const make = (fetchImpl: typeof fetch, t = tokens(), extra = {}) => {
    const sleep = vi.fn(async () => undefined)
    const log = { warn: vi.fn(), error: vi.fn() }
    const client = createMelhorEnvioClient({
      env: 'sandbox',
      tokens: t as never,
      userAgent: 'Dona Linna Loja (tecnico@teste.local)',
      timeoutMs: 1000,
      allowedServices: [],
      maxCallsPerMinute: 100,
      fetchImpl,
      sleep,
      log,
      ...extra,
    })
    return { client, sleep, log }
  }

  it('chama só o host oficial fixo, com cabeçalhos exigidos e corpo em cm/kg/reais', async () => {
    const calls: [string, RequestInit][] = []
    const { client } = make(async (url, init) => {
      calls.push([String(url), init!])
      return json(200, okBody)
    })
    const r = await client.calculate(input)
    expect(r.options).toHaveLength(1)
    const [url, init] = calls[0]!
    expect(url).toBe(`${MELHOR_ENVIO_HOSTS.sandbox}${CALCULATE_PATH}`)
    expect(url.startsWith('https://')).toBe(true)
    expect(init.method).toBe('POST')
    expect(init.redirect).toBe('error')
    expect(init.headers).toMatchObject({
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: 'Bearer token-de-teste',
      'user-agent': 'Dona Linna Loja (tecnico@teste.local)',
    })
    expect(JSON.parse(String(init.body))).toEqual({
      from: { postal_code: '01001000' },
      to: { postal_code: '30130010' },
      products: [
        {
          id: 'TST-PRETO',
          height: 26,
          width: 12,
          length: 32,
          weight: 0.85,
          insurance_value: 289.9,
          quantity: 1,
        },
      ],
      options: { receipt: false, own_hand: false },
    })
  })

  it('serviços configurados vão no pedido', async () => {
    let body: Record<string, unknown> = {}
    const { client } = make(
      async (_u, init) => {
        body = JSON.parse(String(init!.body))
        return json(200, okBody)
      },
      tokens(),
      { allowedServices: ['1', '2'] },
    )
    await client.calculate(input)
    expect(body.services).toBe('1,2')
  })

  it('sem token: não chama o provedor', async () => {
    const f = vi.fn()
    const { client } = make(f as never, tokens({ get: async () => null }))
    await expect(client.calculate(input)).rejects.toMatchObject({ kind: 'not_configured' })
    expect(f).not.toHaveBeenCalled()
  })

  it('timeout: uma nova tentativa com espera; persiste → erro "timeout" (sem retry indiscriminado)', async () => {
    const f = vi.fn(async () => {
      throw Object.assign(new Error('t'), { name: 'TimeoutError' })
    })
    const { client, sleep } = make(f as never)
    await expect(client.calculate(input)).rejects.toMatchObject({ kind: 'timeout' })
    expect(f).toHaveBeenCalledTimes(2)
    expect(sleep).toHaveBeenCalledTimes(1)
  })

  it('5xx passageiro: repete uma vez e aceita a segunda resposta', async () => {
    const f = vi.fn().mockResolvedValueOnce(json(503, {})).mockResolvedValueOnce(json(200, okBody))
    const { client } = make(f as never)
    expect((await client.calculate(input)).options).toHaveLength(1)
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('429: respeita Retry-After (limitado) e desiste na segunda', async () => {
    const f = vi.fn(async () => json(429, {}, { 'retry-after': '30' }))
    const { client, sleep } = make(f as never)
    await expect(client.calculate(input)).rejects.toMatchObject({ kind: 'rate_limited' })
    expect(f).toHaveBeenCalledTimes(2)
    expect(sleep).toHaveBeenCalledWith(2000)
  })

  it('401: renova o token uma vez e repete; sem renovação → erro de autorização', async () => {
    let n = 0
    const f = vi.fn(async (_u: unknown, init: RequestInit) => {
      n++
      return (init.headers as Record<string, string>).authorization === 'Bearer novo'
        ? json(200, okBody)
        : json(401, {})
    })
    let token = 'velho'
    const { client } = make(
      f as never,
      tokens({ get: async () => token, unauth: async () => ((token = 'novo'), true) }),
    )
    expect((await client.calculate(input)).options).toHaveLength(1)
    expect(n).toBe(2)

    const g = vi.fn(async () => json(401, { message: 'Unauthenticated.' }))
    const { client: c2, log } = make(g as never)
    await expect(c2.calculate(input)).rejects.toMatchObject({ kind: 'auth' })
    expect(g).toHaveBeenCalledTimes(1)
    // O log nunca leva o token.
    expect(JSON.stringify(log.error.mock.calls)).not.toContain('token-de-teste')
  })

  it('JSON inválido ou estrutura inesperada → resposta inválida; 422 → sem cobertura', async () => {
    await expect(
      make(async () => json(200, '<html>')).client.calculate(input),
    ).rejects.toMatchObject({ kind: 'invalid_response' })
    await expect(
      make(async () => json(200, { services: [] })).client.calculate(input),
    ).rejects.toMatchObject({ kind: 'invalid_response' })
    const r = await make(async () =>
      json(422, { message: 'The given data was invalid.' }),
    ).client.calculate(input)
    expect(r).toMatchObject({ options: [], noCoverage: true })
  })

  it('teto local de chamadas por minuto protege a cota da conta', async () => {
    let t = 0
    const allow = createCallLimiter(2, () => t)
    expect([allow(), allow(), allow()]).toEqual([true, true, false])
    t = 60_001
    expect(allow()).toBe(true)
    const f = vi.fn(async () => json(200, okBody))
    const { client } = make(f as never, tokens(), { maxCallsPerMinute: 1 })
    await client.calculate(input)
    await expect(client.calculate(input)).rejects.toMatchObject({ kind: 'rate_limited' })
    expect(f).toHaveBeenCalledTimes(1)
  })
})

describe('tokens do Melhor Envio', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'dl-me-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })
  const now = new Date('2026-11-06T12:00:00Z')
  const sec = (d: Date) => Math.floor(d.getTime() / 1000)
  const store = (file: string, over: Record<string, unknown> = {}) =>
    createTokenStore({
      file,
      host: MELHOR_ENVIO_HOSTS.sandbox,
      userAgent: 'Dona Linna Loja (tecnico@teste.local)',
      timeoutMs: 1000,
      now: () => now,
      ...over,
    })

  it('lê a validade do JWT', () => {
    expect(jwtExpiry(fakeJwt(1_800_000_000))?.toISOString()).toBe('2027-01-15T08:00:00.000Z')
    expect(jwtExpiry('nao-e-jwt')).toBeNull()
  })

  it('sem arquivo: usa a variável; nenhum token → null; vencido sem renovação → null', async () => {
    expect(await store(join(dir, 'x.json')).getAccessToken()).toBeNull()
    const valid = fakeJwt(sec(now) + 20 * 86400)
    expect(await store(join(dir, 'x.json'), { envToken: valid }).getAccessToken()).toBe(valid)
    const expired = fakeJwt(sec(now) - 10)
    expect(await store(join(dir, 'x.json'), { envToken: expired }).getAccessToken()).toBeNull()
  })

  it('perto de vencer: renova uma única vez (requisições simultâneas), grava o arquivo protegido', async () => {
    const file = join(dir, 'me.json')
    const old = fakeJwt(sec(now) + 86400) // vence em 1 dia (< 3 dias de margem)
    await writeFile(file, JSON.stringify({ access_token: old, refresh_token: 'refresh-de-teste' }))
    const fresh = fakeJwt(sec(now) + 30 * 86400, 'novo')
    const f = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe('https://sandbox.melhorenvio.com.br/oauth/token')
      expect(JSON.parse(String(init.body))).toEqual({
        grant_type: 'refresh_token',
        client_id: 123,
        client_secret: 'segredo-de-teste',
        refresh_token: 'refresh-de-teste',
      })
      return new Response(
        JSON.stringify({ access_token: fresh, refresh_token: 'refresh-novo', expires_in: 2592000 }),
        { status: 200 },
      )
    })
    const s = store(file, { clientId: '123', clientSecret: 'segredo-de-teste', fetchImpl: f })
    const got = await Promise.all([s.getAccessToken(), s.getAccessToken(), s.getAccessToken()])
    expect(got).toEqual([fresh, fresh, fresh])
    expect(f).toHaveBeenCalledTimes(1)
    const saved = JSON.parse(await readFile(file, 'utf8'))
    expect(saved).toMatchObject({ access_token: fresh, refresh_token: 'refresh-novo' })
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600)
    expect(await s.status()).toMatchObject({ source: 'file', refreshable: true })
    expect(JSON.stringify(await s.status())).not.toContain(fresh)
  })

  it('renovação recusada: mantém o token atual enquanto válido; status nunca expõe tokens', async () => {
    const file = join(dir, 'me.json')
    const cur = fakeJwt(sec(now) + 86400)
    await writeFile(file, JSON.stringify({ access_token: cur, refresh_token: 'r' }))
    const s = store(file, {
      clientId: '1',
      clientSecret: 's',
      fetchImpl: async () => new Response('{}', { status: 401 }),
    })
    expect(await s.getAccessToken()).toBe(cur)
    expect(await s.onUnauthorized()).toBe(false)
  })
})

describe('vale de seleção de frete', () => {
  const secret = 'segredo-de-teste-com-mais-de-32-caracteres'
  const ctx: SelectionContext = {
    env: 'sandbox',
    originCep: '01001000',
    destCep: '30130010',
    itemsHash: itemsHash([{ productSlug: 'agata', sku: 'A-1', quantity: 1 }]),
    packHash: packHash({ products: [{ id: 'A-1', height: 26 }] }),
  }
  const option = {
    serviceId: '1',
    carrier: 'Correios',
    serviceName: 'PAC',
    priceCents: 2750,
    deliveryDaysMin: 7,
    deliveryDaysMax: 8,
    simulated: false,
  }
  const now = new Date('2026-11-06T12:00:00Z')
  const exp = new Date(now.getTime() + 15 * 60_000)

  it('vale íntegro devolve a modalidade assinada', () => {
    const t = signSelection(secret, ctx, option, exp)
    expect(verifySelection(secret, t, ctx, now)).toEqual({ ok: true, option, expiresAt: exp })
  })

  it('a ordem dos itens não muda o hash; quantidade muda', () => {
    const a = itemsHash([
      { productSlug: 'a', sku: 'A', quantity: 1 },
      { productSlug: 'b', sku: 'B', quantity: 1 },
    ])
    const b = itemsHash([
      { productSlug: 'b', sku: 'B', quantity: 1 },
      { productSlug: 'a', sku: 'A', quantity: 1 },
    ])
    expect(a).toBe(b)
    expect(itemsHash([{ productSlug: 'a', sku: 'A', quantity: 2 }])).not.toBe(
      itemsHash([{ productSlug: 'a', sku: 'A', quantity: 1 }]),
    )
  })

  it('preço alterado, assinatura trocada ou segredo errado → adulterado', () => {
    const t = signSelection(secret, ctx, option, exp)
    const [body, sig] = t.split('.')
    const payload = JSON.parse(Buffer.from(body!, 'base64url').toString())
    const forged = `${Buffer.from(JSON.stringify({ ...payload, p: 1 })).toString('base64url')}.${sig}`
    for (const bad of [forged, `${body}.x${sig}`, `${body}`, `${t}.extra`, 'lixo'])
      expect(verifySelection(secret, bad, ctx, now)).toEqual({ ok: false, reason: 'tampered' })
    expect(verifySelection('outro-segredo-com-mais-de-32-caracteres!', t, ctx, now)).toEqual({
      ok: false,
      reason: 'tampered',
    })
    expect(verifySelection(secret, t, { ...ctx, env: 'production' }, now)).toEqual({
      ok: false,
      reason: 'tampered',
    })
  })

  it('vencido, CEP diferente, itens/medidas/preços diferentes e origem diferente invalidam', () => {
    const t = signSelection(secret, ctx, option, exp)
    expect(verifySelection(secret, t, ctx, new Date(exp.getTime()))).toEqual({
      ok: false,
      reason: 'expired',
    })
    expect(verifySelection(secret, t, { ...ctx, destCep: '01001000' }, now)).toEqual({
      ok: false,
      reason: 'cep_changed',
    })
    expect(verifySelection(secret, t, { ...ctx, itemsHash: 'x' }, now)).toEqual({
      ok: false,
      reason: 'items_changed',
    })
    expect(verifySelection(secret, t, { ...ctx, packHash: 'x' }, now)).toEqual({
      ok: false,
      reason: 'items_changed',
    })
    expect(verifySelection(secret, t, { ...ctx, originCep: '20000000' }, now)).toEqual({
      ok: false,
      reason: 'origin_changed',
    })
  })

  it('o vale não carrega dados pessoais (só CEPs e hashes)', () => {
    const t = signSelection(secret, ctx, option, exp)
    const payload = JSON.parse(Buffer.from(t.split('.')[0]!, 'base64url').toString())
    expect(Object.keys(payload).sort()).toEqual([
      'car',
      'd',
      'dmax',
      'dmin',
      'env',
      'exp',
      'ih',
      'o',
      'p',
      'ph',
      'sid',
      'sim',
      'svc',
      'v',
    ])
  })
})

describe('cache de cotações', () => {
  it('expira, nunca devolve vencido, descarta o mais antigo e limpa', () => {
    let t = 0
    const c = new TtlCache<string>(1000, 2, () => t)
    c.set('a', 'A')
    t = 500
    expect(c.get('a')?.value).toBe('A')
    t = 1000
    expect(c.get('a')).toBeNull()
    c.set('a', 'A')
    c.set('b', 'B')
    c.set('c', 'C')
    expect(c.size).toBe(2)
    expect(c.get('a')).toBeNull()
    c.clear()
    expect(c.size).toBe(0)
  })
})
