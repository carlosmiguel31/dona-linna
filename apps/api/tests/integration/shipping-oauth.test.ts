import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MELHOR_ENVIO_CALLBACK_PATH } from '../../src/config/env.js'
import { hashPassword } from '../../src/modules/auth/crypto.js'
import { PASSWORDS, authed, loginOk, seedAdmins, testApp, type Auth } from './auth-helpers.js'
import { createProduct, createVariant } from './factories.js'
import { openTestDb, resetData } from './test-db.js'

/**
 * Rodada 05.1 — conexão OAuth com o Melhor Envio, contra PostgreSQL real (*_test).
 * O Melhor Envio é SIMULADO por um fetch determinístico: isto NÃO é homologação no Sandbox.
 * Todos os "segredos" abaixo são valores de teste montados em tempo de execução.
 */
const db = openTestDb()
const prisma = db.prisma
const CLIENT_SECRET = `segredo-do-app-de-teste-${Math.random().toString(36).slice(2)}`
const REDIRECT = `https://tunel-de-teste.exemplo${MELHOR_ENVIO_CALLBACK_PATH}`
const RETURN = 'http://localhost:5173/#/configuracoes'
const tok = (label: string) =>
  `teste-${label}-${Math.random().toString(36).slice(2)}${'x'.repeat(30)}`

let dir: string
let tokenFile: string
let calls: { url: string; body: Record<string, unknown>; headers: Record<string, string> }[]
let logs: string[]
let tokenReply: () => Response
let newTokens: { access: string; refresh: string }
let app: FastifyInstance

const services = [
  {
    id: 1,
    name: 'PAC',
    custom_price: '27.50',
    custom_delivery_range: { min: 7, max: 8 },
    packages: [{}],
    company: { name: 'Correios' },
  },
]
const shippingFetch = (async (url: string, init: RequestInit) => {
  calls.push({
    url: String(url),
    body: JSON.parse(String(init.body)),
    headers: init.headers as Record<string, string>,
  })
  if (String(url).endsWith('/oauth/token')) return tokenReply()
  return new Response(JSON.stringify(services), { status: 200 })
}) as unknown as typeof fetch

const env = (extra: Record<string, string> = {}) => ({
  MELHOR_ENVIO_ENV: 'sandbox',
  MELHOR_ENVIO_TOKEN_FILE: tokenFile,
  MELHOR_ENVIO_CLIENT_ID: '4321',
  MELHOR_ENVIO_CLIENT_SECRET: CLIENT_SECRET,
  MELHOR_ENVIO_REDIRECT_URI: REDIRECT,
  MELHOR_ENVIO_ADMIN_RETURN_URL: RETURN,
  MELHOR_ENVIO_CONTACT_EMAIL: 'tecnico@teste.local',
  SHIPPING_ORIGIN_CEP: '01001000',
  SHIPPING_QUOTE_SECRET: 'segredo-de-frete-de-teste-com-mais-de-32-caracteres',
  SHIPPING_QUOTE_RATE_LIMIT_PER_MINUTE: '1000',
  MELHOR_ENVIO_OAUTH_CALLBACK_RATE_LIMIT_PER_MINUTE: '1000',
  ...extra,
})
const makeApp = (extra: Record<string, string> = {}) =>
  testApp(
    db,
    env(extra),
    { write: (l) => void logs.push(l) },
    {
      shippingFetch,
      shippingSleep: async () => undefined,
    },
  )

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dl-oauth-int-'))
  tokenFile = join(dir, '.secrets', 'melhor-envio.json')
  calls = []
  logs = []
  newTokens = { access: tok('access'), refresh: tok('refresh') }
  tokenReply = () =>
    new Response(
      JSON.stringify({
        token_type: 'Bearer',
        expires_in: 2592000,
        access_token: newTokens.access,
        refresh_token: newTokens.refresh,
      }),
      { status: 200 },
    )
  await resetData(db)
  await seedAdmins(db)
  app = await makeApp()
})
afterEach(async () => {
  vi.useRealTimers()
  await app.close()
  await rm(dir, { recursive: true, force: true })
})
afterAll(async () => {
  await db.close()
})

const owner = () => loginOk(app, 'owner@teste.local', PASSWORDS.owner)
async function start(a: Auth) {
  const res = await authed(app, a, 'POST', '/v1/admin/shipping/oauth/start')
  expect(res.statusCode, res.body).toBe(200)
  const url = new URL(res.json().data.authorizeUrl as string)
  return { res, url, state: url.searchParams.get('state')! }
}
const callback = (q: Record<string, string>) =>
  app.inject({ method: 'GET', url: `${MELHOR_ENVIO_CALLBACK_PATH}?${new URLSearchParams(q)}` })
