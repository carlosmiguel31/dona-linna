#!/usr/bin/env node
/* global window, document -- usados dentro de page.evaluate/waitForFunction (rodam no navegador) */
/**
 * E2E da conexão OAuth com o Melhor Envio (Rodada 05.1), em navegador real, contra um PROVEDOR
 * HTTP SIMULADO local (este script sobe em 127.0.0.1). SOMENTE banco *_test. Isto NÃO é a
 * homologação no Sandbox real (docs/MELHOR_ENVIO_OAUTH.md, seção 7).
 *
 * A API precisa estar rodando com (valores de TESTE):
 *   MELHOR_ENVIO_ENV=fake  MELHOR_ENVIO_FAKE_HOST=http://127.0.0.1:4010
 *   MELHOR_ENVIO_CLIENT_ID=<E2E_ME_CLIENT_ID>  MELHOR_ENVIO_CLIENT_SECRET=<E2E_ME_CLIENT_SECRET>
 *   MELHOR_ENVIO_REDIRECT_URI=http://127.0.0.1:3333/v1/shipping/melhor-envio/oauth/callback
 *   MELHOR_ENVIO_ADMIN_RETURN_URL=http://localhost:4173/#/configuracoes
 *   MELHOR_ENVIO_TOKEN_FILE=<E2E_ME_TOKEN_FILE>
 * E2E_ME_TOKEN_FILE = arquivo de UMA execução, criado por
 *   `node scripts/e2e/token-file-guard.mjs new` (pasta exclusiva no tmpdir, arquivo tokens.json).
 *   O script recusa qualquer outro caminho e nunca apaga arquivo preexistente. No fim, remove só o
 *   arquivo cuja identidade (pasta + arquivo) registrou nesta execução; na dúvida, ou fora do
 *   Linux, NÃO apaga e informa o caminho para remoção manual (token-file-guard.mjs, fail-closed).
 *
 *  1 provedor simulado no ar · 2 login OWNER · 3 card "Não conectado" · 4 "Conectar" leva à
 *  tela de autorização (redirecionamento real) com só o escopo shipping-calculate ·
 *  5 negar → volta ao painel com aviso, segue desconectado · 6 conectar de novo e autorizar →
 *  "Conectado", sem code/state na URL · 7 tokens gravados só no servidor · 8 callback repetido
 *  (replay) recusado sem nova troca · 9 cotação usa o token recém-conectado · 10 celular ·
 *  11 nenhum token/segredo/código na tela, no console ou no log da API.
 */
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { ADMIN, ensureTestAdmin } from './test-env.mjs'
import {
  assertSafeTokenFile,
  cleanupTokenFile,
  recordCreatedTokenFile,
} from './token-file-guard.mjs'

const env = process.env
const API = env.E2E_API_URL ?? 'http://127.0.0.1:3333'
const SHOTS = env.E2E_SCREENSHOTS ?? 'e2e-screenshots'
const PORT = 4010
const CLIENT_ID = env.E2E_ME_CLIENT_ID
const CLIENT_SECRET = env.E2E_ME_CLIENT_SECRET
const API_LOG = env.E2E_API_LOG
const CALLBACK = `${API}/v1/shipping/melhor-envio/oauth/callback`
mkdirSync(SHOTS, { recursive: true })

if (!CLIENT_ID || !CLIENT_SECRET || !env.E2E_ME_TOKEN_FILE)
  throw new Error(
    'Defina E2E_ME_CLIENT_ID, E2E_ME_CLIENT_SECRET e E2E_ME_TOKEN_FILE (valores de teste).',
  )
// Caminho validado ANTES de qualquer efeito: dentro do tmpdir, pasta exclusiva, sem links,
// e o arquivo ainda não pode existir (se existir, aborta sem tocar nele).
let tokenGuard = assertSafeTokenFile(env.E2E_ME_TOKEN_FILE)
const TOKEN_FILE = tokenGuard.file

// --- Provedor HTTP simulado ----------------------------------------------------------------
const issued = {
  codes: new Map(),
  access: new Set(),
  exchanges: 0,
  authorizeQueries: [],
  calculateAuth: [],
}
const jwt = (days) =>
  [
    Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url'),
    Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + days * 86400 })).toString(
      'base64url',
    ),
    randomBytes(24).toString('base64url'),
  ].join('.')
