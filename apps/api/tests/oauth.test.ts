import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  MELHOR_ENVIO_CALLBACK_PATH,
  adminReturnUrlProblem,
  loadEnv,
  redirectUriProblem,
} from '../src/config/env.js'
import { safeLogUrl } from '../src/lib/logger.js'
import {
  MAX_PENDING_PER_ADMIN,
  OAUTH_STATE_TTL_MS,
  OAuthStateError,
  createOAuthStateStore,
} from '../src/modules/shipping/oauth-state.js'
import { buildReturnUrl } from '../src/modules/shipping/routes.js'
import {
  OAuthExchangeError,
  createTokenStore,
  parseTokenResponse,
} from '../src/modules/shipping/token-store.js'

/**
 * Rodada 05.1 — conexão OAuth com o Melhor Envio. Tudo com relógio e HTTP simulados:
 * nenhum teste fala com o Melhor Envio real e nenhum valor aqui é credencial verdadeira.
 */

// Valores de TESTE montados em tempo de execução (não são tokens reais).
const tok = (label: string) => `teste-${label}-${'x'.repeat(40)}`
const okBody = () => ({
  token_type: 'Bearer',
  expires_in: 2592000,
  access_token: tok('access'),
  refresh_token: tok('refresh'),
})

describe('state OAuth (memória)', () => {
  let t = 1_000_000
  const clock = () => t
  beforeEach(() => {
    t = 1_000_000
  })

  it('gera state aleatório de 32 bytes (base64url), diferente a cada chamada', () => {
    const s = createOAuthStateStore({ now: clock })
    const a = s.issue('owner-1').state
    const b = s.issue('owner-1').state
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(b).not.toBe(a)
  })

  it('consome uma única vez e devolve a administradora associada', () => {
    const s = createOAuthStateStore({ now: clock })
    const { state } = s.issue('owner-1')
    expect(s.consume(state)).toEqual({ ok: true, adminUserId: 'owner-1' })
    expect(s.consume(state)).toEqual({ ok: false, reason: 'replayed' })
    expect(s.size()).toBe(0)
  })

  it('expira após 10 minutos (e continua inválido depois)', () => {
    const s = createOAuthStateStore({ now: clock })
    const { state, expiresAt } = s.issue('owner-1')
    expect(expiresAt.getTime() - t).toBe(OAUTH_STATE_TTL_MS)
    t += OAUTH_STATE_TTL_MS
    expect(s.consume(state)).toEqual({ ok: false, reason: 'expired' })
    expect(s.consume(state).ok).toBe(false)
  })

  it('remove expirados ao emitir novos', () => {
    const s = createOAuthStateStore({ now: clock })
    const { state } = s.issue('owner-1')
    t += OAUTH_STATE_TTL_MS + 1
    s.issue('owner-2')
    expect(s.size()).toBe(1)
    expect(s.consume(state)).toEqual({ ok: false, reason: 'expired' })
  })

  it('recusa state ausente, malformado ou desconhecido', () => {
    const s = createOAuthStateStore({ now: clock })
    s.issue('owner-1')
    expect(s.consume(undefined)).toEqual({ ok: false, reason: 'missing' })
    expect(s.consume('')).toEqual({ ok: false, reason: 'missing' })
    expect(s.consume('curto')).toEqual({ ok: false, reason: 'malformed' })
    expect(s.consume("'; drop table x; --".padEnd(43, 'a'))).toEqual({
      ok: false,
      reason: 'malformed',
    })
    expect(s.consume('A'.repeat(43))).toEqual({ ok: false, reason: 'unknown' })
  })

  it('limita tentativas pendentes por administradora (a mais antiga deixa de valer)', () => {
    const s = createOAuthStateStore({ now: clock })
    const first = s.issue('owner-1').state
    for (let i = 0; i < MAX_PENDING_PER_ADMIN; i++) s.issue('owner-1')
    expect(s.size()).toBe(MAX_PENDING_PER_ADMIN)
    expect(s.consume(first)).toEqual({ ok: false, reason: 'expired' })
  })

  it('limite global de pendentes', () => {
    const s = createOAuthStateStore({ now: clock, maxPending: 2, maxPerAdmin: 5 })
    s.issue('a')
    s.issue('b')
    expect(() => s.issue('c')).toThrow(OAuthStateError)
  })
})

