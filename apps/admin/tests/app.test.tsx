import { ROLE_PERMISSIONS, type AdminRole, type AdminSessionInfo } from '@dona-linna/shared'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/App'
import { DataTable, EmptyState } from '../src/components/ui'

/**
 * Testes de interface: o fetch é simulado SÓ aqui, para exercitar a tela.
 * A segurança real (cookies, CSRF, papéis) é testada contra a API e o
 * PostgreSQL em apps/api/tests/integration.
 */

const CSRF = 'csrf-token-de-teste-em-memoria-0000000000000'

function session(role: AdminRole = 'OWNER'): AdminSessionInfo {
  return {
    admin: {
      id: 'a1',
      name: 'Carla Teste',
      email: 'carla@teste.local',
      role,
      permissions: [...ROLE_PERMISSIONS[role]],
    },
    session: {
      id: 's1',
      createdAt: new Date().toISOString(),
      expiresAt: new Date().toISOString(),
      idleExpiresAt: new Date().toISOString(),
    },
    csrfToken: CSRF,
  }
}

type Route = (init: RequestInit) => { status: number; body?: unknown }
let routes: Record<string, Route>
let calls: { url: string; init: RequestInit }[]

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
const error401 = (code = 'UNAUTHORIZED') => ({
  status: 401,
  body: { error: { code, message: 'x' } },
})

beforeEach(() => {
  window.location.hash = ''
  calls = []
  routes = {
    'GET /api/v1/admin/auth/session': () => error401(),
    'GET /api/v1/admin/catalog/summary': () => ({
      status: 200,
      body: {
        data: {
          products: { draft: 1, active: 2, inactive: 0 },
          activeVariants: 3,
          activeVariantsOutOfStock: 1,
        },
      },
    }),
    'GET /api/v1/admin/auth/sessions': () => ({
      status: 200,
      body: {
        data: [
          {
            id: 's1',
            createdAt: new Date().toISOString(),
            lastActivityAt: new Date().toISOString(),
            expiresAt: new Date().toISOString(),
            userAgent: 'Teste',
            current: true,
          },
        ],
      },
    }),
    'POST /api/v1/admin/auth/logout': () => ({ status: 204 }),
    'GET /api/v1/admin/admins': () => ({ status: 200, body: { data: [] } }),
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init })
      const route = routes[`${init.method ?? 'GET'} ${url}`]
      if (!route) return json(404, { error: { code: 'NOT_FOUND', message: 'x' } })
      const r = route(init)
      return json(r.status, r.body)
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

const fill = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('login', () => {
  it('sem sessão válida mostra o login e nenhum dado do painel', async () => {
    render(<App showComponentGallery={false} />)
    expect(screen.getByRole('status')).toHaveTextContent(/Verificando sessão/)
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { name: 'Painel administrativo' }),
    ).toBeInTheDocument()
    expect(screen.queryByTestId('admin-name')).not.toBeInTheDocument()
    expect(
      calls.filter((c) => c.url.includes('/catalog/') || c.url.includes('/admins')),
    ).toHaveLength(0)
  })

  it('valida o formulário antes de enviar', async () => {
    render(<App showComponentGallery={false} />)
    await screen.findByLabelText(/E-mail/)
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByText('Informe o e-mail')).toBeInTheDocument()
    fill(/E-mail/, 'nao-e-email')
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByText('E-mail inválido')).toBeInTheDocument()
    expect(calls.some((c) => c.url.endsWith('/auth/login'))).toBe(false)
  })

  it('mostra e oculta a senha', async () => {
    render(<App showComponentGallery={false} />)
    const input = (await screen.findByLabelText('Senha')) as HTMLInputElement
    expect(input.type).toBe('password')
    fireEvent.click(screen.getByRole('button', { name: /Mostrar/ }))
    expect(input.type).toBe('text')
    fireEvent.click(screen.getByRole('button', { name: /Ocultar/ }))
    expect(input.type).toBe('password')
  })

  it('credenciais inválidas mostram mensagem genérica e limpam a senha', async () => {
    routes['POST /api/v1/admin/auth/login'] = () => ({
      status: 401,
      body: { error: { code: 'INVALID_CREDENTIALS', message: 'x' } },
    })
    render(<App showComponentGallery={false} />)
    await screen.findByLabelText(/E-mail/)
    fill(/E-mail/, 'carla@teste.local')
    fill(/^Senha$/, 'senha-errada')
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByText('E-mail ou senha incorretos.')).toBeInTheDocument()
    expect((screen.getByLabelText('Senha') as HTMLInputElement).value).toBe('')
  })

  it('bloqueio por tentativas mostra orientação', async () => {
    routes['POST /api/v1/admin/auth/login'] = () => ({
      status: 429,
      body: { error: { code: 'TOO_MANY_ATTEMPTS', message: 'x' } },
    })
    render(<App showComponentGallery={false} />)
    await screen.findByLabelText(/E-mail/)
    fill(/E-mail/, 'carla@teste.local')
    fill(/^Senha$/, 'x')
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByText(/Muitas tentativas/)).toBeInTheDocument()
  })

  it('login correto abre o painel com nome e papel; token CSRF fica só em memória', async () => {
    let release!: () => void
    const pending = new Promise<void>((r) => (release = r))
    routes['POST /api/v1/admin/auth/login'] = () => ({
      status: 200,
      body: { data: session('MANAGER') },
    })
    render(<App showComponentGallery={false} />)
    await screen.findByLabelText(/E-mail/)
    fill(/E-mail/, '  Carla@Teste.Local ')
    fill(/^Senha$/, 'senha-correta-123')
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    release()
    await pending
    expect(await screen.findByTestId('admin-name')).toHaveTextContent('Carla Teste')
    expect(screen.getByText('Gestão')).toBeInTheDocument()

    const loginCall = calls.find((c) => c.url.endsWith('/auth/login'))!
    expect(JSON.parse(String(loginCall.init.body))).toEqual({
      email: 'carla@teste.local',
      password: 'senha-correta-123',
    })
    expect(loginCall.init.credentials).toBe('include')
    expect(JSON.stringify({ ...localStorage })).not.toContain(CSRF)
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(CSRF)
    expect(document.cookie).not.toContain(CSRF)
  })
})

