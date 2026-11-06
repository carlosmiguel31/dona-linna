import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PublicCatalogFacets } from '@dona-linna/shared'
import { CatalogFilters, activeCount } from '../src/components/catalog/CatalogFilters'
import { CatalogResults } from '../src/components/catalog/CatalogResults'
import { ProductDetailView, selectVariant } from '../src/components/catalog/ProductDetailView'
import { compareAtFor, imageIndexForVariant } from '../src/components/catalog/ProductExperience'
import { Breadcrumbs } from '../src/components/ui/Breadcrumbs'
import {
  activeFilterChips,
  catalogHref,
  parseCatalogParams,
  toApiQuery,
} from '../src/lib/catalog-params'
import { isOptimizable, readImageConfig } from '../src/lib/image-config'
import { metaDescription } from '../src/lib/seo'
import { breadcrumbJsonLd, productJsonLd } from '../src/lib/structured-data'
import { detail, summary } from './fixtures'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/bolsas',
}))
afterEach(() => push.mockReset())

const img = (n: number, variantSku: string | null) => ({
  url: `http://fotos.teste/products/${n}.webp`,
  storageKey: `products/${n}.webp`,
  alt: `Foto ${n}`,
  width: 900,
  height: 1600,
  variantSku,
})

/** Bolsa de teste: Preto (esgotada, 189,90) e Nude (disponível, 199,90), cada uma com foto. */
const product = () =>
  detail({
    compareAtPriceCents: 19500,
    images: [img(1, null), img(2, 'T-PRETO'), img(3, 'T-NUDE')],
    collections: [
      { slug: 'verao-teste', name: 'Verão Teste' },
      { slug: 'noite-teste', name: 'Noite Teste' },
    ],
  })

describe('parâmetros da URL do catálogo', () => {
  it('lê cor e descarta valores inválidos sem erro', () => {
    const f = parseCatalogParams({
      cor: 'Preto',
      pagina: '-3',
      ordem: 'hackear',
      min: 'abc',
      max: '1e9',
      colecao: '../x',
    })
    expect(f).toMatchObject({
      cor: 'Preto',
      pagina: 1,
      ordem: 'destaques',
      min: undefined,
      max: undefined,
      colecao: undefined,
    })
    expect(parseCatalogParams({ cor: 'x'.repeat(61) }).cor).toBeUndefined()
    expect(parseCatalogParams({ q: ['a', 'b'] }).q).toBe('a')
  })

  it('ordem da coleção só vale dentro de uma coleção (e é o padrão lá)', () => {
    expect(parseCatalogParams({ ordem: 'colecao' }).ordem).toBe('destaques')
    expect(parseCatalogParams({}, 'collection').ordem).toBe('colecao')
    expect(catalogHref('/colecoes/x', parseCatalogParams({}, 'collection'), {}, 'collection')).toBe(
      '/colecoes/x',
    )
    expect(
      catalogHref(
        '/colecoes/x',
        parseCatalogParams({ ordem: 'menor-preco' }, 'collection'),
        {},
        'collection',
      ),
    ).toBe('/colecoes/x?ordem=menor-preco')
  })

  it('filtros combinados viram a consulta da API e uma URL limpa e compartilhável', () => {
    const f = parseCatalogParams({
      q: 'Média',
      cor: 'Preto',
      min: '300',
      max: '100',
      disponivel: '1',
      ordem: 'menor-preco',
    })
    const api = Object.fromEntries(toApiQuery(f))
    expect(api).toMatchObject({
      q: 'Média',
      color: 'Preto',
      minPriceCents: '10000',
      maxPriceCents: '30000',
      availability: 'in_stock',
      sort: 'price_asc',
    })
    expect(catalogHref('/bolsas', f)).toBe(
      '/bolsas?q=M%C3%A9dia&cor=Preto&min=300&max=100&disponivel=1&ordem=menor-preco',
    )
    expect(activeCount(f)).toBe(4)
  })

  it('etiquetas removem um filtro por vez e voltam para a página 1', () => {
    const f = parseCatalogParams({ q: 'agata', cor: 'Preto', pagina: '3' })
    const chips = activeFilterChips('/bolsas', f)
    expect(chips.map((c) => [c.label, c.href])).toEqual([
      ['Busca: “agata”', '/bolsas?cor=Preto'],
      ['Cor: Preto', '/bolsas?q=agata'],
    ])
  })
})

