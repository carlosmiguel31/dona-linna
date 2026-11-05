import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { summary } from './fixtures'

/** Home com o cliente da API simulado (dados de TESTE). */
const state = vi.hoisted(() => ({ down: false, empty: false }))
const photo = (n: number) => ({
  url: `http://fotos.teste/${n}.webp`,
  storageKey: `products/${n}.webp`,
  alt: `Foto ${n}`,
  width: 900,
  height: 1600,
})

vi.mock('@/lib/api', () => {
  const fail = () => Promise.reject(new Error('API fora do ar'))
  return {
    safe: async <T,>(fn: () => Promise<T>) => {
      try {
        return { ok: true, value: await fn() }
      } catch {
        return { ok: false }
      }
    },
    api: () => ({
      listProducts: (q: URLSearchParams) => {
        if (state.down) return fail()
        const featured = q.get('featured') === 'true'
        const data = state.empty
          ? []
          : featured
            ? [
                summary({
                  slug: 'destaque-teste',
                  name: 'Bolsa Destaque Teste',
                  isFeatured: true,
                  primaryImage: photo(1),
                }),
              ]
            : [
                summary({
                  slug: 'destaque-teste',
                  name: 'Bolsa Destaque Teste',
                  primaryImage: photo(1),
                }),
                summary({ slug: 'nova-teste', name: 'Bolsa Nova Teste', primaryImage: photo(2) }),
              ]
        return Promise.resolve({
          data,
          pagination: { page: 1, pageSize: 8, total: data.length, totalPages: 1 },
        })
      },
      listCollections: () =>
        state.down
          ? fail()
          : Promise.resolve(
              state.empty
                ? []
                : [
                    {
                      slug: 'verao-teste',
                      name: 'Verão Teste',
                      description: null,
                      seoTitle: null,
                      seoDescription: null,
                      productCount: 2,
                      cover: null,
                    },
                    {
                      slug: 'vazia-teste',
                      name: 'Vazia Teste',
                      description: null,
                      seoTitle: null,
                      seoDescription: null,
                      productCount: 0,
                      cover: null,
                    },
                  ],
            ),
      getFacets: () =>
        state.down
          ? fail()
          : Promise.resolve({
              colors: state.empty
                ? []
                : [
                    { name: 'Preto', hex: '#000', count: 2 },
                    { name: 'Caramelo', hex: null, count: 1 },
                  ],
              price: null,
              total: 2,
            }),
    }),
  }
})

const renderHome = async () => {
  const { default: HomePage } = await import('../app/(inicio)/page')
  render(await HomePage())
}

beforeEach(() => {
  state.down = false
  state.empty = false
})

describe('home', () => {
  it('usa dados reais: fotos reais no hero, destaques, novidades sem repetição, cores e coleções com bolsas', async () => {
    await renderHome()
    expect(screen.getByRole('heading', { level: 1, name: 'Dona Linna' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Algumas bolsas da loja' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Em destaque' })).toBeInTheDocument()
    const novidades = screen.getByRole('region', { name: 'Novidades' })
    expect(novidades).toHaveTextContent('Bolsa Nova Teste')
    expect(novidades).not.toHaveTextContent('Bolsa Destaque Teste')
    const preto = screen.getByRole('link', { name: /^Preto/ })
    expect(preto).toHaveAttribute('href', '/bolsas?cor=Preto')
    expect(preto).toHaveTextContent('Preto (2)')
    expect(screen.getByText('Verão Teste')).toBeInTheDocument()
    expect(screen.queryByText('Vazia Teste')).not.toBeInTheDocument()
    // Sem texto institucional fornecido: nada provisório para o público.
    expect(screen.queryByRole('heading', { name: 'A Dona Linna' })).not.toBeInTheDocument()
  })

  it('catálogo vazio: hero só tipográfico e mensagem neutra', async () => {
    state.empty = true
    await renderHome()
    expect(screen.queryByRole('list', { name: 'Algumas bolsas da loja' })).not.toBeInTheDocument()
    expect(screen.getByText('Em breve, novas bolsas')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Explore por cor' })).not.toBeInTheDocument()
  })

  it('API indisponível: avisos de erro, página continua de pé', async () => {
    state.down = true
    await renderHome()
    expect(screen.getByText(/Não foi possível carregar as bolsas agora/)).toBeInTheDocument()
    expect(screen.getByText(/Não foi possível carregar as coleções agora/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver bolsas' })).toHaveAttribute('href', '/bolsas')
  })
})
