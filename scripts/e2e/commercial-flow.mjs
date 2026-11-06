#!/usr/bin/env node
/* global document -- usado dentro de waitForFunction (roda no navegador) */
/**
 * E2E da administração comercial (Rodada 03), no navegador real. SOMENTE banco *_test.
 *
 *  1 login · 2 criar banner · 3 pré-visualizar · 4 publicar · 5 abrir a home ·
 *  6 conferir o banner (computador e celular) · 7 alterar no painel · 8 conferir a mudança ·
 *  9 retirar da loja · 10 conferir a remoção · 11 sair.
 *
 * Pré-requisitos: os mesmos de catalog-flow.mjs (API, loja e painel em execução, API ligada
 * ao banco de TEST_DATABASE_URL). Textos e imagens criados aqui são de TESTE.
 * Variáveis opcionais: E2E_ADMIN_URL, E2E_STORE_URL, E2E_BROWSER_CHANNEL | E2E_BROWSER_PATH,
 * E2E_SCREENSHOTS, E2E_HEADED=1.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { ADMIN, STORE, ensureTestAdmin } from './test-env.mjs'

const env = process.env
const SHOTS = env.E2E_SCREENSHOTS ?? 'e2e-screenshots'
mkdirSync(SHOTS, { recursive: true })
const sharp = createRequire(fileURLToPath(new URL('../../apps/api/package.json', import.meta.url)))(
  'sharp',
)

/** Imagem de TESTE gerada na hora (não é campanha real). */
async function bannerImage(w, h, label, rgb) {
  const [r, g, b] = rgb
  const svg = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
    <text x="${w / 2}" y="${h / 2}" font-family="sans-serif" font-size="${Math.round(w / 22)}"
      text-anchor="middle" fill="#fff">${label}</text></svg>`
  return sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } })
    .composite([{ input: Buffer.from(svg) }])
    .jpeg({ quality: 85 })
    .toBuffer()
}

const creds = await ensureTestAdmin()
const stamp = Date.now().toString(36)
const internal = `E2E banner ${stamp}`
const title1 = `Destaque de teste ${stamp}`
const title2 = `Destaque alterado ${stamp}`
const desktopImg = await bannerImage(2100, 900, 'BANNER DE TESTE · COMPUTADOR', [150, 105, 90])
const mobileImg = await bannerImage(960, 1200, 'BANNER DE TESTE · CELULAR', [120, 90, 110])

const launch = env.E2E_BROWSER_PATH
  ? { executablePath: env.E2E_BROWSER_PATH }
  : { channel: env.E2E_BROWSER_CHANNEL ?? 'chrome' }
const browser = await chromium.launch({ ...launch, headless: env.E2E_HEADED !== '1' })
const desktop = await browser.newContext({
  viewport: { width: 1360, height: 900 },
  locale: 'pt-BR',
})
const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'pt-BR',
})
const admin = await desktop.newPage()
const store = await desktop.newPage()
const phone = await mobile.newPage()
const errors = []
for (const p of [admin, store, phone]) p.on('pageerror', (e) => errors.push(e.message))

let step = 0
async function shot(page, label) {
  const file = join(SHOTS, `r03-${String(++step).padStart(2, '0')}-${label}.png`)
  await page.screenshot({ path: file, fullPage: true })
  console.log(`  📸 ${file}`)
}
function check(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`)
  console.log(`  ✔ ${msg}`)
}
/** Clica em "Selecionar imagem" e responde ao seletor NATIVO aberto pelo navegador. */
async function chooseFile(index, file) {
  const [chooser] = await Promise.all([
    admin.waitForEvent('filechooser'),
    admin.getByRole('button', { name: 'Selecionar imagem' }).nth(index).click(),
  ])
  await chooser.setFiles(file)
  await admin.getByAltText('Pré-visualização da imagem selecionada (ainda não enviada)').waitFor()
}
async function confirmDialog(button) {
  await admin.getByRole('dialog').getByRole('button', { name: button, exact: true }).click()
}
/** A loja é avisada pela API; a página é dinâmica e o cache é revalidado por tag. */
async function homeShows(page, text, expected, tries = 20) {
  for (let i = 0; i < tries; i++) {
    await page.goto(`${STORE}/`, { waitUntil: 'domcontentloaded' })
    const has = (await page.getByText(text, { exact: true }).count()) > 0
    if (has === expected) return i
    await page.waitForTimeout(500)
  }
  return -1
}

