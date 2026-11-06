#!/usr/bin/env node
/* global window, document -- usados dentro de page.evaluate (rodam no navegador) */
/**
 * E2E do frete (Rodada 05), em navegador real. SOMENTE banco *_test e provedor SIMULADO
 * (MELHOR_ENVIO_ENV=fake na API) — isto não é homologação com o Melhor Envio real.
 *
 *  1 abrir a loja · 2 escolher bolsa · 3 adicionar · 4 informar CEP de teste · 5 cotar ·
 *  6 ver modalidades · 7 escolher · 8 ir ao checkout · 9 identificação de teste ·
 *  10 conferir entrega e modalidade · 11 revisão · 12 subtotal, desconto, frete e total ·
 *  13 trocar o CEP invalida a modalidade · 14 trocar a quantidade exige nova cotação ·
 *  15 nenhum botão de pagamento · 16 nenhum pedido, pagamento, reserva ou etiqueta no banco.
 * Celular: adicionar, cotar, escolher e conferir a etapa de entrega.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { STORE, adminApi, testDatabaseUrl } from './test-env.mjs'

const env = process.env
const API = env.E2E_API_URL ?? 'http://127.0.0.1:3333'
const SHOTS = env.E2E_SCREENSHOTS ?? 'e2e-screenshots'
mkdirSync(SHOTS, { recursive: true })
const pg = createRequire(fileURLToPath(new URL('../../apps/api/package.json', import.meta.url)))(
  'pg',
)

const BAG = {
  slug: 'teste-sacola-couro',
  name: 'Bolsa Teste Sacola Couro',
  color: 'Preto',
  sku: 'TST-SACOLA-PRE',
}
const COUPON = 'E2ETESTE10'
// CEPs e dados FICTÍCIOS de teste.
const CEP_A = '30130010'
const CEP_B = '01310100'
const FAKE = {
  name: 'Cliente Teste Frete',
  email: 'frete.e2e@teste.local',
  street: 'Rua Fictícia de Teste',
  number: '45',
  district: 'Bairro Teste',
  city: 'Cidade Teste',
  uf: 'MG',
}

async function snapshot() {
  const client = new pg.Client({ connectionString: testDatabaseUrl() })
  await client.connect()
  try {
    const one = async (sql) => (await client.query(sql)).rows[0]
    return {
      reservations: (await one('SELECT count(*)::int AS n FROM stock_reservations')).n,
      movements: (await one('SELECT count(*)::int AS n FROM inventory_movements')).n,
      stock: await one(
        'SELECT sum(on_hand)::int AS on_hand, sum(reserved)::int AS reserved FROM inventory',
      ),
      coupon: await one(`SELECT updated_at::text FROM coupons WHERE code = '${COUPON}'`),
      commerceTables: (
        await client.query(
          `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
           AND table_name ~* '(order|pedido|payment|pagamento|label|etiqueta|shipment|cart|sacola)'`,
        )
      ).rows.map((r) => r.table_name),
    }
  } finally {
    await client.end()
  }
}

async function ensureCoupon(call) {
  const list = await call('GET', `/v1/admin/coupons?q=${COUPON}`)
  let c = list.json.data.find((x) => x.code === COUPON)
  if (!c)
    c = (
      await call('POST', '/v1/admin/coupons', {
        code: COUPON,
        type: 'percent',
        percentOff: 10,
        description: 'Cupom de TESTE do E2E',
      })
    ).json.data
  if (c.status !== 'active') await call('POST', `/v1/admin/coupons/${c.id}/activate`)
  return c.id
}

/** Valores oficiais direto na API, para comparar com a tela. */
async function official(cep, quantity = 1) {
  const items = [{ productSlug: BAG.slug, sku: BAG.sku, quantity }]
  const ship = await (
    await fetch(`${API}/v1/store/shipping/quote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cep, items }),
    })
  ).json()
  const opt = ship.data.options[0]
  const cart = await (
    await fetch(`${API}/v1/store/checkout/quote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items,
        couponCode: COUPON,
        shipping: { cep, selectionToken: opt.selectionToken },
      }),
    })
  ).json()
  return { opt, cart: cart.data }
}

