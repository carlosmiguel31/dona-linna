import { ROLE_PERMISSIONS, type AdminRole, type AdminSessionInfo } from '@dona-linna/shared'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/App'
import { browser } from '../src/lib/browser'
import { parseReturnResult } from '../src/lib/melhor-envio-return'

/** Administração comercial com fetch simulado (dados de TESTE). Regras reais: integração da API. */

const CSRF = 'csrf-token-de-teste-em-memoria-0000000000000'
const session = (role: AdminRole): AdminSessionInfo => ({
  admin: {
    id: 'a1',
    name: 'Carla Teste',
    email: 'carla@teste.local',
    role,
    permissions: [...ROLE_PERMISSIONS[role]],
  },
  session: {
    id: 's1',
    createdAt: '2026-11-05T10:00:00Z',
    expiresAt: '2026-11-05T22:00:00Z',
    idleExpiresAt: '2026-11-05T10:30:00Z',
  },
  csrfToken: CSRF,
})

const BANNER_ID = '00000000-0000-4000-8000-0000000000b1'
const banner = (over: Record<string, unknown> = {}) => ({
  id: BANNER_ID,
  internalName: 'Home teste',
  title: 'Título teste',
  subtitle: null,
  ctaLabel: null,
  ctaHref: null,
  desktopImage: null,
  mobileImage: null,
  imageAlt: null,
  placement: 'home_hero',
  priority: 0,
  status: 'draft',
  startsAt: null,
  endsAt: null,
  publishedAt: null,
  live: false,
  campaign: null,
  createdAt: '2026-11-05T10:00:00Z',
  updatedAt: '2026-11-05T10:00:00Z',
  ...over,
})
const settings = {
  publicStoreName: 'Dona Linna',
  publicTagline: null,
  publicAbout: null,
  publicEmail: null,
  publicWhatsapp: null,
  publicInstagram: null,
  publicAddress: null,
  publicFooterNote: null,
  publicAnnouncement: null,
  announcementActive: false,
  showPurchaseInfo: true,
  internalVisible: true,
  internalNotificationEmail: null,
  internalNotes: null,
  updatedAt: '2026-11-05T10:00:00Z',
}
const contentPage = (over: Record<string, unknown> = {}) => ({
  key: 'entrega',
  path: '/politica-de-entrega',
  title: 'Política de entrega',
  body: '',
  status: 'draft',
  publishedAt: null,
  approvedAt: null,
  approvedBy: null,
  updatedAt: '2026-11-05T10:00:00Z',
  ...over,
})

let role: AdminRole = 'OWNER'
type Reply = { status: number; body?: unknown } | 'network'
let routes: Record<string, (init: RequestInit, url: string) => Reply>
let calls: { url: string; init: RequestInit }[]

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

function route(method: string, url: string) {
  const path = url.replace(/^\/api/, '').split('?')[0]!
  return routes[`${method} ${path}`]
}