describe('resposta de /oauth/token', () => {
  const now = new Date('2026-11-12T12:00:00Z')

  it('valida e calcula expires_at a partir de expires_in', () => {
    expect(parseTokenResponse(okBody(), now)).toEqual({
      access_token: tok('access'),
      refresh_token: tok('refresh'),
      expires_at: '2026-12-12T12:00:00.000Z',
    })
  })

  it.each([
    ['sem access_token', { ...okBody(), access_token: undefined }],
    ['sem refresh_token', { ...okBody(), refresh_token: undefined }],
    ['sem expires_in', { ...okBody(), expires_in: undefined }],
    ['expires_in negativo', { ...okBody(), expires_in: -1 }],
    ['expires_in absurdo', { ...okBody(), expires_in: 10 ** 9 }],
    ['expires_in texto', { ...okBody(), expires_in: '2592000' }],
    ['token curto', { ...okBody(), access_token: 'abc' }],
    ['token com espaço', { ...okBody(), access_token: `${tok('a')} x` }],
    ['token_type diferente', { ...okBody(), token_type: 'mac' }],
    ['não é objeto', 'texto'],
    ['nulo', null],
  ])('recusa %s', (_n, body) => {
    expect(parseTokenResponse(body, now)).toBeNull()
  })
})

describe('troca do código (exchangeCode)', () => {
  let dir: string
  let file: string
  let calls: { url: string; init: RequestInit }[]
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'dl-oauth-'))
    file = join(dir, '.secrets', 'melhor-envio.json')
    calls = []
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const store = (reply: () => Promise<Response> | Response, creds = true) =>
    createTokenStore({
      file,
      ...(creds ? { clientId: '1234', clientSecret: 'segredo-de-teste' } : {}),
      host: 'https://sandbox.melhorenvio.com.br',
      userAgent: 'Dona Linna Loja (tecnico@teste.local)',
      timeoutMs: 1000,
      now: () => new Date('2026-11-12T12:00:00Z'),
      fetchImpl: (async (url: string, init: RequestInit) => {
        calls.push({ url: String(url), init })
        return reply()
      }) as unknown as typeof fetch,
    })
  const input = {
    code: 'codigo-de-teste-123',
    redirectUri: `https://tunel.exemplo${MELHOR_ENVIO_CALLBACK_PATH}`,
  }

  it('envia o payload oficial ao host fixo e grava o par (escrita atômica)', async () => {
    const s = store(() => new Response(JSON.stringify(okBody()), { status: 200 }))
    await expect(s.exchangeCode(input)).resolves.toEqual({ expiresAt: '2026-12-12T12:00:00.000Z' })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://sandbox.melhorenvio.com.br/oauth/token')
    expect(calls[0]!.init.redirect).toBe('error')
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal)
    expect((calls[0]!.init.headers as Record<string, string>)['user-agent']).toBe(
      'Dona Linna Loja (tecnico@teste.local)',
    )
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      grant_type: 'authorization_code',
      client_id: 1234,
      client_secret: 'segredo-de-teste',
      redirect_uri: input.redirectUri,
      code: input.code,
    })
    const saved = JSON.parse(await readFile(file, 'utf8'))
    expect(saved).toEqual({
      access_token: tok('access'),
      refresh_token: tok('refresh'),
      expires_at: '2026-12-12T12:00:00.000Z',
    })
    expect((await s.status()).refreshable).toBe(true)
  })

  it.each([
    [400, 'rejected'],
    [401, 'rejected'],
    [403, 'unavailable'],
    [500, 'unavailable'],
    [503, 'unavailable'],
  ])('HTTP %i → %s, sem tocar no par anterior', async (status, kind) => {
    const old = { access_token: tok('antigo'), refresh_token: tok('antigo-r'), expires_at: null }
    const { mkdir } = await import('node:fs/promises')
    await mkdir(join(dir, '.secrets'), { recursive: true })
    await writeFile(file, JSON.stringify(old))
    const s = store(() => new Response('{"error":"invalid_grant"}', { status }))
    await expect(s.exchangeCode(input)).rejects.toMatchObject({ kind })
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(old)
  })

  it('falha de rede e tempo esgotado → unavailable', async () => {
    const s1 = store(() => Promise.reject(new TypeError('fetch failed')))
    await expect(s1.exchangeCode(input)).rejects.toMatchObject({ kind: 'unavailable' })
    const s2 = store(() => {
      const e = new Error('timeout')
      e.name = 'TimeoutError'
      return Promise.reject(e)
    })
    await expect(s2.exchangeCode(input)).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('JSON inválido ou tokens inválidos → invalid_response, nada gravado', async () => {
    const s1 = store(() => new Response('<html>', { status: 200 }))
    await expect(s1.exchangeCode(input)).rejects.toMatchObject({ kind: 'invalid_response' })
    const s2 = store(
      () => new Response(JSON.stringify({ ...okBody(), access_token: 1 }), { status: 200 }),
    )
    await expect(s2.exchangeCode(input)).rejects.toMatchObject({ kind: 'invalid_response' })
    await expect(readFile(file, 'utf8')).rejects.toThrow()
  })

  it('sem credenciais do aplicativo → not_configured, sem chamada', async () => {
    const s = store(() => new Response('{}'), false)
    await expect(s.exchangeCode(input)).rejects.toBeInstanceOf(OAuthExchangeError)
    expect(calls).toHaveLength(0)
  })

  it('o erro nunca carrega o corpo da resposta', async () => {
    const s = store(
      () => new Response(JSON.stringify({ access_token: tok('vazado') }), { status: 500 }),
    )
    const err = await s.exchangeCode(input).catch((e: Error) => e)
    expect(JSON.stringify(err) + String(err)).not.toContain('vazado')
  })
})

