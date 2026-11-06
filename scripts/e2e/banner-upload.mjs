#!/usr/bin/env node
/* global document -- usado dentro de waitForFunction (roda no navegador) */
/**
 * E2E da correção 03.1: upload de imagens do banner pelo seletor NATIVO do navegador.
 * SOMENTE banco *_test (mesmos pré-requisitos de commercial-flow.mjs).
 *
 * Seletor visível → "Selecionar imagem" abre o seletor do sistema → prévia real → envio
 * (JPG computador, PNG celular) → substituição (WebP) → recusas (GIF, > 10 MB) →
 * publicação → home no computador e no celular → limpeza (arquiva o banner de teste).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { ADMIN, STORE, adminApi } from './test-env.mjs'

const env = process.env
const SHOTS = env.E2E_SCREENSHOTS ?? 'e2e-screenshots'
mkdirSync(SHOTS, { recursive: true })
const sharp = createRequire(fileURLToPath(new URL('../../apps/api/package.json', import.meta.url)))(
  'sharp',
)

// Arquivos de TESTE em disco, com nomes reais — como os que a pessoa escolheria no Windows.
const dir = mkdtempSync(join(tmpdir(), 'dl-banner-upload-'))
async function photo(name, w, h, rgb, format, label) {
  const [r, g, b] = rgb
  const svg = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg"><text x="${w / 2}" y="${h / 2}" font-family="sans-serif" font-size="${Math.round(w / 20)}" text-anchor="middle" fill="#fff">${label}</text></svg>`
  const buf = await sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } })
    .composite([{ input: Buffer.from(svg) }])
    .toFormat(format)
    .toBuffer()
  const path = join(dir, name)
  writeFileSync(path, buf)
  return path
}
const files = {
  desktopJpg: await photo(
    'Banner computador.jpg',
    2100,
    900,
    [150, 105, 90],
    'jpeg',
    'TESTE · JPG',
  ),
  mobilePng: await photo('Banner celular.png', 960, 1200, [120, 90, 110], 'png', 'TESTE · PNG'),
  desktopWebp: await photo('Banner novo.webp', 2100, 900, [90, 110, 130], 'webp', 'TESTE · WEBP'),
  gif: join(dir, 'animacao.gif'),
  big: join(dir, 'foto-enorme.jpg'),
}
writeFileSync(files.gif, Buffer.from('GIF89a teste'))
writeFileSync(files.big, Buffer.alloc(11 * 1024 * 1024, 1))

const { creds, call } = await adminApi()
const stamp = Date.now().toString(36)
const title = `Upload de teste ${stamp}`
const created = await call('POST', '/v1/admin/banners', {
  internalName: `E2E upload ${stamp}`,
  title,
  imageAlt: 'Imagem de teste (upload 03.1)',
  placement: 'home_hero',
})
const bannerId = created.json.data.id

const launch = env.E2E_BROWSER_PATH
  ? { executablePath: env.E2E_BROWSER_PATH }
  : { channel: env.E2E_BROWSER_CHANNEL ?? 'chrome' }
const browser = await chromium.launch({ ...launch, headless: env.E2E_HEADED !== '1' })
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'pt-BR' })
const phoneCtx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'pt-BR',
})
const admin = await ctx.newPage()
const errors = []
admin.on('pageerror', (e) => errors.push(e.message))

let n = 0
const shot = async (page, label, locator) => {
  const file = join(SHOTS, `r031-${String(++n).padStart(2, '0')}-${label}.png`)
  await (locator ?? page).screenshot({ path: file, ...(locator ? {} : { fullPage: true }) })
  console.log(`  📸 ${file}`)
}
const check = (cond, msg) => {
  if (!cond) throw new Error(`FALHOU: ${msg}`)
  console.log(`  ✔ ${msg}`)
}
const card = (slot) =>
  admin.locator('section').filter({
    has: admin.getByRole('heading', {
      name: slot === 'desktop' ? /Imagem principal \(computador\)/ : /Imagem para celular/,
    }),
  })
/** Botão visível → seletor nativo do sistema (evento filechooser do navegador). */
async function choose(slot, path) {
  const [chooser] = await Promise.all([
    admin.waitForEvent('filechooser', { timeout: 5000 }),
    card(slot)
      .getByRole('button', { name: /Selecionar imagem|Escolher outra imagem/ })
      .click(),
  ])
  await chooser.setFiles(path)
}
const sendBtn = (slot) =>
  admin.getByRole('button', {
    name: `Enviar imagem para ${slot === 'desktop' ? 'computador' : 'celular'}`,
  })