const oauthAudits = async () =>
  (await prisma.adminAuditLog.findMany({ orderBy: { createdAt: 'asc' } })).filter(
    (r) => (r.metadata as Record<string, unknown>).area === 'melhor_envio_oauth',
  )

describe('início da autorização', () => {
  it('OWNER recebe a URL oficial com os parâmetros exigidos e só o escopo de cotação', async () => {
    const { res, url, state } = await start(await owner())
    expect(url.origin + url.pathname).toBe('https://sandbox.melhorenvio.com.br/oauth/authorize')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: '4321',
      redirect_uri: REDIRECT,
      response_type: 'code',
      state,
      scope: 'shipping-calculate',
    })
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body).not.toContain(CLIENT_SECRET)
    const a = await oauthAudits()
    expect(a).toHaveLength(1)
    expect(a[0]).toMatchObject({ event: 'settings_updated', result: 'success' })
    expect(JSON.stringify(a[0]!.metadata)).not.toContain(state)
    expect(calls).toHaveLength(0) // nenhuma chamada ao provedor no início
  })

  it('VIEWER e MANAGER são recusados (403)', async () => {
    for (const [email, pw] of [
      ['viewer@teste.local', PASSWORDS.viewer],
      ['manager@teste.local', PASSWORDS.manager],
    ] as const) {
      const a = await loginOk(app, email, pw)
      const res = await authed(app, a, 'POST', '/v1/admin/shipping/oauth/start')
      expect(res.statusCode).toBe(403)
      expect(res.body).not.toContain('oauth/authorize')
    }
  })

  it('sem token CSRF ou de outra origem: recusado (403); sem sessão: 401', async () => {
    const a = await owner()
    expect(
      (await authed(app, a, 'POST', '/v1/admin/shipping/oauth/start', { csrf: null })).statusCode,
    ).toBe(403)
    expect(
      (
        await authed(app, a, 'POST', '/v1/admin/shipping/oauth/start', {
          origin: 'https://site-malicioso.exemplo',
        })
      ).statusCode,
    ).toBe(403)
    const anon = await app.inject({
      method: 'POST',
      url: '/v1/admin/shipping/oauth/start',
      headers: { origin: 'http://localhost:5173' },
    })
    expect(anon.statusCode).toBe(401)
  })

  it('configuração incompleta: 503 claro, sem derrubar a API', async () => {
    await app.close()
    app = await makeApp({
      MELHOR_ENVIO_REDIRECT_URI: '',
      MELHOR_ENVIO_CLIENT_ID: '',
      MELHOR_ENVIO_CLIENT_SECRET: '',
    })
    const a = await owner()
    const res = await authed(app, a, 'POST', '/v1/admin/shipping/oauth/start')
    expect(res.statusCode).toBe(503)
    expect(res.json().error.message).toMatch(/configuração incompleta/)
    const st = (await authed(app, a, 'GET', '/v1/admin/shipping/status')).json().data
    expect(st.oauth).toEqual({
      available: false,
      missing: [
        'MELHOR_ENVIO_CLIENT_ID',
        'MELHOR_ENVIO_CLIENT_SECRET',
        'MELHOR_ENVIO_REDIRECT_URI',
      ],
      blocked: null,
    })
  })
})