describe('configuração OAuth', () => {
  const base = {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://u@127.0.0.1:5432/x_test',
    ADMIN_SESSION_SECRET: 'segredo-de-sessao-de-teste-com-mais-de-32-caracteres',
  }
  const cb = `https://tunel.exemplo${MELHOR_ENVIO_CALLBACK_PATH}`

  it('Client ID precisa ser inteiro positivo', () => {
    for (const v of ['abc', '0', '-1', '1.5', '12a'])
      expect(() =>
        loadEnv({ ...base, MELHOR_ENVIO_CLIENT_ID: v, MELHOR_ENVIO_CLIENT_SECRET: 's' }),
      ).toThrow(/MELHOR_ENVIO_CLIENT_ID/)
    expect(
      loadEnv({ ...base, MELHOR_ENVIO_CLIENT_ID: '1234', MELHOR_ENVIO_CLIENT_SECRET: 's' })
        .MELHOR_ENVIO_CLIENT_ID,
    ).toBe('1234')
  })

  it('callback: absoluto, https, caminho fixo, sem query/fragmento/credenciais', () => {
    expect(redirectUriProblem(cb, false)).toBeNull()
    expect(redirectUriProblem('/relativo', false)).toMatch(/absoluta/)
    expect(redirectUriProblem(cb.replace('https', 'http'), false)).toMatch(/https/)
    expect(redirectUriProblem(`${cb}?x=1`, false)).toMatch(/query/)
    expect(redirectUriProblem(`${cb}#x`, false)).toMatch(/fragmento/)
    expect(redirectUriProblem('https://u:p@tunel.exemplo/v1/x', false)).toMatch(/usuário/)
    expect(redirectUriProblem('https://tunel.exemplo/outro', false)).toMatch(/caminho/)
    // http só em 127.0.0.1 e só no provedor simulado de testes
    const loop = `http://127.0.0.1:3334${MELHOR_ENVIO_CALLBACK_PATH}`
    expect(redirectUriProblem(loop, true)).toBeNull()
    expect(redirectUriProblem(loop, false)).toMatch(/https/)
    expect(() => loadEnv({ ...base, MELHOR_ENVIO_REDIRECT_URI: 'http://x.exemplo/cb' })).toThrow(
      /MELHOR_ENVIO_REDIRECT_URI/,
    )
  })

  it('retorno ao painel: origem autorizada e sem query', () => {
    const origins = ['http://localhost:5173', 'https://admin.exemplo']
    expect(adminReturnUrlProblem('http://localhost:5173/#/configuracoes', origins)).toBeNull()
    expect(adminReturnUrlProblem('https://admin.exemplo/#/configuracoes', origins)).toBeNull()
    expect(adminReturnUrlProblem('https://malicioso.exemplo/', origins)).toMatch(/ADMIN_ORIGINS/)
    expect(adminReturnUrlProblem('http://localhost:5173/?next=//x', origins)).toMatch(/query/)
    expect(adminReturnUrlProblem('javascript:alert(1)', origins)).toMatch(/http/)
    expect(() =>
      loadEnv({ ...base, MELHOR_ENVIO_ADMIN_RETURN_URL: 'https://malicioso.exemplo/' }),
    ).toThrow(/MELHOR_ENVIO_ADMIN_RETURN_URL/)
  })

  it('credenciais OAuth não são obrigatórias para a API subir', () => {
    const env = loadEnv(base)
    expect(env.MELHOR_ENVIO_REDIRECT_URI).toBeUndefined()
    expect(env.MELHOR_ENVIO_CLIENT_ID).toBeUndefined()
  })

  it('provedor HTTP simulado só com fake e em 127.0.0.1', () => {
    expect(() => loadEnv({ ...base, MELHOR_ENVIO_FAKE_HOST: 'http://127.0.0.1:4010' })).toThrow(
      /MELHOR_ENVIO_FAKE_HOST/,
    )
    expect(() =>
      loadEnv({
        ...base,
        MELHOR_ENVIO_ENV: 'fake',
        MELHOR_ENVIO_FAKE_HOST: 'http://evil.exemplo:80',
      }),
    ).toThrow(/MELHOR_ENVIO_FAKE_HOST/)
    expect(
      loadEnv({
        ...base,
        MELHOR_ENVIO_ENV: 'fake',
        MELHOR_ENVIO_FAKE_HOST: 'http://127.0.0.1:4010',
      }).MELHOR_ENVIO_FAKE_HOST,
    ).toBe('http://127.0.0.1:4010')
  })
})

describe('retorno e logs', () => {
  it('URL de retorno fixa, só com o resultado genérico', () => {
    const base = 'http://localhost:5173/#/configuracoes'
    expect(buildReturnUrl(base, 'connected')).toBe(
      'http://localhost:5173/?melhorEnvio=connected#/configuracoes',
    )
    expect(buildReturnUrl(base, 'replayed')).toContain('melhorEnvio=failed')
    expect(buildReturnUrl(base, 'invalid_state')).toContain('melhorEnvio=failed')
    expect(buildReturnUrl(base, 'denied')).toContain('melhorEnvio=denied')
    expect(buildReturnUrl(base, 'expired')).toContain('melhorEnvio=expired')
  })

  it('logs nunca carregam code/state do callback', () => {
    expect(safeLogUrl(`${MELHOR_ENVIO_CALLBACK_PATH}?code=abc123&state=xyz`)).toBe(
      MELHOR_ENVIO_CALLBACK_PATH,
    )
    expect(safeLogUrl('/v1/store/products?page=2')).toBe('/v1/store/products?page=2')
    expect(safeLogUrl('/v1/outra?code=segredo&page=1')).toBe('/v1/outra?code=%5BREDACTED%5D&page=1')
  })
})