describe('filtros', () => {
  const facets: PublicCatalogFacets = {
    colors: [
      { name: 'Preto', hex: '#000000', count: 3 },
      { name: 'Caramelo', hex: null, count: 1 },
    ],
    price: { minCents: 12990, maxCents: 34990 },
    total: 4,
  }

  it('mostram cores reais com contagem, faixa de preço e ordem; cor ativa marcada', () => {
    render(
      <CatalogFilters
        filters={parseCatalogParams({ cor: 'preto' })}
        collections={[]}
        facets={facets}
      />,
    )
    const desktop = screen.getByRole('complementary', { name: 'Filtros' })
    const preto = within(desktop).getByRole('radio', { name: /Preto/ })
    expect(preto).toBeChecked()
    expect(preto.closest('label')).toHaveTextContent('Preto (3)')
    expect(within(desktop).getByRole('radio', { name: 'Todas' })).not.toBeChecked()
    expect(within(desktop).getByLabelText('Mínimo')).toHaveAttribute('placeholder', '129,90')
    expect(
      within(desktop).queryByRole('option', { name: 'Ordem da coleção' }),
    ).not.toBeInTheDocument()
    expect(within(desktop).getByRole('link', { name: 'Limpar filtros' })).toHaveAttribute(
      'href',
      '/bolsas',
    )
  })

  it('com JavaScript, enviar monta URL limpa e navega sem recarregar', () => {
    render(<CatalogFilters filters={parseCatalogParams({})} collections={[]} facets={facets} />)
    const desktop = screen.getByRole('complementary', { name: 'Filtros' })
    fireEvent.change(within(desktop).getByLabelText('Buscar'), { target: { value: 'ágata' } })
    fireEvent.click(within(desktop).getByRole('button', { name: 'Aplicar' }))
    expect(push).toHaveBeenCalledWith('/bolsas?q=%C3%A1gata', { scroll: false })
    // Cor aplica na hora (sem o botão).
    fireEvent.click(within(desktop).getByRole('radio', { name: /Caramelo/ }))
    expect(push).toHaveBeenLastCalledWith('/bolsas?q=%C3%A1gata&cor=Caramelo', { scroll: false })
  })

  it('sem facetas (API indisponível) os filtros básicos continuam', () => {
    render(<CatalogFilters filters={parseCatalogParams({})} collections={[]} facets={null} />)
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    expect(screen.getAllByLabelText('Buscar').length).toBe(2)
  })
})

describe('resultados', () => {
  const page = (n: number, total = n) => ({
    data: Array.from({ length: n }, (_, i) => summary({ slug: `bolsa-${i}`, name: `Bolsa ${i}` })),
    pagination: { page: 1, pageSize: 12, total, totalPages: Math.ceil(total / 12) },
  })

  it('contagem anunciada e etiquetas dos filtros ativos', () => {
    render(<CatalogResults result={page(1)} filters={parseCatalogParams({ cor: 'Preto' })} />)
    expect(screen.getByRole('status')).toHaveTextContent('1 bolsa encontrada')
    expect(screen.getByRole('link', { name: /Cor: Preto/ })).toHaveAttribute('href', '/bolsas')
  })

  it('catálogo vazio sem filtros: mensagem neutra, sem etiquetas', () => {
    render(<CatalogResults result={page(0)} filters={parseCatalogParams({})} />)
    expect(screen.getByText('Em breve, novas bolsas')).toBeInTheDocument()
  })
})

describe('página da bolsa', () => {
  it('cor inicial pela URL; foto da cor; preço "de" só quando maior', () => {
    const p = product()
    expect(imageIndexForVariant(p.images, 'T-NUDE')).toBe(2)
    expect(imageIndexForVariant(p.images, 'X')).toBe(-1)
    expect(compareAtFor(p, p.variants[0])).toBe(19500) // 189,90 < 195,00
    expect(compareAtFor(p, p.variants[1])).toBeNull() // 199,90 > 195,00
    render(<ProductDetailView product={p} selected={selectVariant(p, 'T-NUDE')} />)
    expect(screen.getByRole('radio', { name: /Nude/ })).toBeChecked()
    expect(screen.getByRole('button', { name: /Ver foto 3 de 3/ })).toHaveAttribute(
      'aria-current',
      'true',
    )
  })

  it('trocar a cor atualiza preço, disponibilidade, foto e a URL, e anuncia a mudança', () => {
    const replace = vi.spyOn(window.history, 'replaceState')
    const p = product()
    render(<ProductDetailView product={p} selected={selectVariant(p, 'T-NUDE')} />)
    expect(screen.getByText('Disponível')).toBeInTheDocument()
    expect(screen.getByText('R$ 199,90')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: /Preto/ }))
    expect(screen.getByText('Esgotada nesta cor')).toBeInTheDocument()
    expect(screen.getByText('R$ 189,90')).toBeInTheDocument()
    expect(screen.getByText('R$ 195,00')).toBeInTheDocument() // preço "de"
    expect(screen.getByRole('button', { name: /Ver foto 2 de 3/ })).toHaveAttribute(
      'aria-current',
      'true',
    )
    expect(String(replace.mock.calls.at(-1)?.[2])).toContain('cor=T-PRETO')
    expect(screen.getByRole('status')).toHaveTextContent('Preto selecionada: esgotada.')
    // A cor esgotada é identificada também para leitores de tela.
    expect(screen.getByRole('radio', { name: /Preto/ })).toHaveAccessibleDescription('esgotada')
    replace.mockRestore()
  })

  it('galeria: setas, teclado e miniaturas', () => {
    const p = product()
    render(<ProductDetailView product={p} selected={selectVariant(p, undefined)} />)
    const gallery = screen.getByRole('region', { name: 'Fotos da bolsa' }) as HTMLElement
    const stage = within(gallery).getByLabelText(/Foto 3 de 3/) // Nude disponível → foto 3
    fireEvent.keyDown(stage, { key: 'ArrowRight' })
    expect(within(gallery).getByLabelText(/Foto 1 de 3/)).toBeInTheDocument()
    fireEvent.click(within(gallery).getByRole('button', { name: 'Foto anterior' }))
    expect(within(gallery).getByLabelText(/Foto 3 de 3/)).toBeInTheDocument()
    fireEvent.click(within(gallery).getByRole('button', { name: /Ver foto 2 de 3/ }))
    // Foto principal (fora das miniaturas) passa a ser a 2.
    expect(
      within(gallery)
        .getByLabelText(/Foto 2 de 3/)
        .querySelector('img'),
    ).toHaveAttribute('alt', 'Foto 2')
  })

  it('sem fotos: espaço reservado, sem setas nem miniaturas', () => {
    const p = detail()
    render(<ProductDetailView product={p} selected={selectVariant(p, undefined)} />)
    expect(screen.getByRole('img', { name: /foto ainda não disponível/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Próxima foto/ })).not.toBeInTheDocument()
  })

  it('lista todas as coleções, características e nenhuma ação de compra simulada', () => {
    const p = product()
    render(<ProductDetailView product={p} selected={selectVariant(p, undefined)} />)
    expect(screen.getByRole('link', { name: 'Verão Teste' })).toHaveAttribute(
      'href',
      '/colecoes/verao-teste',
    )
    expect(screen.getByRole('link', { name: 'Noite Teste' })).toBeInTheDocument()
    expect(screen.getByText('Preto, Nude')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(
      /frete grátis|prazo de entrega|comprar agora|finalizar compra|últimas unidades/i,
    )
  })
})