const html = (body) =>
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Melhor Envio (SIMULADO)</title><body style="font-family:sans-serif;padding:2rem">${body}</body></html>`

const provider = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`)
  const send = (status, body, type = 'application/json') => {
    res.writeHead(status, { 'content-type': type })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  if (req.method === 'GET' && url.pathname === '/oauth/authorize') {
    const q = Object.fromEntries(url.searchParams)
    issued.authorizeQueries.push(q)
    if (q.client_id !== CLIENT_ID || q.redirect_uri !== CALLBACK || q.response_type !== 'code')
      return send(400, html('<p>Aplicativo inválido (simulado).</p>'), 'text/html; charset=utf-8')
    const code = randomBytes(18).toString('base64url')
    issued.codes.set(code, { used: false })
    const back = (params) => `${q.redirect_uri}?${new URLSearchParams(params)}`
    return send(
      200,
      html(`<h1>Melhor Envio — SIMULADO (teste)</h1>
        <p>O aplicativo pede acesso: <strong>${q.scope.replace(/[<>&"]/g, '')}</strong></p>
        <a role="button" href="${back({ code, state: q.state })}">Autorizar</a>
        &nbsp; <a role="button" href="${back({ error: 'access_denied', state: q.state })}">Negar</a>`),
      'text/html; charset=utf-8',
    )
  }
  if (req.method === 'POST' && url.pathname === '/oauth/token') {
    let raw = ''
    for await (const c of req) raw += c
    const b = JSON.parse(raw || '{}')
    if (
      b.grant_type !== 'authorization_code' ||
      String(b.client_id) !== CLIENT_ID ||
      b.client_secret !== CLIENT_SECRET ||
      b.redirect_uri !== CALLBACK
    )
      return send(401, { error: 'invalid_client' })
    const c = issued.codes.get(b.code)
    if (!c || c.used) return send(400, { error: 'invalid_grant' })
    c.used = true
    issued.exchanges++
    const access = jwt(30)
    issued.access.add(access)
    return send(200, {
      token_type: 'Bearer',
      expires_in: 2592000,
      access_token: access,
      refresh_token: randomBytes(48).toString('base64url'),
    })
  }
  if (req.method === 'POST' && url.pathname === '/api/v2/me/shipment/calculate') {
    const auth = req.headers.authorization ?? ''
    issued.calculateAuth.push(auth)
    if (!issued.access.has(auth.replace(/^Bearer /, '')))
      return send(401, { message: 'Unauthenticated.' })
    return send(200, [
      {
        id: 1,
        name: 'PAC (simulado)',
        custom_price: '27.50',
        custom_delivery_range: { min: 7, max: 9 },
        packages: [{}],
        company: { name: 'Correios (simulado)' },
      },
      {
        id: 2,
        name: 'SEDEX (simulado)',
        custom_price: '45.10',
        custom_delivery_range: { min: 2, max: 3 },
        packages: [{}],
        company: { name: 'Correios (simulado)' },
      },
    ])
  }
  send(404, { message: 'not found' })
})
await new Promise((r) => provider.listen(PORT, '127.0.0.1', r))
console.log(`1. Provedor HTTP simulado em http://127.0.0.1:${PORT}`)

// --- Navegador -------------------------------------------------------------------------------
const launch = env.E2E_BROWSER_PATH
  ? { executablePath: env.E2E_BROWSER_PATH }
  : { channel: env.E2E_BROWSER_CHANNEL ?? 'chrome' }
const browser = await chromium.launch({ ...launch, headless: env.E2E_HEADED !== '1' })
const desktop = await browser.newContext({
  viewport: { width: 1360, height: 900 },
  locale: 'pt-BR',
})
const page = await desktop.newPage()
const errors = []
const consoleLines = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => consoleLines.push(m.text()))
const callbacks = []
page.on('request', (r) => {
  if (r.url().startsWith(CALLBACK)) callbacks.push(r.url())
})

let n = 0
const shot = async (p, label) => {
  const file = join(SHOTS, `r051-${String(++n).padStart(2, '0')}-${label}.png`)
  await p.screenshot({ path: file, fullPage: true })
  console.log(`  📸 ${file}`)
}
const check = (cond, msg) => {
  if (!cond) throw new Error(`FALHOU: ${msg}`)
  console.log(`  ✔ ${msg}`)
}
const card = () => page.getByTestId('melhor-envio-connection')