beforeEach(() => {
  role = 'OWNER'
  window.location.hash = ''
  calls = []
  routes = {
    'GET /v1/admin/auth/session': () => ({ status: 200, body: { data: session(role) } }),
    'GET /v1/admin/catalog/summary': () => ({
      status: 200,
      body: {
        data: {
          products: { draft: 0, active: 0, inactive: 0 },
          activeVariants: 0,
          activeVariantsOutOfStock: 0,
        },
      },
    }),
    'GET /v1/admin/banners': () => ({ status: 200, body: { data: [banner()] } }),
    [`GET /v1/admin/banners/${BANNER_ID}`]: () => ({ status: 200, body: { data: banner() } }),
    'GET /v1/admin/campaigns': () => ({ status: 200, body: { data: [] } }),
    'GET /v1/admin/coupons': () => ({ status: 200, body: { data: [] } }),
    'GET /v1/admin/products': () => ({
      status: 200,
      body: { data: [], pagination: { page: 1, pageSize: 100, total: 0, totalPages: 0 } },
    }),
    'GET /v1/admin/collections': () => ({ status: 200, body: { data: [] } }),
    'GET /v1/admin/settings': () => ({
      status: 200,
      body: {
        data: role === 'OWNER' ? settings : { ...settings, internalVisible: false },
      },
    }),
    'GET /v1/admin/pages': () => ({ status: 200, body: { data: [contentPage()] } }),
    'GET /v1/admin/shipping/status': () => ({
      status: 200,
      body: {
        data: {
          provider: 'sandbox',
          host: 'https://sandbox.melhorenvio.com.br',
          configured: false,
          missing: ['SHIPPING_ORIGIN_CEP'],
          originCep: null,
          strategy: 'single_unit_only',
          services: [],
          ttlSeconds: 900,
          token: { source: 'none', expiresAt: null, refreshable: false },
          connection: { state: 'not_connected', expiresAt: null, autoRefresh: false },
          oauth: { available: true, missing: [], blocked: null },
        },
      },
    }),
    'GET /v1/admin/pages/entrega': () => ({ status: 200, body: { data: contentPage() } }),
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init })
      const r = route(init.method ?? 'GET', url)
      const reply = r
        ? r(init, url)
        : { status: 404, body: { error: { code: 'NOT_FOUND', message: 'x' } } }
      if (reply === 'network') throw new TypeError('Failed to fetch')
      return json(reply.status, reply.body)
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

const go = async (hash: string) => {
  await act(async () => {
    window.location.hash = hash
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
}
const headerOf = (c: { init: RequestInit }, name: string) =>
  (c.init.headers as Record<string, string>)[name]

const start = async (hash: string, as: AdminRole = 'OWNER') => {
  role = as
  render(<App showComponentGallery={false} />)
  await screen.findByTestId('admin-name')
  await go(hash)
}
const sent = (method: string, path: string) =>
  calls.filter((c) => (c.init.method ?? 'GET') === method && c.url.includes(path))
const bodyOf = (c: { init: RequestInit }) => JSON.parse(String(c.init.body))

describe('navegação comercial por papel', () => {
  it('VIEWER: banners, campanhas, cupons e configurações só leitura', async () => {
    await start('/banners', 'VIEWER')
    expect(await screen.findByRole('heading', { name: 'Banners' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Novo banner' })).not.toBeInTheDocument()
    expect(screen.getByText('Somente leitura')).toBeInTheDocument()
    await go('/cupons')
    expect(await screen.findByRole('heading', { name: 'Cupons' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Novo cupom' })).not.toBeInTheDocument()
    await go('/cupons/novo')
    expect(await screen.findByRole('heading', { name: 'Acesso negado' })).toBeInTheDocument()
    await go('/configuracoes')
    expect(await screen.findByRole('heading', { name: 'Configurações' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Salvar configurações' })).not.toBeInTheDocument()
    expect(screen.getByText(/visíveis apenas para a proprietária/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Observações internas')).not.toBeInTheDocument()
  })

  it('MANAGER: cria banners e cupons, mas não altera configurações nem páginas', async () => {
    await start('/banners', 'MANAGER')
    expect(await screen.findByRole('button', { name: 'Novo banner' })).toBeInTheDocument()
    await go('/cupons')
    expect(await screen.findByRole('button', { name: 'Novo cupom' })).toBeInTheDocument()
    await go('/configuracoes')
    await screen.findByRole('heading', { name: 'Configurações' })
    expect(screen.queryByRole('button', { name: 'Salvar configurações' })).not.toBeInTheDocument()
    await go('/paginas/entrega')
    expect(await screen.findByText(/Somente a proprietária edita/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Publicar na loja' })).not.toBeInTheDocument()
  })

  it('itens de marketing aparecem no menu; pedidos seguem desabilitados', async () => {
    await start('', 'OWNER')
    const nav = screen.getByRole('navigation', { name: 'Administração' })
    for (const name of [
      'Banners',
      'Campanhas',
      'Cupons',
      'Configurações',
      'Páginas institucionais',
    ])
      expect(within(nav).getByRole('button', { name })).toBeEnabled()
    expect(within(nav).getByRole('button', { name: /Pedidos/ })).toBeDisabled()
  })
})

describe('banners', () => {
  it('publicar exige imagem e texto alternativo', async () => {
    await start(`/banners/${BANNER_ID}`)
    expect(await screen.findByText(/Para publicar, falta: imagem principal/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publicar na loja' })).toBeDisabled()
  })

  it('publica com confirmação e token CSRF; atualiza o status', async () => {
    const ready = banner({
      desktopImage: { url: 'http://fotos.teste/d.webp', storageKey: 'banners/x.webp' },
      imageAlt: 'Foto',
    })
    routes[`GET /v1/admin/banners/${BANNER_ID}`] = () => ({ status: 200, body: { data: ready } })
    routes[`POST /v1/admin/banners/${BANNER_ID}/publish`] = () => ({
      status: 200,
      body: { data: { ...ready, status: 'published', live: true } },
    })
    await start(`/banners/${BANNER_ID}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Publicar na loja' }))
    const dialog = await screen.findByRole('dialog')
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Publicar' })))
    await waitFor(() => expect(sent('POST', '/publish')).toHaveLength(1))
    expect(headerOf(sent('POST', '/publish')[0]!, 'x-csrf-token')).toBe(CSRF)
    expect(await screen.findByText('Na loja agora')).toBeInTheDocument()
  })

  it('destino perigoso é recusado no navegador (e a API recusa de novo)', async () => {
    await start(`/banners/${BANNER_ID}`)
    fireEvent.change(await screen.findByLabelText('Texto do botão'), { target: { value: 'Ver' } })
    fireEvent.change(screen.getByLabelText('Destino do botão'), {
      target: { value: 'javascript:alert(1)' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }))
    expect(await screen.findByText(/Use um caminho da loja/)).toBeInTheDocument()
    expect(sent('PATCH', '/banners/')).toHaveLength(0)
  })

  it('datas digitadas no horário de Brasília são enviadas em UTC', async () => {
    routes[`PATCH /v1/admin/banners/${BANNER_ID}`] = (init) => ({
      status: 200,
      body: { data: banner({ ...JSON.parse(String(init.body)) }) },
    })
    await start(`/banners/${BANNER_ID}`)
    fireEvent.change(await screen.findByLabelText('Início'), {
      target: { value: '2026-12-01T09:00' },
    })
    fireEvent.change(screen.getByLabelText('Término'), { target: { value: '2026-12-31T23:59' } })
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' })),
    )
    await waitFor(() => expect(sent('PATCH', '/banners/')).toHaveLength(1))
    expect(bodyOf(sent('PATCH', '/banners/')[0]!)).toMatchObject({
      startsAt: '2026-12-01T12:00:00.000Z',
      endsAt: '2027-01-01T02:59:00.000Z',
    })
  })

  it('pré-visualização mostra o texto como texto (sem HTML)', async () => {
    routes[`GET /v1/admin/banners/${BANNER_ID}`] = () => ({
      status: 200,
      body: { data: banner({ title: '<img src=x onerror=alert(1)>' }) },
    })
    await start(`/banners/${BANNER_ID}`)
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })
})

describe('cupons', () => {
  it('aviso de "sem checkout" sempre visível; percentual acima do limite é recusado', async () => {
    await start('/cupons/novo')
    expect(await screen.findAllByText(/a loja ainda não tem checkout/)).not.toHaveLength(0)
    fireEvent.change(screen.getByLabelText('Código *'), { target: { value: 'teste 10' } })
    fireEvent.change(screen.getByLabelText('Percentual *'), { target: { value: '95' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar cupom (inativo)' }))
    expect(await screen.findByText(/Percentual máximo: 90%/)).toBeInTheDocument()
    expect(sent('POST', '/coupons')).toHaveLength(0)
  })

  it('valor fixo maior que a compra mínima é inconsistente', async () => {
    await start('/cupons/novo')
    fireEvent.change(await screen.findByLabelText('Código *'), { target: { value: 'FIXO' } })
    fireEvent.change(screen.getByLabelText('Tipo *'), { target: { value: 'fixed' } })
    fireEvent.change(screen.getByLabelText('Valor do desconto (R$) *'), {
      target: { value: '50,00' },
    })
    fireEvent.change(screen.getByLabelText('Compra mínima (R$)'), { target: { value: '30,00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar cupom (inativo)' }))
    expect(await screen.findByText(/não pode ser maior que o valor mínimo/)).toBeInTheDocument()
    expect(sent('POST', '/coupons')).toHaveLength(0)
  })

  it('cria com código normalizado e valores em centavos; nenhum desconto final vem do navegador', async () => {
    routes['POST /v1/admin/coupons'] = () => ({ status: 201, body: { data: { id: 'c1' } } })
    await start('/cupons/novo')
    fireEvent.change(await screen.findByLabelText('Código *'), {
      target: { value: ' bem vinda10 ' },
    })
    fireEvent.change(screen.getByLabelText('Percentual *'), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText('Compra mínima (R$)'), { target: { value: '199,90' } })
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Criar cupom (inativo)' })),
    )
    await waitFor(() => expect(sent('POST', '/coupons')).toHaveLength(1))
    const body = bodyOf(sent('POST', '/coupons')[0]!)
    expect(body).toMatchObject({
      code: 'BEMVINDA10',
      type: 'percent',
      percentOff: 10,
      minOrderCents: 19990,
    })
    expect(body).not.toHaveProperty('discountCents')
    expect(body).not.toHaveProperty('status')
  })
})

describe('configurações e páginas', () => {
  it('OWNER salva só campos conhecidos (sem segredos), com CSRF', async () => {
    routes['PUT /v1/admin/settings'] = (init) => ({
      status: 200,
      body: { data: { ...settings, ...JSON.parse(String(init.body)) } },
    })
    await start('/configuracoes')
    fireEvent.change(await screen.findByLabelText('Instagram'), {
      target: { value: '@donalinna.teste' },
    })
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Salvar configurações' })),
    )
    await waitFor(() => expect(sent('PUT', '/settings')).toHaveLength(1))
    const call = sent('PUT', '/settings')[0]!
    expect(headerOf(call, 'x-csrf-token')).toBe(CSRF)
    const body = bodyOf(call)
    expect(body.publicInstagram).toBe('donalinna.teste')
    expect(Object.keys(body).some((k) => /token|secret|senha|password|key/i.test(k))).toBe(false)
  })

  it('publicar página exige confirmar a aprovação; pré-visualização não interpreta HTML', async () => {
    const saved = contentPage({ body: '## Prazos\n<script>alert(1)</script>' })
    routes['GET /v1/admin/pages/entrega'] = () => ({ status: 200, body: { data: saved } })
    routes['POST /v1/admin/pages/entrega/publish'] = () => ({
      status: 200,
      body: {
        data: {
          ...saved,
          status: 'published',
          approvedAt: '2026-11-05T12:00:00Z',
          approvedBy: { id: 'a1', name: 'Carla Teste' },
        },
      },
    })
    await start('/paginas/entrega')
    expect(await screen.findByRole('heading', { level: 2, name: 'Prazos' })).toBeInTheDocument()
    expect(document.querySelector('script')).toBeNull()
    const publish = screen.getByRole('button', { name: 'Publicar na loja' })
    expect(publish).toBeDisabled()
    fireEvent.click(screen.getByLabelText(/Confirmo que este texto é o oficial/))
    fireEvent.click(publish)
    const dialog = await screen.findByRole('dialog')
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Publicar' })))
    await waitFor(() => expect(sent('POST', '/publish')).toHaveLength(1))
    expect(bodyOf(sent('POST', '/publish')[0]!)).toEqual({ approvalConfirmed: true })
    expect(await screen.findByText('Publicada na loja.')).toBeInTheDocument()
  })
})

/** Simula o navegador lendo a imagem escolhida (jsdom não decodifica imagens). */
function stubImages(width = 2400, height = 1000) {
  let n = 0
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: vi.fn(() => `blob:teste/${++n}`),
      revokeObjectURL: vi.fn(),
    }),
  )
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = width
      naturalHeight = height
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_v: string) {
        setTimeout(() => (width > 0 ? this.onload?.() : this.onerror?.()), 0)
      }
    },
  )
}
const fileOf = (name: string, type: string, bytes = 2048) =>
  new File([new Uint8Array(bytes)], name, { type })
const desktopInput = () => screen.getByLabelText('Imagem para computador') as HTMLInputElement

describe('upload de imagens do banner (correção 03.1)', () => {
  it('seletor visível: botão "Selecionar imagem" abre o seletor nativo do arquivo', async () => {
    stubImages()
    await start(`/banners/${BANNER_ID}`)
    const buttons = await screen.findAllByRole('button', { name: 'Selecionar imagem' })
    expect(buttons).toHaveLength(2) // computador e celular
    const input = desktopInput()
    expect(input.type).toBe('file')
    expect(input.disabled).toBe(false)
    expect(input.accept).toContain('.jpg')
    const click = vi.spyOn(input, 'click')
    fireEvent.click(buttons[0]!)
    expect(click).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Enviar imagem para computador' })).toBeDisabled()
  })

  it.each([
    ['foto.jpg', 'image/jpeg'],
    ['foto.PNG', 'image/png'],
    ['foto.webp', 'image/webp'],
    ['foto.jfif', 'image/jpeg'],
    ['sem-tipo.webp', ''], // Windows sem tipo registrado
  ])('aceita %s: prévia, nome e botão de envio habilitado', async (name, type) => {
    stubImages()
    await start(`/banners/${BANNER_ID}`)
    await screen.findAllByRole('button', { name: 'Selecionar imagem' })
    fireEvent.change(desktopInput(), { target: { files: [fileOf(name, type)] } })
    expect(
      await screen.findByAltText('Pré-visualização da imagem selecionada (ainda não enviada)'),
    ).toHaveAttribute('src', expect.stringMatching(/^blob:/))
    expect(
      screen.getByText(new RegExp(`${name.replace('.', '\\.')} · 2 KB · 2400×1000 px`)),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enviar imagem para computador' })).toBeEnabled()
  })

  it.each([
    ['animacao.gif', 'image/gif', 2048, 'Formato não aceito'],
    ['documento.pdf', 'application/pdf', 2048, 'Formato não aceito'],
    ['enorme.jpg', 'image/jpeg', 10 * 1024 * 1024 + 1, 'maior que 10 MB'],
    ['vazio.png', 'image/png', 0, 'Arquivo vazio'],
  ])('recusa %s antes de enviar', async (name, type, bytes, msg) => {
    stubImages()
    await start(`/banners/${BANNER_ID}`)
    await screen.findAllByRole('button', { name: 'Selecionar imagem' })
    fireEvent.change(desktopInput(), { target: { files: [fileOf(name, type, bytes)] } })
    expect(await screen.findByText(new RegExp(msg))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enviar imagem para computador' })).toBeDisabled()
    expect(sent('POST', '/images/')).toHaveLength(0)
  })

  it('recusa imagem pequena demais e arquivo que não abre como imagem', async () => {
    stubImages(300, 200)
    await start(`/banners/${BANNER_ID}`)
    await screen.findAllByRole('button', { name: 'Selecionar imagem' })
    fireEvent.change(desktopInput(), { target: { files: [fileOf('mini.jpg', 'image/jpeg')] } })
    expect(await screen.findByText(/pequena demais \(300×200 px\)/)).toBeInTheDocument()
    stubImages(0, 0)
    fireEvent.change(desktopInput(), { target: { files: [fileOf('falso.jpg', 'image/jpeg')] } })
    expect(await screen.findByText(/não é uma imagem válida/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enviar imagem para computador' })).toBeDisabled()
  })

  it('envia com CSRF, texto alternativo antes do arquivo; mostra sucesso e a nova imagem', async () => {
    stubImages()
    routes[`GET /v1/admin/banners/${BANNER_ID}`] = () => ({
      status: 200,
      body: { data: banner({ imageAlt: 'Foto de teste' }) },
    })
    routes[`POST /v1/admin/banners/${BANNER_ID}/images/desktop`] = () => ({
      status: 200,
      body: {
        data: banner({
          imageAlt: 'Foto de teste',
          desktopImage: { url: 'http://fotos.teste/nova.webp', storageKey: 'banners/n.webp' },
        }),
      },
    })
    await start(`/banners/${BANNER_ID}`)
    await screen.findAllByRole('button', { name: 'Selecionar imagem' })
    fireEvent.change(desktopInput(), { target: { files: [fileOf('foto.jpg', 'image/jpeg')] } })
    const send = await screen.findByRole('button', { name: 'Enviar imagem para computador' })
    await waitFor(() => expect(send).toBeEnabled())
    await act(async () => fireEvent.click(send))
    await waitFor(() => expect(sent('POST', '/images/desktop')).toHaveLength(1))
    const call = sent('POST', '/images/desktop')[0]!
    expect(headerOf(call, 'x-csrf-token')).toBe(CSRF)
    const form = call.init.body as FormData
    expect([...form.keys()]).toEqual(['alt', 'file'])
    expect((form.get('file') as File).name).toBe('foto.jpg')
    expect(await screen.findByText('Imagem para computador enviada.')).toBeInTheDocument()
    expect(document.querySelector('img[src="http://fotos.teste/nova.webp"]')).not.toBeNull()
    // Seleção limpa; o rótulo passa a oferecer substituição.
    expect(screen.getByLabelText('Substituir imagem para computador')).toBeInTheDocument()
    expect(screen.queryByAltText(/ainda não enviada/)).not.toBeInTheDocument()
  })

  it('sem texto alternativo: aviso claro e nada é enviado', async () => {
    stubImages()
    await start(`/banners/${BANNER_ID}`)
    await screen.findAllByRole('button', { name: 'Selecionar imagem' })
    fireEvent.change(desktopInput(), { target: { files: [fileOf('foto.jpg', 'image/jpeg')] } })
    expect(
      await screen.findByText(/Antes de enviar, preencha o “Texto alternativo/),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Enviar imagem para computador' }))
    expect(await screen.findByText(/Preencha o texto alternativo/)).toBeInTheDocument()
    expect(sent('POST', '/images/')).toHaveLength(0)
  })

  it('erro da API aparece na tela e a seleção continua para tentar de novo', async () => {
    stubImages()
    routes[`GET /v1/admin/banners/${BANNER_ID}`] = () => ({
      status: 200,
      body: { data: banner({ imageAlt: 'Foto' }) },
    })
    routes[`POST /v1/admin/banners/${BANNER_ID}/images/desktop`] = () => ({
      status: 400,
      body: {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'O conteúdo do arquivo não corresponde à extensão.',
        },
      },
    })
    await start(`/banners/${BANNER_ID}`)
    await screen.findAllByRole('button', { name: 'Selecionar imagem' })
    fireEvent.change(desktopInput(), { target: { files: [fileOf('foto.png', 'image/png')] } })
    const send = await screen.findByRole('button', { name: 'Enviar imagem para computador' })
    await waitFor(() => expect(send).toBeEnabled())
    await act(async () => fireEvent.click(send))
    expect(await screen.findByText(/não corresponde à extensão/)).toBeInTheDocument()
    expect(screen.getByAltText(/ainda não enviada/)).toBeInTheDocument()
  })

  it('substituir e remover seguem as regras: publicado só troca a imagem principal', async () => {
    stubImages()
    const published = banner({
      status: 'published',
      live: true,
      imageAlt: 'Foto',
      desktopImage: { url: 'http://fotos.teste/d.webp', storageKey: 'banners/d.webp' },
      mobileImage: { url: 'http://fotos.teste/m.webp', storageKey: 'banners/m.webp' },
    })
    routes[`GET /v1/admin/banners/${BANNER_ID}`] = () => ({
      status: 200,
      body: { data: published },
    })
    routes[`DELETE /v1/admin/banners/${BANNER_ID}/images/mobile`] = () => ({
      status: 200,
      body: { data: { ...published, mobileImage: null } },
    })
    await start(`/banners/${BANNER_ID}`)
    expect(await screen.findByLabelText('Substituir imagem para computador')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Remover imagem para computador' }),
    ).not.toBeInTheDocument()
    expect(screen.getByText(/pode ser substituída, mas não removida/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remover imagem para celular' }))
    const dialog = await screen.findByRole('dialog')
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Remover' })))
    expect(await screen.findByText('Imagem para celular removida.')).toBeInTheDocument()
    expect(headerOf(sent('DELETE', '/images/mobile')[0]!, 'x-csrf-token')).toBe(CSRF)
  })

  it('VIEWER não vê seletor nem campo de arquivo (a API também recusa)', async () => {
    stubImages()
    await start(`/banners/${BANNER_ID}`, 'VIEWER')
    await screen.findByRole('heading', { name: 'Home teste' })
    expect(screen.queryByRole('button', { name: 'Selecionar imagem' })).not.toBeInTheDocument()
    expect(document.querySelector('input[type=file]')).toBeNull()
  })
})

describe('frete no painel (Rodada 05)', () => {
  it('OWNER vê o estado do frete, sem token nem campo para editá-lo', async () => {
    await start('/configuracoes')
    const card = await screen.findByTestId('shipping-status')
    expect(card).toHaveTextContent('Sandbox (homologação)')
    expect(card).toHaveTextContent(/Falta: SHIPPING_ORIGIN_CEP/)
    expect(card).toHaveTextContent('CEP de origem (postagem)Não configurado')
    expect(card).toHaveTextContent('1 bolsa por envio (padrão seguro)')
    expect(within(card).queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/token/i)).not.toBeInTheDocument()
  })

  it('MANAGER não consulta o estado do frete', async () => {
    await start('/configuracoes', 'MANAGER')
    await screen.findByRole('heading', { name: 'Configurações' })
    expect(sent('GET', '/shipping/status')).toHaveLength(0)
    expect(screen.queryByTestId('shipping-status')).not.toBeInTheDocument()
  })
})

describe('conexão com o Melhor Envio (Rodada 05.1)', () => {
  const AUTH_URL =
    'https://sandbox.melhorenvio.com.br/oauth/authorize?client_id=1&redirect_uri=x&response_type=code&state=s&scope=shipping-calculate'
  const statusWith = (over: Record<string, unknown>) => {
    const base = routes['GET /v1/admin/shipping/status']!
    routes['GET /v1/admin/shipping/status'] = (i, u) => {
      const r = base(i, u) as { status: number; body: { data: Record<string, unknown> } }
      return { status: 200, body: { data: { ...r.body.data, ...over } } }
    }
  }
  let assign: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined)
  })
  afterEach(() => {
    assign.mockRestore()
    window.history.replaceState(null, '', '/')
  })

  it('desconectado: botão conecta pela API (com CSRF) e redireciona o navegador', async () => {
    routes['POST /v1/admin/shipping/oauth/start'] = () => ({
      status: 200,
      body: { data: { authorizeUrl: AUTH_URL, expiresAt: '2026-11-12T12:10:00Z' } },
    })
    await start('/configuracoes')
    const box = await screen.findByTestId('melhor-envio-connection')
    expect(box).toHaveTextContent('Não conectado')
    fireEvent.click(within(box).getByRole('button', { name: 'Conectar Melhor Envio' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(AUTH_URL))
    const post = sent('POST', '/shipping/oauth/start')
    expect(post).toHaveLength(1)
    expect(headerOf(post[0]!, 'x-csrf-token')).toBe(CSRF)
    expect(within(box).getByTestId('melhor-envio-redirecting')).toHaveTextContent(
      /Redirecionando para o Melhor Envio/,
    )
  })

  it('conectado: mostra validade, renovação e "Reconectar"', async () => {
    statusWith({
      token: { source: 'file', expiresAt: '2026-12-12T12:00:00Z', refreshable: true },
      connection: { state: 'connected', expiresAt: '2026-12-12T12:00:00Z', autoRefresh: true },
    })
    await start('/configuracoes')
    const box = await screen.findByTestId('melhor-envio-connection')
    expect(box).toHaveTextContent('Conectado')
    expect(box).toHaveTextContent('Sandbox (homologação)')
    expect(box).toHaveTextContent(/Validade da autorização/)
    expect(box).toHaveTextContent(/Sim — renovada antes de vencer/)
    expect(within(box).getByRole('button', { name: 'Reconectar Melhor Envio' })).toBeEnabled()
  })

  it('falha ao iniciar: mensagem clara e "Tentar novamente", sem redirecionar', async () => {
    routes['POST /v1/admin/shipping/oauth/start'] = () => ({
      status: 503,
      body: {
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message:
            'A conexão com o Melhor Envio não está disponível: configuração incompleta no servidor.',
        },
      },
    })
    await start('/configuracoes')
    const box = await screen.findByTestId('melhor-envio-connection')
    fireEvent.click(within(box).getByRole('button', { name: 'Conectar Melhor Envio' }))
    expect(await within(box).findByText(/configuração incompleta no servidor/)).toBeInTheDocument()
    expect(within(box).getByRole('button', { name: 'Tentar novamente' })).toBeEnabled()
    expect(assign).not.toHaveBeenCalled()
  })

  it('endereço inesperado devolvido pela API não é seguido', async () => {
    routes['POST /v1/admin/shipping/oauth/start'] = () => ({
      status: 200,
      body: { data: { authorizeUrl: 'javascript:alert(1)', expiresAt: 'x' } },
    })
    await start('/configuracoes')
    const box = await screen.findByTestId('melhor-envio-connection')
    fireEvent.click(within(box).getByRole('button', { name: 'Conectar Melhor Envio' }))
    expect(await within(box).findByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument()
    expect(assign).not.toHaveBeenCalled()
  })

  it('configuração OAuth incompleta: botão desabilitado com o que falta (sem valores)', async () => {
    statusWith({
      oauth: { available: false, missing: ['MELHOR_ENVIO_REDIRECT_URI'], blocked: null },
    })
    await start('/configuracoes')
    const box = await screen.findByTestId('melhor-envio-connection')
    expect(within(box).getByTestId('melhor-envio-oauth-missing')).toHaveTextContent(
      'MELHOR_ENVIO_REDIRECT_URI',
    )
    expect(within(box).getByRole('button', { name: 'Conectar Melhor Envio' })).toBeDisabled()
  })

  it.each([
    ['connected', 'Melhor Envio conectado.'],
    ['denied', 'A autorização foi cancelada no Melhor Envio.'],
    ['expired', /expirou/],
    ['failed', /Não foi possível concluir a conexão/],
  ])('retorno ?melhorEnvio=%s: aviso genérico e query removida', async (result, text) => {
    window.history.replaceState(null, '', `/?melhorEnvio=${result}`)
    await start('/configuracoes')
    const note = await screen.findByTestId('melhor-envio-return')
    expect(note).toHaveTextContent(text)
    await waitFor(() => expect(window.location.search).toBe(''))
    expect(window.location.hash).toBe('#/configuracoes')
  })

  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', 'CONNECTED', ''])(
    'retorno ?melhorEnvio=%s (herdado/desconhecido) é ignorado sem erro',
    async (value) => {
      window.history.replaceState(null, '', `/?melhorEnvio=${encodeURIComponent(value)}`)
      await start('/configuracoes')
      const box = await screen.findByTestId('melhor-envio-connection')
      expect(box).toHaveTextContent('Não conectado')
      expect(screen.queryByTestId('melhor-envio-return')).not.toBeInTheDocument()
    },
  )

  it('parseReturnResult aceita exclusivamente os quatro estados', () => {
    for (const ok of ['connected', 'denied', 'expired', 'failed'])
      expect(parseReturnResult(ok)).toBe(ok)
    for (const bad of ['constructor', 'toString', '__proto__', 'x', '', null])
      expect(parseReturnResult(bad)).toBeNull()
  })

  it('valor de retorno desconhecido é ignorado', async () => {
    window.history.replaceState(null, '', '/?melhorEnvio=<script>')
    await start('/configuracoes')
    await screen.findByTestId('melhor-envio-connection')
    expect(screen.queryByTestId('melhor-envio-return')).not.toBeInTheDocument()
  })

  it('só segue para hosts oficiais do Melhor Envio', async () => {
    routes['POST /v1/admin/shipping/oauth/start'] = () => ({
      status: 200,
      body: {
        data: {
          authorizeUrl: 'https://melhorenvio.com.br.evil.exemplo/oauth/authorize?x=1',
          expiresAt: 'x',
        },
      },
    })
    await start('/configuracoes')
    const box = await screen.findByTestId('melhor-envio-connection')
    fireEvent.click(within(box).getByRole('button', { name: 'Conectar Melhor Envio' }))
    expect(await within(box).findByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument()
    expect(assign).not.toHaveBeenCalled()
  })

  it('VIEWER não vê nem consegue iniciar a conexão', async () => {
    await start('/configuracoes', 'VIEWER')
    await screen.findByRole('heading', { name: 'Configurações' })
    expect(screen.queryByTestId('melhor-envio-connection')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Melhor Envio/ })).not.toBeInTheDocument()
  })
})