describe('callback', () => {
  it('válido: troca o code, grava o par, volta ao painel sem code/state/tokens', async () => {
    const a = await owner()
    const { state } = await start(a)
    const res = await callback({ code: 'codigo-de-teste-abc', state })
    expect(res.statusCode).toBe(303)
    expect(res.headers.location).toBe('http://localhost:5173/?melhorEnvio=connected#/configuracoes')
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.headers['referrer-policy']).toBe('no-referrer')
    const ex = calls.find((c) => c.url.endsWith('/oauth/token'))!
    expect(ex.url).toBe('https://sandbox.melhorenvio.com.br/oauth/token')
    expect(ex.body).toEqual({
      grant_type: 'authorization_code',
      client_id: 4321,
      client_secret: CLIENT_SECRET,
      redirect_uri: REDIRECT,
      code: 'codigo-de-teste-abc',
    })
    expect(ex.headers['user-agent']).toBe('Dona Linna Loja (tecnico@teste.local)')
    const saved = JSON.parse(await readFile(tokenFile, 'utf8'))
    expect(saved.access_token).toBe(newTokens.access)
    expect(saved.refresh_token).toBe(newTokens.refresh)
    expect(new Date(saved.expires_at).getTime()).toBeGreaterThan(Date.now() + 29 * 86400_000)

    const st = (await authed(app, a, 'GET', '/v1/admin/shipping/status')).json().data
    expect(st.connection).toMatchObject({ state: 'connected', autoRefresh: true })
    expect(JSON.stringify(st)).not.toContain(newTokens.access)

    const audits = await oauthAudits()
    const done = audits.at(-1)!
    const ownerRow = await prisma.adminUser.findUniqueOrThrow({
      where: { email: 'owner@teste.local' },
    })
    expect(done).toMatchObject({ result: 'success', adminUserId: ownerRow.id })
    expect(done.metadata).toMatchObject({ step: 'authorization_completed', outcome: 'connected' })
  })

  it('a cotação passa a usar o token recém-conectado', async () => {
    const { state } = await start(await owner())
    await callback({ code: 'codigo-de-teste-abc', state })
    const p = await createProduct(prisma, { slug: 'agata-teste', name: 'Ágata', priceCents: 28990 })
    await createVariant(prisma, p.id, { sku: 'AGATA-PRETO', color: 'Preto', stock: 2 })
    const q = await app.inject({
      method: 'POST',
      url: '/v1/store/shipping/quote',
      payload: {
        cep: '30130-010',
        items: [{ productSlug: 'agata-teste', sku: 'AGATA-PRETO', quantity: 1 }],
      },
    })
    expect(q.statusCode, q.body).toBe(200)
    expect(q.json().data.status).toBe('ok')
    const calc = calls.find((c) => c.url.endsWith('/api/v2/me/shipment/calculate'))!
    expect(calc.headers.authorization).toBe(`Bearer ${newTokens.access}`)
  })

  it('sem state: falha genérica, sem chamar o provedor', async () => {
    await start(await owner())
    const res = await callback({ code: 'codigo-de-teste-abc' })
    expect(res.statusCode).toBe(303)
    expect(res.headers.location).toContain('melhorEnvio=failed')
    expect(calls).toHaveLength(0)
    expect((await oauthAudits()).at(-1)).toMatchObject({ result: 'denied', adminUserId: null })
  })

  it('state desconhecido/forjado: falha, sem troca', async () => {
    await start(await owner())
    const res = await callback({ code: 'codigo-de-teste-abc', state: 'A'.repeat(43) })
    expect(res.headers.location).toContain('melhorEnvio=failed')
    expect(calls).toHaveLength(0)
  })

  it('state expirado (> 10 min): falha, sem troca', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { state } = await start(await owner())
    vi.setSystemTime(Date.now() + 10 * 60_000 + 1000)
    const res = await callback({ code: 'codigo-de-teste-abc', state })
    expect(res.headers.location).toContain('melhorEnvio=expired')
    expect(calls).toHaveLength(0)
    await expect(readFile(tokenFile, 'utf8')).rejects.toThrow()
  })

  it('callback repetido (replay): o segundo é recusado e não troca de novo', async () => {
    const { state } = await start(await owner())
    expect((await callback({ code: 'codigo-de-teste-abc', state })).headers.location).toContain(
      'connected',
    )
    const first = await readFile(tokenFile, 'utf8')
    newTokens = { access: tok('outro'), refresh: tok('outro-r') }
    const again = await callback({ code: 'codigo-de-teste-abc', state })
    expect(again.headers.location).toContain('melhorEnvio=failed')
    expect(calls.filter((c) => c.url.endsWith('/oauth/token'))).toHaveLength(1)
    expect(await readFile(tokenFile, 'utf8')).toBe(first)
    expect((await oauthAudits()).at(-1)!.metadata).toMatchObject({ outcome: 'replayed' })
  })

  it('autorização negada pela proprietária no Melhor Envio', async () => {
    const { state } = await start(await owner())
    const res = await callback({ error: 'access_denied', state })
    expect(res.headers.location).toBe('http://localhost:5173/?melhorEnvio=denied#/configuracoes')
    expect(calls).toHaveLength(0)
    // Rodada 05.1.1: recusa explícita é "denied" na auditoria, mesmo com administradora.
    const ownerRow = await prisma.adminUser.findUniqueOrThrow({
      where: { email: 'owner@teste.local' },
    })
    expect((await oauthAudits()).at(-1)).toMatchObject({
      result: 'denied',
      adminUserId: ownerRow.id,
      metadata: expect.objectContaining({ outcome: 'denied', reason: 'provider_denied' }),
    })
    // O state foi consumido: não serve para uma troca posterior.
    expect((await callback({ code: 'codigo-de-teste-abc', state })).headers.location).toContain(
      'failed',
    )
    expect(calls).toHaveLength(0)
  })

  it.each([
    ['400 (code inválido)', () => new Response('{"error":"invalid_grant"}', { status: 400 })],
    ['401 (cliente inválido)', () => new Response('{"error":"invalid_client"}', { status: 401 })],
    ['500 (indisponível)', () => new Response('erro', { status: 500 })],
    ['resposta sem refresh_token', () => new Response('{"access_token":"x"}', { status: 200 })],
  ])('falha na troca — %s — preserva os tokens antigos', async (_n, reply) => {
    const old = { access_token: tok('antigo'), refresh_token: tok('antigo-r'), expires_at: null }
    await mkdir(join(dir, '.secrets'), { recursive: true })
    await writeFile(tokenFile, JSON.stringify(old))
    tokenReply = reply
    const a = await owner()
    const { state } = await start(a)
    const res = await callback({ code: 'codigo-de-teste-abc', state })
    expect(res.headers.location).toContain('melhorEnvio=failed')
    expect(JSON.parse(await readFile(tokenFile, 'utf8'))).toEqual(old)
    expect((await oauthAudits()).at(-1)).toMatchObject({ result: 'failure' })
  })

  it('falha de rede na troca: falha genérica, tokens antigos intactos', async () => {
    const old = { access_token: tok('antigo'), refresh_token: tok('antigo-r'), expires_at: null }
    await mkdir(join(dir, '.secrets'), { recursive: true })
    await writeFile(tokenFile, JSON.stringify(old))
    tokenReply = () => {
      throw new TypeError('fetch failed')
    }
    const { state } = await start(await owner())
    expect((await callback({ code: 'codigo-de-teste-abc', state })).headers.location).toContain(
      'failed',
    )
    expect(JSON.parse(await readFile(tokenFile, 'utf8'))).toEqual(old)
  })

  it('nenhum segredo em logs, respostas ou auditoria', async () => {
    const a = await owner()
    const { res, state } = await start(a)
    const cb = await callback({ code: 'codigo-de-teste-secreto', state })
    const st = await authed(app, a, 'GET', '/v1/admin/shipping/status')
    const audits = JSON.stringify(await prisma.adminAuditLog.findMany())
    const everything = [
      logs.join('\n'),
      res.body,
      cb.body,
      cb.headers.location,
      st.body,
      audits,
    ].join('\n')
    for (const secret of [
      CLIENT_SECRET,
      newTokens.access,
      newTokens.refresh,
      'codigo-de-teste-secreto',
    ])
      expect(everything).not.toContain(secret)
    // O state só existe na URL de autorização entregue à OWNER: nunca em logs, auditoria ou retorno.
    for (const part of [logs.join('\n'), cb.headers.location, audits, st.body])
      expect(part).not.toContain(state)
    expect(logs.join('\n')).not.toContain(state)
    expect(logs.join('\n')).toContain(MELHOR_ENVIO_CALLBACK_PATH)
  })

  it('produção: conexão bloqueada até existir armazenamento compartilhado de state', async () => {
    const st = await import('../../src/modules/shipping/service.js')
    const { loadEnv } = await import('../../src/config/env.js')
    const svc = st.createShippingService({
      env: {
        ...loadEnv({
          NODE_ENV: 'test',
          DATABASE_URL: 'postgresql://u@127.0.0.1:5432/x_test',
          ADMIN_SESSION_SECRET: 'segredo-de-sessao-de-teste-com-mais-de-32-caracteres',
          ...env(),
        }),
        NODE_ENV: 'production',
      },
      prisma,
      log: { warn: () => undefined, error: () => undefined, info: () => undefined },
      fetchImpl: shippingFetch,
    })
    expect((await svc.status()).oauth.blocked).toBe('production_requires_shared_state')
    expect(() => svc.startAuthorization('qualquer')).toThrow(/indisponível|não está disponível/)
  })
})