try {
  console.log('1. Login (OWNER) e editor do banner')
  await admin.goto(`${ADMIN}/`)
  await admin.getByLabel('E-mail').fill(creds.email)
  await admin.getByLabel('Senha', { exact: true }).fill(creds.password)
  await admin.getByRole('button', { name: 'Entrar' }).click()
  await admin.getByTestId('admin-name').waitFor()
  await admin.goto(`${ADMIN}/#/banners/${bannerId}`)
  const select = card('desktop').getByRole('button', { name: 'Selecionar imagem' })
  await select.scrollIntoViewIfNeeded()
  check(await select.isVisible(), 'botão "Selecionar imagem" visível')
  check(await select.isEnabled(), 'botão habilitado para OWNER')
  check(await sendBtn('desktop').isDisabled(), '"Enviar" desabilitado sem arquivo')
  const box = await select.boundingBox()
  const hit = await admin.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.textContent ?? null,
    [box.x + box.width / 2, box.y + box.height / 2],
  )
  check(hit === 'Selecionar imagem', 'nenhum elemento sobreposto ao botão')
  await shot(admin, 'seletor-vazio', card('desktop'))

  console.log('2. JPG no computador pelo seletor nativo, com prévia')
  await choose('desktop', files.desktopJpg)
  await admin.getByText(/Banner computador\.jpg · \d+ KB · 2100×900 px/).waitFor()
  const preview = admin.getByAltText('Pré-visualização da imagem selecionada (ainda não enviada)')
  check(
    await preview.evaluate((i) => i.complete && i.naturalWidth === 2100),
    'prévia real do arquivo (2100 px)',
  )
  check(await sendBtn('desktop').isEnabled(), '"Enviar" habilitado com arquivo válido')
  await shot(admin, 'jpg-selecionado', card('desktop'))
  await sendBtn('desktop').click()
  await admin.getByText('Imagem para computador enviada.').waitFor()
  check(true, 'JPG enviado (mensagem de sucesso)')

  console.log('3. PNG no celular')
  await choose('mobile', files.mobilePng)
  await sendBtn('mobile').click()
  await admin.getByText('Imagem para celular enviada.').waitFor()
  check(true, 'PNG enviado')

  console.log('4. Recusas no navegador')
  await choose('desktop', files.gif)
  await admin.getByText(/Formato não aceito/).waitFor()
  check(await sendBtn('desktop').isDisabled(), 'GIF recusado; envio bloqueado')
  await choose('desktop', files.big)
  await admin.getByText(/maior que 10 MB/).waitFor()
  check(await sendBtn('desktop').isDisabled(), 'arquivo de 11 MB recusado; envio bloqueado')
  await shot(admin, 'recusa-tamanho', card('desktop'))

  console.log('5. Substituir por WebP')
  let api = await call('GET', `/v1/admin/banners/${bannerId}`)
  const before = api.json.data.desktopImage.storageKey
  await choose('desktop', files.desktopWebp)
  await sendBtn('desktop').click()
  await admin.getByText('Imagem para computador enviada.').waitFor()
  api = await call('GET', `/v1/admin/banners/${bannerId}`)
  const after = api.json.data.desktopImage.storageKey
  check(
    after !== before && /^banners\/[0-9a-f-]{36}\.webp$/.test(after),
    'imagem substituída na API',
  )
  const oldMedia = await (
    await ctx.request.get(api.json.data.desktopImage.url.replace(after, before))
  ).status()
  check(oldMedia === 404, 'arquivo antigo apagado do armazenamento')
  await shot(admin, 'painel-depois-do-envio')

  console.log('6. Publicar e conferir a home')
  await admin.getByRole('button', { name: 'Publicar na loja' }).click()
  await admin.getByRole('dialog').getByRole('button', { name: 'Publicar', exact: true }).click()
  await admin.getByText('Na loja agora').first().waitFor()
  const store = await ctx.newPage()
  let found = false
  for (let i = 0; i < 20 && !found; i++) {
    await store.goto(`${STORE}/`)
    found = (await store.getByText(title, { exact: true }).count()) > 0
    if (!found) await store.waitForTimeout(500)
  }
  check(found, 'banner publicado aparece na home (computador)')
  await store.waitForFunction(() =>
    [...document.querySelectorAll('picture img')].every((i) => i.complete && i.naturalWidth > 0),
  )
  const desktopSrc = await store
    .locator('picture img')
    .first()
    .evaluate((i) => i.currentSrc)
  check(decodeURIComponent(desktopSrc).includes(after), 'home usa a imagem WebP enviada')
  await shot(store, 'home-computador', store.locator('main section').first())
  const phone = await phoneCtx.newPage()
  await phone.goto(`${STORE}/`)
  await phone.getByText(title, { exact: true }).waitFor()
  await phone.waitForFunction(() =>
    [...document.querySelectorAll('picture img')].every((i) => i.complete && i.naturalWidth > 0),
  )
  const phoneSrc = await phone
    .locator('picture img')
    .first()
    .evaluate((i) => i.currentSrc)
  const mobileKey = api.json.data.mobileImage.storageKey
  check(decodeURIComponent(phoneSrc).includes(mobileKey), 'celular usa a imagem PNG enviada')
  await shot(phone, 'home-celular', phone.locator('main section').first())

  check(errors.length === 0, `sem erros de JavaScript (${errors.length})`)
  console.log('\nUpload de banners: OK.')
} catch (err) {
  console.error(`\n${err.message}`)
  await shot(admin, 'falha').catch(() => undefined)
  process.exitCode = 1
} finally {
  // Limpeza: o banner de teste sai da loja (arquivado; nada é apagado do histórico).
  await call('POST', `/v1/admin/banners/${bannerId}/archive`).catch(() => undefined)
  await browser.close()
  rmSync(dir, { recursive: true, force: true })
}