try {
  console.log('1. Login no painel')
  await admin.goto(`${ADMIN}/`)
  await admin.getByLabel('E-mail').fill(creds.email)
  await admin.getByLabel('Senha', { exact: true }).fill(creds.password)
  await admin.getByRole('button', { name: 'Entrar' }).click()
  await admin.getByTestId('admin-name').waitFor()
  check(true, 'sessão aberta (banco de teste confirmado)')

  console.log('2. Criar banner (rascunho), conteúdo, imagens desktop e celular')
  await admin.goto(`${ADMIN}/#/banners`)
  await admin.getByRole('button', { name: 'Novo banner' }).click()
  await admin
    .getByRole('dialog')
    .getByLabel(/Nome interno/)
    .fill(internal)
  await admin.getByRole('dialog').getByRole('button', { name: 'Criar como rascunho' }).click()
  await admin.getByRole('heading', { name: internal }).waitFor()
  check(
    await admin.getByRole('button', { name: 'Publicar na loja' }).isDisabled(),
    'sem imagem e texto alternativo, publicar fica bloqueado',
  )
  await admin.getByLabel('Título', { exact: true }).fill(title1)
  await admin.getByLabel('Subtítulo').fill('Texto de teste do E2E — não é campanha real.')
  await admin.getByLabel('Texto do botão').fill('Ver bolsas')
  await admin.getByLabel('Destino do botão').fill('javascript:alert(1)')
  await admin.getByRole('button', { name: 'Salvar alterações' }).click()
  await admin
    .getByText(/Use um caminho da loja/)
    .first()
    .waitFor()
  check(true, 'destino "javascript:" recusado no painel')
  await admin.getByLabel('Destino do botão').fill('/bolsas')
  await admin.getByLabel(/Texto alternativo da imagem/).fill('Imagem de teste do banner (E2E)')
  await admin.getByRole('button', { name: 'Salvar alterações' }).click()
  await admin.getByText('Banner salvo.').waitFor()
  // Como uma pessoa faria: botão visível → seletor nativo de arquivos do sistema.
  await chooseFile(0, { name: 'desktop.jpg', mimeType: 'image/jpeg', buffer: desktopImg })
  await admin.getByRole('button', { name: 'Enviar imagem para computador' }).click()
  await admin.getByText('Imagem para computador enviada.').waitFor()
  await chooseFile(1, { name: 'mobile.jpg', mimeType: 'image/jpeg', buffer: mobileImg })
  await admin.getByRole('button', { name: 'Enviar imagem para celular' }).click()
  await admin.getByText('Imagem para celular enviada.').waitFor()
  check(true, 'imagens escolhidas pelo seletor nativo e enviadas; chaves geradas pelo servidor')

  console.log('3. Pré-visualização (computador e celular) e rascunho fora da loja')
  await admin.getByRole('button', { name: 'Celular', exact: true }).click()
  await shot(admin, 'painel-banner-preview-celular')
  await admin.getByRole('button', { name: 'Computador', exact: true }).click()
  await shot(admin, 'painel-banner-preview')
  check((await homeShows(store, title1, false, 1)) === 0, 'rascunho não aparece na home')

  console.log('4. Publicar')
  await admin.getByRole('button', { name: 'Publicar na loja' }).click()
  await confirmDialog('Publicar')
  await admin.getByText('Na loja agora').first().waitFor()
  check(true, 'banner publicado e vigente')

  console.log('5–6. Abrir a home e conferir o banner')
  check((await homeShows(store, title1, true)) >= 0, 'banner publicado aparece na home')
  check(
    (await store.locator('h1').count()) === 1,
    'home mantém exatamente um h1 com o banner no destaque',
  )
  const cta = store.getByRole('link', { name: 'Ver bolsas' }).first()
  check((await cta.getAttribute('href')) === '/bolsas', 'botão leva ao destino configurado')
  const source = await store
    .locator('picture source[media="(max-width: 640px)"]')
    .first()
    .getAttribute('srcset')
  check(Boolean(source), 'imagem própria para celular no <picture>')
  await store.waitForFunction(() =>
    [...document.querySelectorAll('picture img')].every((i) => i.complete && i.naturalWidth > 0),
  )
  check(true, 'imagem do banner carregada no computador')
  await shot(store, 'loja-home-banner')
  await phone.goto(`${STORE}/`)
  await phone.getByText(title1, { exact: true }).waitFor()
  const phoneSrc = await phone
    .getByAltText('Imagem de teste do banner (E2E)')
    .first()
    .evaluate((img) => img.currentSrc)
  check(/banners\//.test(decodeURIComponent(phoneSrc)), 'celular carrega a imagem de banner')
  await phone.waitForFunction(() =>
    [...document.querySelectorAll('picture img')].every((i) => i.complete && i.naturalWidth > 0),
  )
  await shot(phone, 'loja-home-banner-celular')

  console.log('7. Alterar título no painel')
  await admin.getByLabel('Título', { exact: true }).fill(title2)
  await admin.getByRole('button', { name: 'Salvar alterações' }).click()
  await admin.getByText(/Banner salvo\. A loja é avisada/).waitFor()

  console.log('8. Conferir a atualização na home')
  const waited = await homeShows(store, title2, true)
  check(waited >= 0, `home mostra o novo título (após ${Math.max(waited, 0) * 0.5}s)`)
  check((await store.getByText(title1, { exact: true }).count()) === 0, 'título antigo sumiu')

  console.log('9. Retirar da loja')
  await admin.getByRole('button', { name: 'Retirar da loja' }).click()
  await confirmDialog('Retirar')
  await admin.getByText('Status atualizado.').waitFor()

  console.log('10. Conferir a remoção')
  check((await homeShows(store, title2, false)) >= 0, 'banner retirado não aparece mais')
  check((await store.locator('h1').count()) === 1, 'home sem banner continua com destaque e h1')
  const pub = await (await desktop.request.get(`${STORE}/`)).text()
  check(
    !/internalNotes|internal_notes|internalNotificationEmail/.test(pub),
    'nenhum campo interno na home',
  )
  await shot(store, 'loja-home-sem-banner')

  console.log('11. Sair')
  await admin.getByRole('button', { name: 'Sair' }).click()
  await admin.getByLabel('E-mail').waitFor()
  await admin.goto(`${ADMIN}/#/banners`)
  await admin.getByLabel('E-mail').waitFor()
  check(true, 'sessão encerrada; painel volta ao login')

  check(errors.length === 0, `sem erros de JavaScript (${errors.length})`)
  console.log('\nE2E comercial concluído.')
} catch (err) {
  console.error(`\n${err.message}`)
  await shot(admin, 'falha-painel').catch(() => undefined)
  await shot(store, 'falha-loja').catch(() => undefined)
  process.exitCode = 1
} finally {
  await browser.close()
}