describe('revalidação da OWNER no callback (Rodada 05.1.1)', () => {
  /** Segunda OWNER ativa: mantém a regra do último OWNER satisfeita sem enfraquecê-la. */
  async function secondOwner() {
    return prisma.adminUser.create({
      data: {
        name: 'Segunda Owner Teste',
        email: 'owner2@teste.local',
        role: 'OWNER',
        // Constraint exige Argon2id: hash real de uma senha aleatória de teste (não usada).
        passwordHash: await hashPassword(`Teste-${Math.random().toString(36).slice(2)}`),
      },
    })
  }

  it.each([
    ['rebaixada para MANAGER', { role: 'MANAGER' as const }],
    ['desativada', { status: 'disabled' as const }],
  ])('OWNER %s depois de iniciar: conexão recusada sem troca', async (_n, change) => {
    const old = { access_token: tok('antigo'), refresh_token: tok('antigo-r'), expires_at: null }
    await mkdir(join(dir, '.secrets'), { recursive: true })
    await writeFile(tokenFile, JSON.stringify(old))
    const before = await readFile(tokenFile)

    const a = await owner()
    const { state } = await start(a)
    await secondOwner()
    const first = await prisma.adminUser.update({
      where: { email: 'owner@teste.local' },
      data: change,
    })
    expect(first.role === 'OWNER' && first.status === 'active').toBe(false)

    const res = await callback({ code: 'codigo-de-teste-abc', state })
    expect(res.statusCode).toBe(303)
    expect(res.headers.location).toBe('http://localhost:5173/?melhorEnvio=failed#/configuracoes')
    // Nenhuma chamada ao /oauth/token e nenhum token novo: o par anterior fica idêntico.
    expect(calls.filter((c) => c.url.endsWith('/oauth/token'))).toHaveLength(0)
    expect(calls).toHaveLength(0)
    expect(await readFile(tokenFile)).toEqual(before)

    // State consumido: o replay também é recusado, ainda sem troca.
    const again = await callback({ code: 'codigo-de-teste-abc', state })
    expect(again.headers.location).toContain('melhorEnvio=failed')
    expect(calls).toHaveLength(0)
    expect(await readFile(tokenFile)).toEqual(before)

    const audits = await oauthAudits()
    const refused = audits.find(
      (r) => (r.metadata as Record<string, unknown>).reason === 'owner_not_active',
    )!
    expect(refused).toMatchObject({ result: 'failure', adminUserId: first.id })
    expect(refused.metadata).toMatchObject({ step: 'authorization_failed', outcome: 'failed' })
    expect(audits.at(-1)!.metadata).toMatchObject({ outcome: 'replayed' })
    expect(audits.at(-1)).toMatchObject({ result: 'denied', adminUserId: null })
    const dump = JSON.stringify(audits) + logs.join('\n')
    for (const s of [state, 'codigo-de-teste-abc', CLIENT_SECRET, old.access_token])
      expect(dump).not.toContain(s)
  })

  it('OWNER ativa continua conectando normalmente (com outra OWNER no banco)', async () => {
    await secondOwner()
    const { state } = await start(await owner())
    const res = await callback({ code: 'codigo-de-teste-abc', state })
    expect(res.headers.location).toContain('melhorEnvio=connected')
    expect(calls.filter((c) => c.url.endsWith('/oauth/token'))).toHaveLength(1)
  })
})

