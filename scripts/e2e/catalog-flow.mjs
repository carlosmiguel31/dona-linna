#!/usr/bin/env node
/**
 * E2E (Rodada 01.C): cadastra uma bolsa no painel e confere que ela aparece na loja.
 *
 * Pré-requisitos (ver docs/ADMIN_CATALOG.md §E2E):
 *  - API, loja e painel em execução, com a API apontando para o banco DE TESTE
 *    (donalinna_test). Os dados criados aqui são de teste ("Bolsa Teste E2E …").
 *  - Um administrador OWNER ou MANAGER de TESTE nesse banco.
 *  - Variáveis: E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD (nunca versionadas).
 *    Opcionais: E2E_ADMIN_URL (http://localhost:4173), E2E_STORE_URL (http://localhost:3000),
 *    E2E_BROWSER_CHANNEL (chrome | msedge) ou E2E_BROWSER_PATH, E2E_SCREENSHOTS (pasta),
 *    E2E_HEADED=1 para ver o navegador.
 *
 * Usa playwright-core com o Chrome/Edge já instalado: não baixa navegadores.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const env = process.env
const ADMIN = (env.E2E_ADMIN_URL ?? 'http://localhost:4173').replace(/\/+$/, '')
const STORE = (env.E2E_STORE_URL ?? 'http://localhost:3000').replace(/\/+$/, '')
const EMAIL = env.E2E_ADMIN_EMAIL
const PASSWORD = env.E2E_ADMIN_PASSWORD
const SHOTS = env.E2E_SCREENSHOTS ?? 'e2e-screenshots'

if (!EMAIL || !PASSWORD) {
  console.error('Defina E2E_ADMIN_EMAIL e E2E_ADMIN_PASSWORD (administrador de TESTE).')
  process.exit(2)
}
mkdirSync(SHOTS, { recursive: true })

// Foto de teste gerada na hora (não é foto real de produto).
const sharp = createRequire(new URL('../../apps/api/package.json', import.meta.url))('sharp')
const photo = await sharp({
  create: { width: 900, height: 1600, channels: 3, background: { r: 196, g: 150, b: 120 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg width="900" height="1600"><rect x="200" y="600" width="500" height="420" rx="60" fill="#5a3a2a"/><text x="450" y="1200" font-size="64" text-anchor="middle" fill="#fff">FOTO DE TESTE</text></svg>',
      ),
    },
  ])
  .jpeg()
  .toBuffer()

const stamp = Date.now().toString(36)
const name = `Bolsa Teste E2E ${stamp}`
const slug = `bolsa-teste-e2e-${stamp}`
const sku = `E2E-${stamp.toUpperCase()}-PRE`

const launch = env.E2E_BROWSER_PATH
  ? { executablePath: env.E2E_BROWSER_PATH }
  : { channel: env.E2E_BROWSER_CHANNEL ?? 'chrome' }
const browser = await chromium.launch({ ...launch, headless: env.E2E_HEADED !== '1' })
const context = await browser.newContext({
  viewport: { width: 1360, height: 900 },
  locale: 'pt-BR',
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

let step = 0
async function shot(label) {
  const file = join(SHOTS, `${String(++step).padStart(2, '0')}-${label}.png`)
  await page.screenshot({ path: file, fullPage: true })
  console.log(`  📸 ${file}`)
}
function check(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`)
  console.log(`  ✔ ${msg}`)
}

try {
  console.log('1. Login no painel')
  await page.goto(`${ADMIN}/`)
  await page.getByLabel('E-mail').fill(EMAIL)
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.getByTestId('admin-name').waitFor()
  check(true, 'sessão aberta')

  console.log('2. Cadastro da bolsa (rascunho) com cor e estoque inicial')
  await page.goto(`${ADMIN}/#/produtos/novo`)
  await page.getByLabel(/^Nome \*/).fill(name)
  check((await page.getByLabel(/slug/).inputValue()) === slug, 'slug gerado a partir do nome')
  await page.getByLabel(/Preço de venda/).fill('259,90')
  await page
    .getByLabel(/Descrição completa/)
    .fill('Bolsa de TESTE criada pelo E2E. Não é um produto real.')
  await page.getByLabel(/^Cor \*/).fill('Preto')
  await page.getByLabel(/^SKU \*/).fill(sku)
  await page.getByLabel(/Peso embalada/).fill('650')
  await page.getByLabel(/Altura da embalagem/).fill('250')
  await page.getByLabel(/Largura da embalagem/).fill('320')
  await page.getByLabel(/Comprimento da embalagem/).fill('120')
  await page.getByLabel(/Estoque inicial desta cor/).fill('3')
  await shot('cadastro-preenchido')
  await page.getByRole('button', { name: 'Cadastrar bolsa' }).click()
  await page.getByText(/Bolsa cadastrada como rascunho/).waitFor()
  const productUrl = page.url()
  check(/#\/produtos\/[0-9a-f-]{36}$/.test(productUrl), 'abriu a bolsa criada')

  console.log('3. Rascunho NÃO aparece na loja')
  const draft = await context.request.get(`${STORE}/bolsas/${slug}`)
  check(draft.status() === 404, `loja responde 404 para rascunho (${draft.status()})`)

  console.log('4. Foto: pré-visualização, envio e principal')
  await page
    .getByLabel('Adicionar fotos')
    .setInputFiles({ name: 'foto-teste.jpg', mimeType: 'image/jpeg', buffer: photo })
  await page.getByAltText('Pré-visualização').waitFor()
  await shot('foto-pre-visualizacao')
  await page.getByRole('button', { name: /Enviar 1 foto/ }).click()
  await page.getByText('1 foto(s) enviada(s).').waitFor()
  await page.getByText('Principal', { exact: true }).first().waitFor()
  check(true, 'foto enviada e marcada como principal')

  console.log('5. Publicação com confirmação')
  await page.getByRole('button', { name: 'Publicar na loja' }).click()
  await page
    .getByRole('dialog', { name: 'Publicar bolsa' })
    .getByRole('button', { name: 'Publicar' })
    .click()
  await page.getByText('Bolsa publicada na loja.').waitFor()
  await shot('bolsa-publicada')

  console.log('6. A bolsa aparece na loja (lista e página própria)')
  const store = await context.newPage()
  await store.goto(`${STORE}/bolsas`)
  await store.getByText(name).first().waitFor({ timeout: 15_000 })
  check(true, 'aparece na listagem /bolsas')
  await store.goto(`${STORE}/bolsas/${slug}`)
  await store.getByRole('heading', { name }).waitFor()
  const body = await store.textContent('body')
  check(body.includes('259,90'), 'preço R$ 259,90 exibido')
  const img = store.locator(`img[src*="/media/products/"]`).first()
  await img.waitFor()
  const loaded = await img.evaluate((el) => el.complete && el.naturalWidth > 0)
  check(loaded, 'foto carregada a partir do armazenamento')
  check(
    !/comprar|adicionar ao carrinho|finalizar compra/i.test(body),
    'sem botão de compra simulado',
  )
  await store.screenshot({
    path: join(SHOTS, `${String(++step).padStart(2, '0')}-loja-pagina-da-bolsa.png`),
    fullPage: true,
  })

  console.log('7. Retirar da loja → some da loja')
  await page.bringToFront()
  await page.getByRole('button', { name: 'Retirar da loja' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Retirar da loja' }).click()
  await page.getByText('Status atualizado.').waitFor()
  const gone = await context.request.get(`${STORE}/bolsas/${slug}`)
  check(gone.status() === 404, `loja volta a responder 404 (${gone.status()})`)

  console.log('8. Logout limpa o formulário de login')
  await page.getByRole('button', { name: 'Sair' }).click()
  await page.getByText('Você saiu do painel.').waitFor()
  check((await page.getByLabel('E-mail').inputValue()) === '', 'e-mail vazio após sair')
  check(
    (await page.getByLabel('Senha', { exact: true }).inputValue()) === '',
    'senha vazia após sair',
  )
  await shot('login-apos-sair')

  check(errors.length === 0, `sem erros de JavaScript na página (${errors.length})`)
  console.log(`\nE2E OK — bolsa de teste "${name}" (${slug}) criada, publicada e retirada.`)
} catch (err) {
  await shot('falha').catch(() => {})
  console.error(`\n${err.message}`)
  process.exitCode = 1
} finally {
  await browser.close()
}