try {
  console.log('2. Login da OWNER de teste')
  const creds = await ensureTestAdmin()
  await page.goto(`${ADMIN}/`)
  await page.getByLabel('E-mail').fill(creds.email)
  await page.getByLabel('Senha', { exact: true }).fill(creds.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.getByTestId('admin-name').waitFor()

  console.log('3. Card de frete desconectado')
  await page.goto(`${ADMIN}/#/configuracoes`)
  await card().waitFor()
  check((await card().innerText()).includes('Não conectado'), 'status "Não conectado"')
  await shot(page, 'painel-nao-conectado')

  console.log('4. Conectar → tela de autorização (redirecionamento real)')
  await card().getByRole('button', { name: 'Conectar Melhor Envio' }).click()
  await page.waitForURL(`http://127.0.0.1:${PORT}/oauth/authorize?**`)
  const q = issued.authorizeQueries.at(-1)
  check(q.scope === 'shipping-calculate', 'só o escopo shipping-calculate')
  check(
    q.response_type === 'code' && q.redirect_uri === CALLBACK && q.client_id === CLIENT_ID,
    'client_id, redirect_uri e response_type corretos',
  )
  check(/^[A-Za-z0-9_-]{43}$/.test(q.state), 'state aleatório de 32 bytes')
  await shot(page, 'autorizacao-simulada')

  console.log('5. Negar → volta ao painel, segue desconectado')
  await page.getByRole('button', { name: 'Negar' }).click()
  await page.waitForURL(`${ADMIN}/**`)
  await page.getByTestId('melhor-envio-return').waitFor()
  check(
    (await page.getByTestId('melhor-envio-return').innerText()).includes('cancelada'),
    'aviso de autorização cancelada',
  )
  check((await card().innerText()).includes('Não conectado'), 'continua "Não conectado"')
  await page.waitForFunction(() => window.location.search === '')
  check(
    !page.url().includes('melhorEnvio=') && !page.url().includes('state='),
    'URL limpa após o retorno',
  )
  check(issued.exchanges === 0 && !existsSync(TOKEN_FILE), 'nenhuma troca nem token gravado')

  console.log('6. Conectar e autorizar')
  await card().getByRole('button', { name: 'Conectar Melhor Envio' }).click()
  await page.waitForURL(`http://127.0.0.1:${PORT}/oauth/authorize?**`)
  await page.getByRole('button', { name: 'Autorizar' }).click()
  await page.waitForURL(`${ADMIN}/**`)
  await page.getByTestId('melhor-envio-return').waitFor()
  check(
    (await page.getByTestId('melhor-envio-return').innerText()).includes('Melhor Envio conectado.'),
    'aviso de sucesso',
  )
  await page.waitForFunction(() => window.location.search === '')
  const finalUrl = page.url()
  check(!/code=|state=|token/i.test(finalUrl), `URL final sem code/state/token (${finalUrl})`)
  await card().getByText('Conectado', { exact: true }).waitFor()
  const text = await card().innerText()
  check(
    /Validade da autorização/.test(text) && /renovada antes de vencer/.test(text),
    'validade e renovação automática',
  )
  check(/Reconectar Melhor Envio/.test(text), 'botão "Reconectar Melhor Envio"')
  await shot(page, 'painel-conectado')

  console.log('7. Tokens só no servidor')
  // Identidade do arquivo que a API gravou NESTA execução (base da limpeza segura).
  tokenGuard = recordCreatedTokenFile(tokenGuard)
  const saved = JSON.parse(readFileSync(TOKEN_FILE, 'utf8'))
  check(
    issued.access.has(saved.access_token) && saved.refresh_token && saved.expires_at,
    'par gravado no arquivo do servidor',
  )
  check(issued.exchanges === 1, 'uma troca de código')
  const html = await page.content()
  check(
    !html.includes(saved.access_token) &&
      !html.includes(saved.refresh_token) &&
      !html.includes(CLIENT_SECRET),
    'nenhum token/segredo na página',
  )

  console.log('8. Callback repetido (replay)')
  const okCallback = callbacks.find((u) => u.includes('code='))
  const fileBefore = readFileSync(TOKEN_FILE, 'utf8')
  await page.goto(okCallback)
  await page.waitForURL(`${ADMIN}/**`)
  await page.getByTestId('melhor-envio-return').waitFor()
  check(
    (await page.getByTestId('melhor-envio-return').innerText()).includes(
      'Não foi possível concluir',
    ),
    'replay recusado com mensagem genérica',
  )
  check(
    issued.exchanges === 1 && readFileSync(TOKEN_FILE, 'utf8') === fileBefore,
    'sem nova troca; tokens intactos',
  )
  check((await card().innerText()).includes('Conectado'), 'continua conectado')

  console.log('9. Cotação usa o token conectado')
  const pg = (await import('node:module')).createRequire(
    new URL('../../apps/api/package.json', import.meta.url),
  )('pg')
  const db = new pg.Client({ connectionString: env.TEST_DATABASE_URL })
  await db.connect()
  const row = (
    await db.query(`SELECT p.slug, v.sku FROM product_variants v JOIN products p ON p.id = v.product_id
      JOIN inventory i ON i.variant_id = v.id
      WHERE p.status = 'active' AND v.status = 'active' AND i.on_hand - i.reserved > 0
        AND v.weight_g > 0 AND v.height_mm > 0 AND v.width_mm > 0 AND v.length_mm > 0 LIMIT 1`)
  ).rows[0]
  await db.end()
  check(Boolean(row), 'há bolsa de teste ativa com estoque e medidas')
  const quote = await (
    await fetch(`${API}/v1/store/shipping/quote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        cep: '30130010',
        items: [{ productSlug: row.slug, sku: row.sku, quantity: 1 }],
      }),
    })
  ).json()
  check(
    quote.data?.status === 'ok' && quote.data.options.length === 2,
    'cotação com 2 modalidades do provedor simulado',
  )
  check(
    quote.data.options.every((o) => o.simulated === true),
    'opções marcadas como simulação',
  )
  check(
    issued.calculateAuth.at(-1) === `Bearer ${saved.access_token}`,
    'Authorization = token recém-conectado',
  )

  console.log('10. Celular')
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
    storageState: await desktop.storageState(),
  })
  const mp = await phone.newPage()
  mp.on('pageerror', (e) => errors.push(e.message))
  await mp.goto(`${ADMIN}/#/configuracoes`)
  await mp.getByTestId('melhor-envio-connection').waitFor()
  check(
    (await mp.getByTestId('melhor-envio-connection').innerText()).includes('Conectado'),
    'celular: status conectado',
  )
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  check(overflow <= 1, 'celular: sem rolagem horizontal')
  await shot(mp, 'celular-conectado')
  await phone.close()

  console.log('11. Nenhum segredo vazado')
  const secrets = [
    saved.access_token,
    saved.refresh_token,
    CLIENT_SECRET,
    okCallback.match(/code=([^&]+)/)[1],
    new URL(okCallback).searchParams.get('state'),
  ]
  check(!consoleLines.some((l) => secrets.some((s) => l.includes(s))), 'console do navegador limpo')
  if (API_LOG && existsSync(API_LOG)) {
    const log = readFileSync(API_LOG, 'utf8')
    check(!secrets.some((s) => log.includes(s)), 'log da API sem token, segredo, code ou state')
  } else console.log('  (E2E_API_LOG não informado: verificação do log da API pulada)')
  check(errors.length === 0, `sem erros de JavaScript (${errors.length})`)
  const fp = createHash('sha256').update(saved.access_token).digest('hex').slice(0, 8)
  console.log(
    `\nE2E da conexão OAuth (provedor SIMULADO) concluído. Token de teste ${fp}… (só a impressão digital).`,
  )
} catch (err) {
  console.log(`  URL atual: ${page.url()}`)
  await page.screenshot({ path: join(SHOTS, 'r051-falha.png'), fullPage: true }).catch(() => {})
  throw err
} finally {
  await browser.close()
  provider.close()
  const cleaned = cleanupTokenFile(tokenGuard)
  if (cleaned.result === 'removed') console.log('  arquivo de tokens da execução: removido')
  else if (cleaned.result === 'absent')
    console.log('  arquivo de tokens da execução: não foi criado')
  else
    console.log(
      `  arquivo de tokens NÃO removido (${cleaned.reason}). Contém só tokens de TESTE do ` +
        `provedor simulado; confira e remova manualmente: ${tokenGuard.file}`,
    )
}
