import { ROLE_PERMISSIONS, type AdminRole, type AdminSessionInfo } from '@dona-linna/shared'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/App'
import { precheck } from '../src/lib/upload'

/** Interface do catálogo com fetch simulado. Regras reais: testes de integração da API. */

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

const variant = {
  id: '00000000-0000-4000-8000-0000000000a1',
  sku: 'TST-1-PRE',
  color: 'Preto',
  colorHex: null,
  model: null,
  priceCents: null,
  effectivePriceCents: 25990,
  status: 'active',
  weightG: 650,
  heightMm: 250,
  widthMm: 320,
  lengthMm: 120,
  position: 0,
  stock: { onHand: 5, reserved: 2, available: 3 },
}
const product = {
  id: 'p1',
  slug: 'bolsa-teste-1',
  name: 'Bolsa Teste 1',
  description: 'Desc',
  shortDescription: null,
  material: null,
  status: 'draft',
  priceCents: 25990,
  compareAtPriceCents: null,
  referenceCode: null,
  isFeatured: false,
  seoTitle: null,
  seoDescription: null,
  publishedAt: null,
  createdAt: '2026-11-05T10:00:00Z',
  updatedAt: '2026-11-05T10:00:00Z',
  variants: [variant],
  images: [],
  collections: [],
}
const listItem = {
  id: 'p1',
  slug: 'bolsa-teste-1',
  name: 'Bolsa Teste 1',
  status: 'draft',
  priceCents: 25990,
  compareAtPriceCents: null,
  isFeatured: false,
  referenceCode: null,
  variantCount: 1,
  activeVariantCount: 1,
  skus: ['TST-1-PRE'],
  available: 3,
  primaryImage: null,
  updatedAt: '2026-11-05T10:00:00Z',
}
const page = (data: unknown[]) => ({
  data,
  pagination: { page: 1, pageSize: 20, total: data.length, totalPages: 1 },
})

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
  window.location.hash = ''
  calls = []
  routes = {
    'GET /v1/admin/auth/session': () => ({ status: 200, body: { data: session('OWNER') } }),
    'GET /v1/admin/catalog/summary': () => ({
      status: 200,
      body: {
        data: {
          products: { draft: 1, active: 0, inactive: 0 },
          activeVariants: 1,
          activeVariantsOutOfStock: 0,
        },
      },
    }),
    'GET /v1/admin/auth/sessions': () => ({ status: 200, body: { data: [] } }),
    'POST /v1/admin/auth/logout': () => ({ status: 204 }),
    'GET /v1/admin/products': () => ({ status: 200, body: page([listItem]) }),
    'GET /v1/admin/products/p1': () => ({ status: 200, body: { data: product } }),
    'GET /v1/admin/collections': () => ({ status: 200, body: { data: [] } }),
    'GET /v1/admin/inventory': () => ({
      status: 200,
      body: page([
        {
          variantId: '00000000-0000-4000-8000-0000000000a1',
          sku: 'TST-1-PRE',
          color: 'Preto',
          model: null,
          variantStatus: 'active',
          product: { id: 'p1', name: 'Bolsa Teste 1', slug: 'bolsa-teste-1', status: 'active' },
          stock: variant.stock,
        },
      ]),
    }),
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

describe('inicialização com a API ainda subindo (pnpm dev)', () => {
  it('mostra "Conectando ao servidor…" e entra quando a API responde — sem cair no login', async () => {
    let n = 0
    routes['GET /v1/admin/auth/session'] = () =>
      ++n <= 2
        ? { status: 503, body: { error: { code: 'API_UNAVAILABLE', message: 'x' } } }
        : { status: 200, body: { data: session('OWNER') } }
    render(<App showComponentGallery={false} reconnectDelays={[5, 5, 5]} />)
    expect(await screen.findByText('Conectando ao servidor…')).toBeInTheDocument()
    expect(screen.queryByLabelText(/E-mail/)).not.toBeInTheDocument()
    expect(await screen.findByTestId('admin-name')).toHaveTextContent('Carla Teste')
    expect(n).toBe(3)
  })

  it('erro persistente vira aviso claro com "Tentar novamente" (não é mascarado)', async () => {
    routes['GET /v1/admin/auth/session'] = () => 'network'
    render(<App showComponentGallery={false} reconnectDelays={[1, 1]} />)
    expect(
      await screen.findByRole('heading', { name: 'Servidor indisponível' }),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText(/E-mail/)).not.toBeInTheDocument()
    routes['GET /v1/admin/auth/session'] = () => ({
      status: 401,
      body: { error: { code: 'UNAUTHORIZED', message: 'x' } },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    expect(await screen.findByLabelText(/E-mail/)).toBeInTheDocument()
  })
})

describe('login após logout', () => {
  it('formulário volta vazio: e-mail e senha não ficam no estado do aplicativo', async () => {
    routes['GET /v1/admin/auth/session'] = () => ({
      status: 401,
      body: { error: { code: 'UNAUTHORIZED', message: 'x' } },
    })
    routes['POST /v1/admin/auth/login'] = () => ({ status: 200, body: { data: session('OWNER') } })
    render(<App showComponentGallery={false} />)
    fireEvent.change(await screen.findByLabelText(/E-mail/), {
      target: { value: 'carla@teste.local' },
    })
    fireEvent.change(screen.getByLabelText(/^Senha$/), { target: { value: 'senha-correta-123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sair' }))
    expect(await screen.findByText('Você saiu do painel.')).toBeInTheDocument()
    expect((screen.getByLabelText(/E-mail/) as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText(/^Senha$/) as HTMLInputElement).value).toBe('')
  })
})

describe('bolsas', () => {
  it('lista com status, estoque e botão de cadastro para OWNER', async () => {
    render(<App showComponentGallery={false} />)
    await screen.findByTestId('admin-name')
    await go('/produtos')
    expect(await screen.findByText('Bolsa Teste 1')).toBeInTheDocument()
    expect(screen.getByText('Rascunho')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Nova bolsa' })).toBeInTheDocument()
  })

  it('VIEWER vê a lista em modo leitura, sem cadastrar', async () => {
    routes['GET /v1/admin/auth/session'] = () => ({
      status: 200,
      body: { data: session('VIEWER') },
    })
    render(<App showComponentGallery={false} />)
    await screen.findByTestId('admin-name')
    await go('/produtos')
    expect(await screen.findByText('Bolsa Teste 1')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nova bolsa' })).not.toBeInTheDocument()
    await go('/produtos/novo')
    expect(await screen.findByRole('heading', { name: 'Acesso negado' })).toBeInTheDocument()
  })

  it('valida o cadastro antes de enviar e converte o preço para centavos', async () => {
    let body: Record<string, unknown> | null = null
    routes['POST /v1/admin/products'] = (init) => {
      body = JSON.parse(String(init.body))
      return { status: 201, body: { data: product } }
    }
    render(<App showComponentGallery={false} />)
    await screen.findByTestId('admin-name')
    await go('/produtos/novo')
    fireEvent.click(await screen.findByRole('button', { name: 'Cadastrar bolsa' }))
    expect(await screen.findByText('Revise os campos destacados.')).toBeInTheDocument()
    expect(calls.some((c) => c.init.method === 'POST')).toBe(false)

    const set = (label: RegExp, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } })
    set(/^Nome \*/, 'Bolsa Teste Nova')
    expect((screen.getByLabelText(/slug/) as HTMLInputElement).value).toBe('bolsa-teste-nova')
    set(/Preço de venda/, '259,90')
    set(/Descrição completa/, 'Descrição de teste.')
    set(/^Cor \*/, 'Preto')
    set(/^SKU \*/, 'tst-nova-pre')
    set(/Peso embalada/, '650')
    set(/Altura da embalagem/, '250')
    set(/Largura da embalagem/, '320')
    set(/Comprimento da embalagem/, '120')
    set(/Estoque inicial desta cor/, '4')
    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar bolsa' }))
    await waitFor(() => expect(body).not.toBeNull())
    expect(body).toMatchObject({
      priceCents: 25990,
      initialStock: 4,
      firstVariant: { sku: 'TST-NOVA-PRE', weightG: 650 },
    })
    await waitFor(() => expect(window.location.hash).toBe('#/produtos/p1'))
  })

  it('preço "de" menor que o de venda é recusado na tela', async () => {
    render(<App showComponentGallery={false} />)
    await screen.findByTestId('admin-name')
    await go('/produtos/p1')
    fireEvent.change(await screen.findByLabelText(/Preço “de”/), { target: { value: '100,00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }))
    expect(await screen.findByText(/maior que o preço de venda/)).toBeInTheDocument()
    expect(calls.some((c) => c.init.method === 'PATCH')).toBe(false)
  })

  it('publicar pede confirmação; cancelar não envia nada', async () => {
    routes['POST /v1/admin/products/p1/publish'] = () => ({
      status: 200,
      body: { data: { ...product, status: 'active' } },
    })
    render(<App showComponentGallery={false} />)
    await screen.findByTestId('admin-name')
    await go('/produtos/p1')
    fireEvent.click(await screen.findByRole('button', { name: 'Publicar na loja' }))
    const dialog = await screen.findByRole('dialog', { name: 'Publicar bolsa' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expect(calls.some((c) => c.url.endsWith('/publish'))).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Publicar na loja' }))
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Publicar' }),
    )
    expect(await screen.findByText('Bolsa publicada na loja.')).toBeInTheDocument()
    const call = calls.find((c) => c.url.endsWith('/publish'))!
    expect(headerOf(call, 'x-csrf-token')).toBe(CSRF)
  })
})

describe('estoque', () => {
  it('movimentação envia Idempotency-Key; reenvio após queda de conexão usa a MESMA chave', async () => {
    let attempts = 0
    routes['POST /v1/admin/inventory/movements'] = () =>
      ++attempts === 1
        ? 'network'
        : {
            status: 201,
            body: { data: { movementId: 'm1', stock: { onHand: 7, reserved: 2, available: 5 } } },
          }
    render(<App showComponentGallery={false} />)
    await screen.findByTestId('admin-name')
    await go('/estoque')
    fireEvent.click(await screen.findByRole('button', { name: 'Movimentar' }))
    const dialog = await screen.findByRole('dialog', { name: 'Movimentar estoque' })
    expect(within(dialog).getByText(/Físico 5 · Reservado 2 · Disponível 3/)).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText(/Quantidade/), { target: { value: '2' } })
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), {
      target: { value: 'Recebimento de teste' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar movimentação' }))
    expect(await within(dialog).findByText(/Não foi possível conectar/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar movimentação' }))
    expect(await screen.findByText(/atualizado: 5 disponível/)).toBeInTheDocument()

    const posts = calls.filter(
      (c) => c.init.method === 'POST' && c.url.includes('/inventory/movements'),
    )
    expect(posts).toHaveLength(2)
    const k1 = headerOf(posts[0]!, 'idempotency-key')
    expect(k1).toMatch(/^adm-[0-9a-f-]{36}$/)
    expect(headerOf(posts[1]!, 'idempotency-key')).toBe(k1)
    expect(JSON.parse(String(posts[1]!.init.body))).toEqual({
      variantId: '00000000-0000-4000-8000-0000000000a1',
      type: 'inbound',
      quantityDelta: 2,
      reason: 'Recebimento de teste',
    })
  })

  it('perda vira quantidade negativa e avisa quando ficaria abaixo do reservado', async () => {
    render(<App showComponentGallery={false} />)
    await screen.findByTestId('admin-name')
    await go('/estoque')
    fireEvent.click(await screen.findByRole('button', { name: 'Movimentar' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/Tipo/), { target: { value: 'loss' } })
    fireEvent.change(within(dialog).getByLabelText(/Quantidade/), { target: { value: '4' } })
    expect(within(dialog).getByText(/abaixo do reservado/)).toBeInTheDocument()
  })

  it('VIEWER consulta sem botão de movimentar', async () => {
    routes['GET /v1/admin/auth/session'] = () => ({
      status: 200,
      body: { data: session('VIEWER') },
    })
    render(<App showComponentGallery={false} />)
    await screen.findByTestId('admin-name')
    await go('/estoque')
    expect(await screen.findByText('Bolsa Teste 1')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Movimentar' })).not.toBeInTheDocument()
  })
})

describe('pré-validação de fotos no navegador (a API valida de novo)', () => {
  const file = (name: string, size: number) => new File([new Uint8Array(size)], name)
  it.each([
    ['foto.gif', 100, /Formato/],
    ['foto.jpg', 11 * 1024 * 1024, /10 MB/],
    ['foto.jpg', 0, /vazio/],
  ])('%s recusada', (name, size, msg) => {
    expect(precheck(file(name, size))).toMatch(msg)
  })
  it('jpg dentro do limite passa', () => expect(precheck(file('foto.JPG', 1000))).toBeNull())
})
