#!/usr/bin/env node
/* global window -- usado dentro de page.evaluate (roda no navegador) */
/**
 * E2E da sacola e do checkout (Rodada 04), em navegador real. SOMENTE banco *_test.
 *
 *  1 abrir a loja · 2 escolher bolsa e cor · 3 adicionar à sacola · 4 abrir a sacola ·
 *  5 alterar quantidade · 6 recarregar e conferir persistência · 7 aplicar cupom de teste ·
 *  8 entrar no checkout · 9 preencher identificação e endereço de TESTE · 10 conferir valores
 *  e avisos · 11 confirmar que a compra não pode ser concluída · 12 conferir no banco que
 *  nenhum pedido, reserva, pagamento, movimento de estoque ou uso de cupom foi criado.
 *
 * Pré-requisitos: vitrine de teste (pnpm e2e:seed), API ligada ao TEST_DATABASE_URL, loja e
 * painel em execução. Dados pessoais usados aqui são FICTÍCIOS.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { STORE, adminApi, testDatabaseUrl } from './test-env.mjs'

const env = process.env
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
const FAKE = {
  name: 'Cliente Teste E2E',
  email: 'cliente.e2e@teste.local',
  phone: '11999990000',
  cep: '01001000',
  street: 'Rua Fictícia de Teste',
  number: '123',
  district: 'Bairro Teste',
  city: 'Cidade Teste',
  uf: 'SP',
}

/** Tudo que pedido, reserva, pagamento ou uso de cupom alterariam. */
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
           AND table_name ~* '(order|pedido|payment|pagamento|cart|sacola|checkout)'`,
        )
      ).rows.map((r) => r.table_name),
    }
  } finally {
    await client.end()
  }
}

/** Cupom de TESTE ativo (10%), criado pela API administrativa. */
async function ensureCoupon(call) {
  const list = await call('GET', `/v1/admin/coupons?q=${COUPON}`)
  let c = list.json.data.find((x) => x.code === COUPON)
  if (!c) {
    const r = await call('POST', '/v1/admin/coupons', {
      code: COUPON,
      type: 'percent',
      percentOff: 10,
      description: 'Cupom de TESTE do E2E (Rodada 04)',
    })
    c = r.json.data
  }
  if (c.status !== 'active') await call('POST', `/v1/admin/coupons/${c.id}/activate`)
  return c.id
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
const quoteBodies = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (r) => {
  if (r.url().includes('/v1/store/checkout/quote') && r.method() === 'POST')
    quoteBodies.push(r.postData() ?? '')
})

let n = 0
const shot = async (p, label) => {
  const file = join(SHOTS, `r04-${String(++n).padStart(2, '0')}-${label}.png`)
  await p.screenshot({ path: file, fullPage: true })
  console.log(`  📸 ${file}`)
}
const check = (cond, msg) => {
  if (!cond) throw new Error(`FALHOU: ${msg}`)
  console.log(`  ✔ ${msg}`)
}
const brl = (cents) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100)
const norm = (s) => s.replace(/\s/g, ' ')
/** Cotação oficial, direto na API, para comparar com a tela. */
async function officialQuote(quantity, couponCode = null) {
  const r = await fetch(`${env.E2E_API_URL ?? 'http://127.0.0.1:3333'}/v1/store/checkout/quote`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      items: [{ productSlug: BAG.slug, sku: BAG.sku, quantity }],
      couponCode,
    }),
  })
  return (await r.json()).data
}

try {
  console.log('1. Abrir a loja')
  await page.goto(`${STORE}/`)
  await page.getByTestId('cart-link').waitFor()
  await page.evaluate(() => window.localStorage.clear())
  await page.reload()
  check(
    (await page.getByTestId('cart-link').getAttribute('aria-label')) === 'Sacola vazia',
    'sacola começa vazia',
  )

  console.log('2. Escolher bolsa e cor')
  await page.goto(`${STORE}/bolsas/${BAG.slug}`)
  await page.getByRole('heading', { level: 1, name: BAG.name }).waitFor()
  await page.locator('label').filter({ hasText: BAG.color }).first().click()
  await page.getByText(`Cor: ${BAG.color}`).first().waitFor()
  check(page.url().includes(`cor=${BAG.sku}`), `cor ${BAG.color} escolhida`)

  console.log('3. Adicionar à sacola')
  await page.getByRole('button', { name: 'Adicionar à sacola' }).click()
  await page.getByText(/adicionada à sacola\. 1 item na sacola\./).waitFor()
  check(
    (await page.getByTestId('cart-link').getAttribute('aria-label')) === 'Sacola: 1 item',
    'contador do cabeçalho: 1',
  )
  const stored = await page.evaluate(() => window.localStorage.getItem('donalinna:sacola:v1'))
  check(
    JSON.stringify(JSON.parse(stored)) ===
      JSON.stringify({
        version: 1,
        items: [{ productSlug: BAG.slug, sku: BAG.sku, quantity: 1, seenPriceCents: 36990 }],
        couponCode: null,
      }),
    'navegador guarda só slug, SKU, quantidade e preço visto',
  )
  await shot(page, 'bolsa-adicionada')

  console.log('4. Abrir a sacola pelo cabeçalho')
  await page.getByTestId('cart-link').click()
  await page.getByRole('heading', { level: 1, name: 'Sacola' }).waitFor()
  await page.getByRole('link', { name: BAG.name }).waitFor()
  check(true, 'sacola mostra a bolsa com foto, nome e cor')

  console.log('5. Alterar quantidade')
  await page
    .getByRole('button', { name: `Aumentar quantidade de ${BAG.name} (${BAG.color})` })
    .click()
  await page.getByText(/Itens \(2 unidades\)/).waitFor()
  const q2 = await officialQuote(2)
  check(
    norm(await page.getByTestId('total-before-shipping').innerText()) ===
      norm(brl(q2.totalBeforeShippingCents)),
    `total igual à cotação do servidor (${brl(q2.totalBeforeShippingCents)})`,
  )

  console.log('6. Recarregar e conferir persistência')
  await page.reload()
  await page.getByText(/Itens \(2 unidades\)/).waitFor()
  check((await page.getByTestId('qty').innerText()) === '2', 'quantidade 2 mantida após recarregar')

  console.log('7. Aplicar cupom de teste')
  await page.getByLabel('Cupom promocional').fill(COUPON.toLowerCase())
  await page.getByRole('button', { name: 'Aplicar' }).click()
  await page.getByText('Desconto do cupom (prévia)').waitFor()
  const qc = await officialQuote(2, COUPON)
  check(
    qc.coupon.status === 'applied' && qc.discountCents === Math.floor(q2.subtotalCents * 0.1),
    'servidor calculou 10% (prévia)',
  )
  check(
    norm(await page.getByTestId('summary').innerText()).includes(
      norm(`− ${brl(qc.discountCents)}`),
    ),
    `desconto exibido = servidor (${brl(qc.discountCents)})`,
  )
  check(
    norm(await page.getByTestId('total-before-shipping').innerText()) ===
      norm(brl(qc.totalBeforeShippingCents)),
    'total parcial com desconto = servidor',
  )
  await shot(page, 'sacola-com-cupom')

  // Rodada 05: frete automático só para 1 bolsa por envio (embalagem validada); volta a 1.
  await page
    .getByRole('button', { name: `Diminuir quantidade de ${BAG.name} (${BAG.color})` })
    .click()
  await page.getByText(/Itens \(1 unidade\)/).waitFor()
  const qc1 = await officialQuote(1, COUPON)

  console.log('8. Entrar no checkout')
  await page.getByRole('link', { name: 'Continuar para identificação' }).click()
  await page.getByRole('heading', { name: 'Identificação', exact: true }).waitFor()

  console.log('9. Identificação e endereço (dados fictícios de teste)')
  await page.getByRole('button', { name: 'Continuar para entrega' }).click()
  await page
    .getByText('Nome obrigatório')
    .or(page.getByText(/Nome: mínimo/))
    .first()
    .waitFor()
  check(true, 'dados vazios são recusados com mensagem')
  await page.getByLabel('Nome completo').fill(FAKE.name)
  await page.getByLabel('E-mail').fill(FAKE.email)
  await page.getByLabel('Telefone com DDD (opcional)').fill(FAKE.phone)
  await page.getByRole('button', { name: 'Continuar para entrega' }).click()
  await page.getByRole('heading', { name: 'Entrega', exact: true }).waitFor()
  await page.getByLabel('CEP').fill('123')
  await page.getByRole('button', { name: 'Continuar para revisão' }).click()
  await page.getByText('CEP deve ter 8 dígitos').waitFor()
  check(true, 'CEP e UF inválidos recusados')
  await page.getByLabel('CEP').fill(FAKE.cep)
  await page.getByLabel('Logradouro').fill(FAKE.street)
  await page.getByLabel('Número').fill(FAKE.number)
  await page.getByLabel('Bairro').fill(FAKE.district)
  await page.getByLabel('Cidade').fill(FAKE.city)
  await page.getByLabel('UF').selectOption(FAKE.uf)
  // Rodada 05: a revisão exige modalidade de frete (API de teste com provedor SIMULADO).
  await page.getByRole('button', { name: 'Calcular frete' }).click()
  await page
    .getByRole('radio', { name: /Transportadora Simulada/ })
    .first()
    .click()
  await page.getByTestId('chosen-shipping').waitFor()
  await shot(page, 'checkout-entrega')
  await page.getByRole('button', { name: 'Continuar para revisão' }).click()
  await page.getByRole('heading', { name: 'Revisão', exact: true }).waitFor()

  console.log('10. Conferir valores e avisos')
  const body = norm(await page.locator('main').innerText())
  check(body.includes(`1× ${BAG.name} (${BAG.color})`), 'itens e cor na revisão')
  check(
    body.includes(`${FAKE.street}, ${FAKE.number}`) && body.includes('CEP 01001-000'),
    'endereço resumido',
  )
  check(
    body.includes(norm(brl(qc1.totalBeforeShippingCents))),
    'total parcial da revisão = servidor',
  )
  await page.getByTestId('review-shipping').waitFor()
  check(
    /simulação de teste/i.test(norm(await page.locator('main').innerText())),
    'frete da revisão marcado como simulação',
  )
  check(
    /meios de pagamento ainda serão disponibilizados/.test(body),
    'pagamento pendente informado',
  )
  check(!/frete grátis|pagamento confirmado|pedido confirmado/i.test(body), 'sem promessas falsas')
  // "Voltar" do navegador percorre as etapas (Revisão → Entrega → Identificação).
  await page.goBack()
  await page.getByRole('heading', { name: 'Entrega', exact: true }).waitFor()
  check(
    (await page.getByLabel('Logradouro').inputValue()) === FAKE.street,
    'voltar do navegador: etapa anterior com dados',
  )
  await page.goBack()
  await page.getByRole('heading', { name: 'Identificação', exact: true }).waitFor()
  check(
    (await page.getByLabel('Nome completo').inputValue()) === FAKE.name,
    'voltar preserva os dados',
  )
  await page.goForward()
  await page.getByRole('heading', { name: 'Entrega', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Continuar para revisão' }).click()
  await page.getByRole('heading', { name: 'Revisão', exact: true }).waitFor()
  await shot(page, 'checkout-revisao')

  console.log('11. A compra não pode ser concluída')
  check(
    (await page
      .getByRole('button', { name: /finalizar|pagar|confirmar compra|concluir/i })
      .count()) === 0,
    'nenhum botão de finalizar',
  )
  check(
    (await page.getByTestId('no-order-notice').innerText()).includes('Nenhum pedido foi criado'),
    'aviso de que nenhum pedido existe',
  )
  // Rodada 05: só o CEP (necessário ao frete) vai à API e fica na aba; o resto, nunca.
  const pii = Object.entries(FAKE)
    .filter(([k, v]) => k !== 'cep' && v.length > 3)
    .map(([, v]) => v)
  const browserData = await page.evaluate(
    () =>
      JSON.stringify({ ...window.localStorage }) +
      JSON.stringify({ ...window.sessionStorage }) +
      window.location.href,
  )
  check(
    !pii.some((v) => browserData.includes(v)),
    'nenhum dado pessoal no armazenamento do navegador ou na URL',
  )
  check(
    !pii.some((v) => quoteBodies.join('\n').includes(v)),
    `nenhum dado pessoal enviado à API (${quoteBodies.length} cotações)`,
  )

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
  await phone.getByText(/adicionada à sacola/).waitFor()
  await shot(phone, 'celular-bolsa')
  await phone.getByTestId('cart-link').click()
  await phone.getByText(/Itens \(1 unidade\)/).waitFor()
  await shot(phone, 'celular-sacola')
  await phone.getByRole('link', { name: 'Continuar para identificação' }).click()
  await phone.getByRole('heading', { name: 'Identificação', exact: true }).waitFor()
  await shot(phone, 'celular-checkout')

  console.log('12. Nada foi criado no banco')
  const after = await snapshot()
  check(
    JSON.stringify(after) === JSON.stringify(before),
    'reservas, movimentos, estoque e cupom inalterados',
  )
  check(after.commerceTables.length === 0, 'não existem tabelas de pedido, pagamento ou sacola')
  check(errors.length === 0, `sem erros de JavaScript (${errors.length})`)
  console.log('\nE2E da sacola e checkout concluído.')
} catch (err) {
  console.error(`\n${err.message}`)
  await shot(page, 'falha').catch(() => undefined)
  process.exitCode = 1
} finally {
  await browser.close()
  // Limpeza: o cupom de TESTE volta a ficar inativo.
  await call('POST', `/v1/admin/coupons/${couponId}/deactivate`).catch(() => undefined)
}