describe('SEO', () => {
  it('trilha de navegação marca a página atual; BreadcrumbList só com URL definitiva', () => {
    const items = [
      { href: '/', label: 'Início' },
      { href: '/bolsas', label: 'Bolsas' },
      { href: '/bolsas/x', label: 'Bolsa X' },
    ]
    const { container } = render(<Breadcrumbs items={items} siteUrl={null} />)
    expect(screen.getByText('Bolsa X')).toHaveAttribute('aria-current', 'page')
    expect(container.querySelector('script')).toBeNull()
    expect(breadcrumbJsonLd(items, 'https://loja.teste')).toMatchObject({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { position: 1, item: 'https://loja.teste' },
        { position: 2, item: 'https://loja.teste/bolsas' },
        { position: 3, name: 'Bolsa X', item: 'https://loja.teste/bolsas/x' },
      ],
    })
  })

  it('Product/Offer somente com dados verdadeiros: sem avaliações, frete ou condição inventada', () => {
    const ld = JSON.stringify(productJsonLd(product(), 'https://loja.teste'))
    expect(ld).not.toMatch(/aggregateRating|review|shippingDetails|itemCondition|priceValidUntil/)
    expect(ld).toContain('"availability":"https://schema.org/OutOfStock"')
  })

  it('descrição para buscadores: prioridade, uma linha e limite de 160', () => {
    expect(
      metaDescription({ seoDescription: null, shortDescription: 'Curta', description: 'Longa' }),
    ).toBe('Curta')
    const long = metaDescription({
      seoDescription: null,
      description: `linha 1\n${'x'.repeat(300)}`,
    })!
    expect(long.length).toBe(158)
    expect(long).not.toContain('\n')
    expect(metaDescription({ seoDescription: null, description: null })).toBeUndefined()
  })
})

describe('otimização de imagens', () => {
  it('padrão: fotos servidas pela API; IP local só liberado quando a origem configurada é local', () => {
    expect(readImageConfig({})).toEqual({
      prefixes: ['http://127.0.0.1:3333/media/'],
      allowLocalIP: true,
    })
    expect(
      readImageConfig({ IMAGE_REMOTE_PREFIXES: 'https://fotos.loja.teste, ftp://x, nada' }),
    ).toEqual({
      prefixes: ['https://fotos.loja.teste/'],
      allowLocalIP: false,
    })
  })

  it('só otimiza URLs dos prefixos configurados', () => {
    const { prefixes } = readImageConfig({ IMAGE_REMOTE_PREFIXES: 'https://fotos.loja.teste/' })
    expect(isOptimizable('https://fotos.loja.teste/products/a.webp', prefixes)).toBe(true)
    expect(isOptimizable('https://fotos.loja.teste.evil.com/a.webp', prefixes)).toBe(false)
    expect(isOptimizable('http://169.254.169.254/latest', prefixes)).toBe(false)
  })
})

describe('menu do celular', () => {
  it('fecha com Esc e devolve o foco', async () => {
    const { Header } = await import('../src/components/layout/Header')
    render(<Header />)
    const details = document.querySelector('details') as HTMLDetailsElement
    await act(async () => {
      details.open = true
    })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(details.open).toBe(false)
  })
})