describe('classificação da auditoria do callback (Rodada 05.1.1)', () => {
  it('success / denied / failure conforme o resultado', async () => {
    const { auditResultOf } = await import('../../src/modules/shipping/routes.js')
    expect(auditResultOf({ outcome: 'connected', adminUserId: 'a', reason: 'ok' })).toBe('success')
    expect(auditResultOf({ outcome: 'denied', adminUserId: 'a', reason: 'provider_denied' })).toBe(
      'denied',
    )
    expect(
      auditResultOf({ outcome: 'failed', adminUserId: 'a', reason: 'exchange_rejected' }),
    ).toBe('failure')
    expect(auditResultOf({ outcome: 'failed', adminUserId: 'a', reason: 'owner_not_active' })).toBe(
      'failure',
    )
    for (const outcome of ['invalid_state', 'expired', 'replayed'] as const)
      expect(auditResultOf({ outcome, adminUserId: null, reason: 'state_x' })).toBe('denied')
  })

  it('troca recusada por HTTP gera failure; state inválido gera denied', async () => {
    tokenReply = () => new Response('{"error":"invalid_grant"}', { status: 400 })
    const { state } = await start(await owner())
    await callback({ code: 'codigo-de-teste-abc', state })
    expect((await oauthAudits()).at(-1)).toMatchObject({
      result: 'failure',
      metadata: expect.objectContaining({ reason: 'exchange_rejected' }),
    })
    await callback({ code: 'codigo-de-teste-abc', state: 'B'.repeat(43) })
    expect((await oauthAudits()).at(-1)).toMatchObject({ result: 'denied', adminUserId: null })
  })
})
