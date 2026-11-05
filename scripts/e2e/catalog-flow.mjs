#!/usr/bin/env node
/* global document, innerWidth -- usados dentro de page.evaluate (rodam no navegador) */
/**
 * E2E painel → vitrine (Rodadas 01.C e 02), no navegador real. SOMENTE banco *_test.
 *
 * Pré-requisitos (docs/STOREFRONT.md §Homologação):
 *  - API, loja e painel em execução; a API ligada ao MESMO banco de TEST_DATABASE_URL
 *    (donalinna_test). A administradora de teste é criada nesse banco com senha aleatória
 *    em memória: se a API estiver ligada a outro banco, o login falha e nada é gravado.
 *  - Opcionais: E2E_ADMIN_URL (http://localhost:4173), E2E_STORE_URL (http://localhost:3000),
 *    E2E_BROWSER_CHANNEL (chrome | msedge) ou E2E_BROWSER_PATH, E2E_SCREENSHOTS, E2E_HEADED=1.
 *
 * Usa playwright-core com o Chrome/Edge instalado: não baixa navegadores.
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { ADMIN, STORE, ensureTestAdmin, testPhoto } from './test-env.mjs'

const env = process.env
const SHOTS = env.E2E_SCREENSHOTS ?? 'e2e-screenshots'
mkdirSync(SHOTS, { recursive: true })

const creds = await ensureTestAdmin()
const stamp = Date.now().toString(36)
const name = `Bolsa Teste E2E Ágata ${stamp}`
const slug = `bolsa-teste-e2e-agata-${stamp}`
const sku1 = `E2E-${stamp.toUpperCase()}-PRE`
const sku2 = `E2E-${stamp.toUpperCase()}-CAR`
const photos = {
  preto: await testPhoto([70, 62, 58], 'FOTO DE TESTE · PRETO'),
  caramelo: await testPhoto([190, 130, 85], 'FOTO DE TESTE · CARAMELO'),
}

const launch = env.E2E_BROWSER_PATH
  ? { executablePath: env.E2E_BROWSER_PATH }
  : { channel: env.E2E_BROWSER_CHANNEL ?? 'chrome' }
const browser = await chromium.launch({ ...launch, headless: env.E2E_HEADED !== '1' })
const desktop = await browser.newContext({
  viewport: { width: 1360, height: 900 },
  locale: 'pt-BR',
})
const admin = await desktop.newPage()
const store = await desktop.newPage()
const errors = []
for (const p of [admin, store]) p.on('pageerror', (e) => errors.push(e.message))

let step = 0
async function shot(page, label) {
  const file = join(SHOTS, `${String(++step).padStart(2, '0')}-${label}.png`)
  await page.screenshot({ path: file, fullPage: true })
  console.log(`  📸 ${file}`)
}
function check(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`)
  console.log(`  ✔ ${msg}`)
}
const status = async (path) => (await desktop.request.get(`${STORE}${path}`)).status()
const productUrl = () => `${STORE}/bolsas/${slug}`
async function adminConfirm(button) {
  await admin.getByRole('dialog').getByRole('button', { name: button, exact: true }).click()
}

try {
  console.log('1. Login no painel')
  await admin.goto(`${ADMIN}/`)
  await admin.getByLabel('E-mail').fill(creds.email)
  await admin.getByLabel('Senha', { exact: true }).fill(creds.password)
  await admin.getByRole('button', { name: 'Entrar' }).click()
  await admin.getByTestId('admin-name').waitFor()
  check(true, 'sessão aberta (banco de teste confirmado)')

  console.log('2. Cadastro da bolsa de teste com duas cores e fotos por cor')
  await admin.goto(`${ADMIN}/#/produtos/novo`)
  await admin.getByLabel(/^Nome \*/).fill(name)
  check((await admin.getByLabel(/slug/).inputValue()) === slug, 'slug gerado sem acentos')
  await admin.getByLabel(/Preço de venda/).fill('259,90')
  await admin
    .getByLabel(/Descrição completa/)
    .fill('Bolsa de TESTE criada pelo E2E. Não é um produto real.')
  await admin.getByLabel(/^Cor \*/).fill('Preto')
  await admin.getByLabel(/^SKU \*/).fill(sku1)
  await admin.getByLabel(/Peso embalada/).fill('650')
  await admin.getByLabel(/Altura da embalagem/).fill('250')
  await admin.getByLabel(/Largura da embalagem/).fill('320')
  await admin.getByLabel(/Comprimento da embalagem/).fill('120')
  await admin.getByLabel(/Estoque inicial desta cor/).fill('2')
  await admin.getByRole('button', { name: 'Cadastrar bolsa' }).click()
  await admin.getByText(/Bolsa cadastrada como rascunho/).waitFor()

  await admin.getByRole('button', { name: 'Adicionar cor' }).click()
  const dlg = admin.getByRole('dialog', { name: 'Nova cor' })
  await dlg.getByLabel(/^Cor \*/).fill('Caramelo')
  await dlg.getByLabel(/^SKU \*/).fill(sku2)
  await dlg.getByLabel(/Preço próprio/).fill('279,90')
  await dlg.getByLabel(/Peso embalada/).fill('650')
  await dlg.getByLabel(/Altura da embalagem/).fill('250')
  await dlg.getByLabel(/Largura da embalagem/).fill('320')
  await dlg.getByLabel(/Comprimento da embalagem/).fill('120')
  await dlg.getByLabel(/Estoque inicial desta cor/).fill('0')
  await dlg.getByRole('button', { name: 'Salvar' }).click()
  await dlg.waitFor({ state: 'detached' })

  await admin.getByLabel('Adicionar fotos').setInputFiles([
    { name: 'preto.jpg', mimeType: 'image/jpeg', buffer: photos.preto },
    { name: 'caramelo.jpg', mimeType: 'image/jpeg', buffer: photos.caramelo },
  ])
  const colorSelects = admin.getByLabel('Cor da foto')
  await colorSelects.nth(0).selectOption({ label: 'Preto' })
  await colorSelects.nth(1).selectOption({ label: 'Caramelo' })
  const alts = admin.getByLabel(/Descrição da foto/)
  await alts.nth(0).fill(`${name} preta (foto de teste)`)
  await alts.nth(1).fill(`${name} caramelo (foto de teste)`)
  await admin.getByRole('button', { name: /Enviar 2 foto/ }).click()
  await admin.getByText('2 foto(s) enviada(s).').waitFor()
  check(true, 'duas cores (Caramelo com preço próprio e sem estoque) e duas fotos por cor')

  console.log('3. Rascunho não aparece; publicação disponibiliza')
  check((await status(`/bolsas/${slug}`)) === 404, 'rascunho: 404 na loja')
  await admin.getByRole('button', { name: 'Publicar na loja' }).click()
  await adminConfirm('Publicar')
  await admin.getByText('Bolsa publicada na loja.').waitFor()

  console.log('4. Localização na vitrine: busca sem acento e filtro por cor')
  await store.goto(`${STORE}/`)
  await store.getByRole('search').first().getByRole('searchbox').fill(`e2e agata ${stamp}`)
  await store.getByRole('search').first().getByRole('searchbox').press('Enter')
  await store
    .getByRole('link', { name: new RegExp(`Bolsa Teste E2E Ágata ${stamp}`) })
    .first()
    .waitFor()
  check(store.url().includes(`q=e2e+agata+${stamp}`), 'busca "agata" (sem acento) encontra "Ágata"')
  const listUrl = store.url()
  // A pessoa toca no rótulo (o rádio é visualmente oculto, mas acessível).
  await store
    .getByRole('complementary', { name: 'Filtros' })
    .locator('label', { hasText: /^Caramelo/ })
    .click()
  await store.waitForURL(/cor=Caramelo/)
  await store
    .getByRole('link', { name: new RegExp(stamp) })
    .first()
    .waitFor()
  check(true, 'filtro por cor aplicado na URL (link compartilhável)')
  await store
    .getByRole('complementary', { name: 'Filtros' })
    .getByRole('checkbox', { name: 'Somente disponíveis' })
    .check()
  await store.waitForURL(/disponivel=1/)
  await store.getByText('Nenhuma bolsa encontrada').waitFor()
  check(true, 'Caramelo + "somente disponíveis" → nenhum resultado (cor sem estoque)')
  await shot(store, 'loja-filtros-combinados')
  await store.goBack()
  await store.waitForURL(
    (u) => u.searchParams.get('cor') === 'Caramelo' && !u.searchParams.has('disponivel'),
  )
  await store.goBack()
  await store.waitForURL((u) => !u.searchParams.has('cor'))
  const params = (u) => JSON.stringify([...new URL(u).searchParams].sort())
  check(
    params(store.url()) === params(listUrl),
    'voltar do navegador restaura os filtros anteriores',
  )

  console.log('5. Página da bolsa e seleção de cor')
  await store.goto(productUrl())
  await store.getByRole('heading', { level: 1, name }).waitFor()
  check((await store.textContent('body')).includes('259,90'), 'preço R$ 259,90 (Preto, disponível)')
  check(await store.getByText('Disponível', { exact: true }).isVisible(), 'Preto disponível')
  await store.locator('label', { has: store.getByRole('radio', { name: /Caramelo/ }) }).click()
  await store.waitForURL(new RegExp(`cor=${sku2}`))
  await store.getByText('Esgotada nesta cor').waitFor()
  check((await store.textContent('body')).includes('279,90'), 'Caramelo: preço próprio R$ 279,90')
  const mainAlt = await store
    .getByRole('region', { name: 'Fotos da bolsa' })
    .locator('img')
    .first()
    .getAttribute('alt')
  check(/caramelo/i.test(mainAlt ?? ''), 'foto principal trocou para a da cor Caramelo')
  check(
    !/comprar|adicionar ao carrinho|frete grátis/i.test(await store.textContent('body')),
    'sem compra/frete simulados',
  )
  await shot(store, 'loja-bolsa-cor-caramelo')

  console.log('6. Alteração administrativa refletida na vitrine')
  await admin.getByLabel(/^Nome \*/).fill(`${name} Editada`)
  await admin.getByLabel(/Preço de venda/).fill('249,90')
  await admin.getByRole('button', { name: 'Salvar alterações' }).click()
  await admin.getByText('Alterações salvas.').waitFor()
  await store.goto(productUrl())
  await store
    .getByRole('heading', { level: 1, name: `${name} Editada` })
    .waitFor({ timeout: 10_000 })
  check(
    (await store.textContent('body')).includes('249,90'),
    'novo nome e novo preço visíveis imediatamente (revalidação)',
  )

  console.log('7. Estoque zerado pelo painel → indisponível na vitrine')
  await admin.goto(`${ADMIN}/#/estoque`)
  await admin.getByLabel('Buscar').fill(sku1)
  const row = admin.getByRole('row', { name: new RegExp(sku1) })
  await row.getByRole('button', { name: 'Movimentar' }).click()
  const mv = admin.getByRole('dialog', { name: 'Movimentar estoque' })
  await mv.getByLabel(/Tipo/).selectOption('loss')
  await mv.getByLabel(/Quantidade/).fill('2')
  await mv.getByLabel(/Motivo/).fill('Teste E2E: zerar estoque')
  await mv.getByRole('button', { name: 'Registrar movimentação' }).click()
  await admin.getByText(/0 disponível/).waitFor()
  await store.goto(productUrl())
  await store.getByText('Esgotada nesta cor').waitFor()
  await store.goto(`${STORE}/bolsas?q=${stamp}&disponivel=1`)
  await store.getByText('Nenhuma bolsa encontrada').waitFor()
  check(true, 'sem estoque: "Esgotada" na página e fora de "somente disponíveis"')

  console.log('8. Celular (390 px): filtros, galeria e menu')
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
  })
  const m = await mobile.newPage()
  m.on('pageerror', (e) => errors.push(e.message))
  await m.goto(`${STORE}/bolsas?q=${stamp}`)
  await m.locator('main summary', { hasText: 'Filtrar e ordenar' }).click()
  await m.getByRole('button', { name: 'Ver resultados' }).waitFor()
  check(
    (await m.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0,
    'sem rolagem horizontal no catálogo',
  )
  await shot(m, 'celular-filtros-abertos')
  await m.goto(productUrl())
  await m.getByRole('button', { name: /Ver foto 2 de 2/ }).click()
  check(
    (await m.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0,
    'sem rolagem horizontal na bolsa',
  )
  await shot(m, 'celular-bolsa')
  await m.locator('header summary').click()
  await m
    .getByRole('navigation', { name: 'Principal (celular)' })
    .getByRole('link', { name: 'Coleções' })
    .click()
  await m.waitForURL(/\/colecoes$/)
  check(
    !(await m.locator('header details').evaluate((d) => d.open)),
    'menu fecha sozinho após navegar',
  )
  await mobile.close()

  console.log('9. Despublicação remove da vitrine')
  await admin.goto(`${ADMIN}/#/produtos`)
  await admin.getByRole('button', { name: new RegExp(`${name} Editada`) }).click()
  await admin.getByRole('button', { name: 'Retirar da loja' }).click()
  await adminConfirm('Retirar da loja')
  await admin.getByText('Status atualizado.').waitFor()
  check((await status(`/bolsas/${slug}`)) === 404, 'página da bolsa: 404')
  await store.goto(`${STORE}/bolsas?q=${stamp}`)
  await store.getByText('Nenhuma bolsa encontrada').waitFor()
  check(true, 'não aparece mais na listagem nem na busca')

  console.log('10. Logout limpa o formulário de login')
  await admin.getByRole('button', { name: 'Sair' }).click()
  await admin.getByText('Você saiu do painel.').waitFor()
  check((await admin.getByLabel('E-mail').inputValue()) === '', 'e-mail vazio após sair')
  check(
    (await admin.getByLabel('Senha', { exact: true }).inputValue()) === '',
    'senha vazia após sair',
  )

  check(errors.length === 0, `sem erros de JavaScript nas páginas (${errors.length})`)
  console.log(
    `\nE2E OK — "${name}" (${slug}): criada, publicada, filtrada, editada, esgotada e retirada.`,
  )
} catch (err) {
  await shot(admin, 'falha-painel').catch(() => {})
  await shot(store, 'falha-loja').catch(() => {})
  console.error(`\n${err.message}`)
  if (errors.length) console.error('Erros de página:', errors)
  process.exitCode = 1
} finally {
  await browser.close()
}