describe('painel protegido', () => {
  it('logout envia o token CSRF e volta ao login', async () => {
    routes['GET /api/v1/admin/auth/session'] = () => ({
      status: 200,
      body: { data: session('OWNER') },
    })
    render(<App showComponentGallery={false} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sair' }))
    expect(await screen.findByText('Você saiu do painel.')).toBeInTheDocument()
    const logout = calls.find((c) => c.url.endsWith('/auth/logout'))!
    expect((logout.init.headers as Record<string, string>)['x-csrf-token']).toBe(CSRF)
  })

  it('sessão expirada durante o uso leva ao login com aviso', async () => {
    routes['GET /api/v1/admin/auth/session'] = () => ({
      status: 200,
      body: { data: session('OWNER') },
    })
    routes['GET /api/v1/admin/catalog/summary'] = () => error401('SESSION_EXPIRED')
    render(<App showComponentGallery={false} />)
    expect(await screen.findByText('Sua sessão expirou')).toBeInTheDocument()
    expect(screen.queryByTestId('admin-name')).not.toBeInTheDocument()
  })

  it('sessão expirada no carregamento inicial também avisa', async () => {
    routes['GET /api/v1/admin/auth/session'] = () => error401('SESSION_EXPIRED')
    render(<App showComponentGallery={false} />)
    expect(await screen.findByText('Sua sessão expirou')).toBeInTheDocument()
  })

  it('VIEWER não vê "Administradores" e o acesso direto mostra acesso negado sem chamar a API', async () => {
    routes['GET /api/v1/admin/auth/session'] = () => ({
      status: 200,
      body: { data: session('VIEWER') },
    })
    window.location.hash = '#/administradores'
    render(<App showComponentGallery={false} />)
    expect(await screen.findByRole('heading', { name: 'Acesso negado' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Administração' })
    expect(within(nav).queryByRole('button', { name: 'Administradores' })).not.toBeInTheDocument()
    expect(calls.some((c) => c.url.endsWith('/admin/admins'))).toBe(false)
  })

  it('OWNER vê administradores; catálogo liberado e módulos futuros desabilitados', async () => {
    routes['GET /api/v1/admin/auth/session'] = () => ({
      status: 200,
      body: { data: session('OWNER') },
    })
    render(<App showComponentGallery={false} />)
    const nav = await screen.findByRole('navigation', { name: 'Administração' })
    expect(within(nav).getByRole('button', { name: /Bolsas/ })).toBeEnabled()
    expect(within(nav).getByRole('button', { name: /Pedidos/ })).toBeDisabled()
    await act(async () => {
      fireEvent.click(within(nav).getByRole('button', { name: 'Administradores' }))
    })
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/admin/admins'))).toBe(true))
    expect(await screen.findByRole('heading', { name: 'Administradores' })).toBeInTheDocument()
  })

  it('não existe cadastro público de administradores', async () => {
    render(<App showComponentGallery={false} />)
    await screen.findByLabelText(/E-mail/)
    expect(screen.queryByText(/criar conta|cadastre-se|registrar/i)).not.toBeInTheDocument()
  })
})

describe('componentes', () => {
  it('tabela vazia mostra o estado vazio informado', () => {
    render(
      <DataTable
        rows={[]}
        rowKey={() => 'x'}
        columns={[]}
        empty={<EmptyState title="Nada aqui" />}
      />,
    )
    expect(screen.getByText('Nada aqui')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})