const { call } = await adminApi()
const couponId = await ensureCoupon(call)
const before = await snapshot()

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
const sentToApi = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (r) => {
  if (r.url().startsWith(API) && r.method() === 'POST') sentToApi.push(r.postData() ?? '')
})

let n = 0
const shot = async (p, label) => {
  const file = join(SHOTS, `r05-${String(++n).padStart(2, '0')}-${label}.png`)
  await p.screenshot({ path: file, fullPage: true })
  console.log(`  📸 ${file}`)
}
const check = (cond, msg) => {
  if (!cond) throw new Error(`FALHOU: ${msg}`)
  console.log(`  ✔ ${msg}`)
}
const brl = (c) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(c / 100)
const norm = (s) => s.replace(/\s/g, ' ')

try {
  console.log('1–3. Loja, bolsa e sacola')
  await page.goto(`${STORE}/`)
  await page.evaluate(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
  })
  await page.goto(`${STORE}/bolsas/${BAG.slug}?cor=${BAG.sku}`)
  await page.getByRole('heading', { level: 1, name: BAG.name }).waitFor()
  await page.getByRole('button', { name: 'Adicionar à sacola' }).click()
  await page.getByText(/adicionada à sacola/).waitFor()

  console.log('4–6. CEP de teste e modalidades')
  await page.getByTestId('cart-link').click()
  await page.getByRole('heading', { level: 1, name: 'Sacola' }).waitFor()
  await page.getByLabel('Cupom promocional').fill(COUPON)
  await page.getByRole('button', { name: 'Aplicar' }).click()
  await page.getByText('Desconto do cupom (prévia)').waitFor()
  const cepInput = page.getByLabel('CEP de entrega')
  await cepInput.fill('3013')
  await page.getByRole('button', { name: 'Calcular frete' }).click()
  await page.getByText('Informe um CEP válido com 8 dígitos.').waitFor()
  check(true, 'CEP inválido recusado sem consultar')
  await cepInput.fill(CEP_A)
  check((await cepInput.inputValue()) === '30130-010', 'máscara do CEP')
  await page.getByRole('button', { name: 'Calcular frete' }).click()
  const radios = page.getByRole('radio', { name: /Transportadora Simulada/ })
  await radios.first().waitFor()
  check((await radios.count()) === 2, 'modalidades devolvidas pelo servidor')
  check(
    (await page.getByText('Simulação de teste — não é preço real').count()) >= 1,
    'opções marcadas como simulação',
  )
  await shot(page, 'sacola-modalidades')

  console.log('7. Escolher modalidade')
  await radios.first().click()
  await page.getByTestId('total-estimated').waitFor()
  const offA = await official(CEP_A)
  check(
    norm(await page.getByTestId('total-estimated').innerText()) ===
      norm(brl(offA.cart.totalEstimatedCents)),
    `total estimado = servidor (${brl(offA.cart.totalEstimatedCents)})`,
  )
  check(
    offA.cart.totalEstimatedCents ===
      offA.cart.subtotalCents - offA.cart.discountCents + offA.opt.priceCents,
    'total = subtotal − desconto (só produtos) + frete',
  )
  await shot(page, 'sacola-frete-escolhido')

  console.log('8–10. Checkout: identificação e entrega')
  await page.getByRole('link', { name: 'Continuar para identificação' }).click()
  await page.getByLabel('Nome completo').fill(FAKE.name)
  await page.getByLabel('E-mail').fill(FAKE.email)
  await page.getByRole('button', { name: 'Continuar para entrega' }).click()
  await page.getByRole('heading', { name: 'Entrega', exact: true }).waitFor()
  check((await page.getByLabel('CEP').inputValue()) === '30130-010', 'CEP da sacola já preenchido')
  await page.getByTestId('chosen-shipping').waitFor()
  check(
    norm(await page.getByTestId('chosen-shipping').innerText()).includes(
      norm(brl(offA.opt.priceCents)),
    ),
    'modalidade escolhida confirmada pelo servidor',
  )
  await page.getByLabel('Logradouro').fill(FAKE.street)
  await page.getByLabel('Número').fill(FAKE.number)
  await page.getByLabel('Bairro').fill(FAKE.district)
  await page.getByLabel('Cidade').fill(FAKE.city)
  await page.getByLabel('UF').selectOption(FAKE.uf)
  await shot(page, 'checkout-entrega')

  console.log('11–12. Revisão e valores')
  await page.getByRole('button', { name: 'Continuar para revisão' }).click()
  await page.getByRole('heading', { name: 'Revisão', exact: true }).waitFor()
  await page.getByTestId('review-shipping').waitFor()
  const summary = norm(await page.getByTestId('summary').innerText())
  check(
    summary.includes(norm(brl(offA.cart.subtotalCents))),
    `subtotal ${brl(offA.cart.subtotalCents)}`,
  )
  check(
    summary.includes(norm(`− ${brl(offA.cart.discountCents)}`)),
    `desconto ${brl(offA.cart.discountCents)}`,
  )
  check(
    norm(await page.getByTestId('review-shipping').innerText()).includes(
      norm(brl(offA.opt.priceCents)),
    ),
    `frete ${brl(offA.opt.priceCents)}`,
  )
  check(
    norm(await page.getByTestId('total-estimated').innerText()) ===
      norm(brl(offA.cart.totalEstimatedCents)),
    'total estimado da revisão = servidor',
  )
  await shot(page, 'checkout-revisao')

  console.log('13. Trocar o CEP invalida a modalidade')
  await page.getByRole('button', { name: 'Alterar entrega' }).click()
  await page.getByLabel('CEP').fill(CEP_B)
  check(
    (await page.getByTestId('chosen-shipping').count()) === 0,
    'modalidade do CEP anterior descartada',
  )
  check(
    (await page.evaluate(() => window.sessionStorage.getItem('donalinna:frete:v1'))) === null,
    'escolha removida da aba',
  )
  await page.getByRole('button', { name: 'Continuar para revisão' }).click()
  await page.getByText('Calcule o frete e escolha uma modalidade de entrega.').waitFor()
  check(true, 'sem nova modalidade, não avança')
  await page.getByRole('button', { name: 'Calcular frete' }).click()
  await page
    .getByRole('radio', { name: /Transportadora Simulada/ })
    .nth(1)
    .click()
  await page.getByTestId('chosen-shipping').waitFor()
  await page.getByRole('button', { name: 'Continuar para revisão' }).click()
  await page.getByTestId('review-shipping').waitFor()
  const offB = await official(CEP_B)
  const shipB = await (
    await fetch(`${API}/v1/store/shipping/quote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        cep: CEP_B,
        items: [{ productSlug: BAG.slug, sku: BAG.sku, quantity: 1 }],
      }),
    })
  ).json()
  const expectedB = offB.cart.totalBeforeShippingCents + shipB.data.options[1].priceCents
  check(
    norm(await page.getByTestId('total-estimated').innerText()) === norm(brl(expectedB)),
    `novo CEP e nova modalidade: total recalculado no servidor (${brl(expectedB)})`,
  )

  console.log('14. Trocar a quantidade exige nova cotação')
  await page.goto(`${STORE}/sacola`)
  await page.getByTestId('total-estimated').waitFor()
  await page
    .getByRole('button', { name: `Aumentar quantidade de ${BAG.name} (${BAG.color})` })
    .click()
  await page.getByText(/Itens \(2 unidades\)/).waitFor()
  await page.getByText('Calcule novamente').waitFor()
  check((await page.getByTestId('total-estimated').count()) === 0, 'total com frete deixa de valer')
  await page.waitForFunction(() => window.sessionStorage.getItem('donalinna:frete:v1') === null)
  check(true, 'modalidade anterior descartada')
  await page.getByLabel('CEP de entrega').fill(CEP_A)
  await page.getByRole('button', { name: 'Calcular frete' }).click()
  await page.getByTestId('shipping-message').waitFor()
  check(
    /1 bolsa por envio/.test(await page.getByTestId('shipping-message').innerText()),
    'mais de 1 bolsa: pendência de embalagem explicada (sem preço inventado)',
  )
  await shot(page, 'sacola-duas-bolsas')

  console.log('15. Sem pagamento')
  await page
    .getByRole('button', { name: `Diminuir quantidade de ${BAG.name} (${BAG.color})` })
    .click()
  await page.getByText(/Itens \(1 unidade\)/).waitFor()
  await page.goto(`${STORE}/checkout`)
  await page.getByRole('heading', { name: 'Identificação', exact: true }).waitFor()
  check(
    (await page
      .getByRole('button', { name: /finalizar|pagar|confirmar compra|concluir/i })
      .count()) === 0,
    'nenhum botão de pagamento ou finalização',
  )
  const pii = [FAKE.name, FAKE.email, FAKE.street, FAKE.district, FAKE.city]
  check(
    !pii.some((v) => sentToApi.join('\n').includes(v)),
    `nenhum dado pessoal enviado à API (${sentToApi.length} chamadas; só CEP e itens)`,
  )
  const stored = await page.evaluate(
    () =>
      JSON.stringify({ ...window.localStorage }) +
      JSON.stringify({ ...window.sessionStorage }) +
      document.location.href,
  )
  check(!pii.some((v) => stored.includes(v)), 'nenhum dado pessoal guardado no navegador')

  console.log('Celular')
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
  })
  const phone = await mobile.newPage()
  phone.on('pageerror', (e) => errors.push(e.message))
  await phone.goto(`${STORE}/bolsas/${BAG.slug}?cor=${BAG.sku}`)
  await phone.getByRole('button', { name: 'Adicionar à sacola' }).click()
  await phone.getByTestId('cart-link').click()
  await phone.getByLabel('CEP de entrega').fill(CEP_A)
  await phone.getByRole('button', { name: 'Calcular frete' }).click()
  await phone
    .getByRole('radio', { name: /Transportadora Simulada/ })
    .first()
    .click()
  await phone.getByTestId('total-estimated').waitFor()
  await shot(phone, 'celular-sacola-frete')
  await phone.getByRole('link', { name: 'Continuar para identificação' }).click()
  await phone.getByLabel('Nome completo').fill(FAKE.name)
  await phone.getByLabel('E-mail').fill(FAKE.email)
  await phone.getByRole('button', { name: 'Continuar para entrega' }).click()
  await phone.getByTestId('chosen-shipping').waitFor()
  await shot(phone, 'celular-checkout-entrega')

  console.log('16. Nada foi criado no banco')
  const after = await snapshot()
  check(
    JSON.stringify(after) === JSON.stringify(before),
    'reservas, movimentos, estoque e cupom inalterados',
  )
  check(
    after.commerceTables.length === 0,
    'não existem tabelas de pedido, pagamento, etiqueta ou sacola',
  )
  check(errors.length === 0, `sem erros de JavaScript (${errors.length})`)
  console.log('\nE2E do frete concluído (provedor SIMULADO).')
} catch (err) {
  console.error(`\n${err.message}`)
  await shot(page, 'falha').catch(() => undefined)
  process.exitCode = 1
} finally {
  await browser.close()
  await call('POST', `/v1/admin/coupons/${couponId}/deactivate`).catch(() => undefined)
}
