import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CatalogResults } from '../src/components/catalog/CatalogResults'
import { ProductCard } from '../src/components/catalog/ProductCard'
import { ProductDetailView, selectVariant } from '../src/components/catalog/ProductDetailView'
import { Footer } from '../src/components/layout/Footer'
import { Header } from '../src/components/layout/Header'
import { Pagination, pageWindow } from '../src/components/ui/Pagination'
import { parseCatalogParams } from '../src/lib/catalog-params'
import { detail, summary } from './fixtures'

const empty = { data: [], pagination: { page: 1, pageSize: 12, total: 0, totalPages: 0 } }

describe('estados vazios do catálogo', () => {
  it('catálogo sem bolsas publicadas', () => {
    render(<CatalogResults result={empty} filters={parseCatalogParams({})} />)
    expect(screen.getByRole('status')).toHaveTextContent('Em breve, novas bolsas')
    expect(screen.queryByRole('link', { name: 'Limpar filtros' })).not.toBeInTheDocument()
  })

  it('filtros sem resultado oferecem limpar filtros', () => {
    render(<CatalogResults result={empty} filters={parseCatalogParams({ q: 'xyz' })} />)
    expect(screen.getByText('Nenhuma bolsa encontrada')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Limpar filtros' })).toHaveAttribute('href', '/bolsas')
  })

  it('página além do fim leva de volta à primeira', () => {
    render(
      <CatalogResults
        result={{ data: [], pagination: { page: 9, pageSize: 12, total: 3, totalPages: 1 } }}
        filters={parseCatalogParams({ pagina: '9' })}
      />,
    )
    expect(screen.getByText('Esta página não existe')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir para a primeira página' })).toHaveAttribute(
      'href',
      '/bolsas',
    )
  })

  it('com resultados mostra contagem, grade e paginação', () => {
    render(
      <CatalogResults
        result={{
          data: [summary()],
          pagination: { page: 1, pageSize: 12, total: 13, totalPages: 2 },
        }}
        filters={parseCatalogParams({})}
      />,
    )
    expect(screen.getByText('13 bolsas')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Paginação' })).toBeInTheDocument()
  })
})

describe('cartão de produto', () => {
  it('mostra nome, preço formatado e link amigável', () => {
    render(<ProductCard product={summary()} />)
    expect(screen.getByRole('link')).toHaveAttribute('href', '/bolsas/bolsa-teste')
    expect(screen.getByText(/R\$\s?189,90/)).toBeInTheDocument()
    expect(screen.queryByText('Esgotada')).not.toBeInTheDocument()
  })

  it('identifica bolsa esgotada, "a partir de" e preço anterior', () => {
    render(
      <ProductCard
        product={summary({ available: false, priceVaries: true, compareAtPriceCents: 25000 })}
      />,
    )
    expect(screen.getByText('Esgotada')).toBeInTheDocument()
    expect(screen.getByText('a partir de')).toBeInTheDocument()
    expect(screen.getByText(/Preço anterior/)).toBeInTheDocument()
    expect(screen.queryByText('Oferta')).not.toBeInTheDocument() // não promove item esgotado
  })

  it('sem foto mostra espaço reservado identificado, nunca imagem genérica', () => {
    const { container } = render(<ProductCard product={summary()} />)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByRole('img', { name: /foto ainda não disponível/ })).toBeInTheDocument()
  })
})

describe('página de produto', () => {
  it('seleciona a primeira variação disponível por padrão e respeita ?cor=', () => {
    const p = detail()
    expect(selectVariant(p, undefined)?.sku).toBe('T-NUDE')
    expect(selectVariant(p, 'T-PRETO')?.sku).toBe('T-PRETO')
    expect(selectVariant(p, 'INVALIDO')?.sku).toBe('T-NUDE')
  })

  it('exibe disponibilidade da variação escolhida; cor esgotada não vai para a sacola', () => {
    const p = detail()
    render(<ProductDetailView product={p} selected={selectVariant(p, 'T-PRETO')} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Bolsa Teste')
    expect(screen.getByText('Esgotada nesta cor')).toBeInTheDocument()
    // Rodada 04: botão real de sacola; desabilitado para cor esgotada. Nada de "comprar agora".
    expect(screen.getByRole('button', { name: 'Indisponível nesta cor' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /comprar|finalizar/i })).not.toBeInTheDocument()
    expect(screen.getByText(/não reserva a bolsa/)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Preto/ })).toBeChecked()
  })
})

describe('paginação', () => {
  it('calcula a janela de páginas com reticências', () => {
    expect(pageWindow(1, 1)).toEqual([1])
    expect(pageWindow(5, 9)).toEqual([1, 'gap', 4, 5, 6, 'gap', 9])
    expect(pageWindow(2, 3)).toEqual([1, 2, 3])
  })

  it('marca a página atual e desabilita "Anterior" na primeira', () => {
    render(<Pagination page={1} totalPages={3} hrefFor={(p) => `/bolsas?pagina=${p}`} />)
    expect(screen.getByText('1')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('‹ Anterior')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('link', { name: 'Próxima ›' })).toHaveAttribute(
      'href',
      '/bolsas?pagina=2',
    )
  })

  it('não renderiza com uma única página', () => {
    const { container } = render(<Pagination page={1} totalPages={1} hrefFor={() => '#'} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('layout', () => {
  it('cabeçalho tem navegação, busca e acesso à sacola (Rodada 04)', () => {
    render(<Header />)
    const nav = screen.getAllByRole('navigation', { name: /Principal/ })[0]!
    expect(within(nav).getByRole('link', { name: 'Bolsas' })).toHaveAttribute('href', '/bolsas')
    expect(screen.getAllByRole('search').length).toBeGreaterThan(0)
    expect(screen.getByTestId('cart-link')).toHaveAttribute('href', '/sacola')
  })

  it('rodapé sinaliza dados legais ainda não fornecidos, sem inventar CNPJ', () => {
    render(<Footer />)
    expect(screen.getByText(/Razão social, CNPJ, endereço e contato/)).toBeInTheDocument()
    expect(screen.getAllByText('A confirmar').length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toMatch(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/)
  })
})
