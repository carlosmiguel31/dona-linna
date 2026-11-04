import { describe, expect, it } from 'vitest'
import {
  catalogHref,
  hasActiveFilters,
  parseCatalogParams,
  toApiQuery,
} from '../src/lib/catalog-params'

describe('parâmetros do catálogo', () => {
  it('usa padrões seguros quando a URL está vazia', () => {
    const f = parseCatalogParams({})
    expect(f).toEqual({
      q: undefined,
      colecao: undefined,
      min: undefined,
      max: undefined,
      disponivel: false,
      ordem: 'destaques',
      pagina: 1,
    })
    expect(hasActiveFilters(f)).toBe(false)
    expect(Object.fromEntries(toApiQuery(f))).toEqual({
      page: '1',
      pageSize: '12',
      sort: 'featured',
    })
  })

  it('descarta valores inválidos digitados na URL', () => {
    const f = parseCatalogParams({
      pagina: 'abc',
      ordem: 'aleatorio',
      colecao: 'Verão 2027',
      min: 'barato',
      max: '-10',
    })
    expect(f).toMatchObject({
      pagina: 1,
      ordem: 'destaques',
      colecao: undefined,
      min: undefined,
      max: undefined,
    })
    expect(parseCatalogParams({ pagina: '0' }).pagina).toBe(1)
    expect(parseCatalogParams({ pagina: '2.5' }).pagina).toBe(1)
    expect(parseCatalogParams({ pagina: '1001' }).pagina).toBe(1)
  })

  it('converte preços em reais para centavos sem ponto flutuante', () => {
    const q = toApiQuery(parseCatalogParams({ min: '150', max: '1.299,90' }))
    expect(q.get('minPriceCents')).toBe('15000')
    expect(q.get('maxPriceCents')).toBe('129990')
  })

  it('inverte faixa de preço digitada ao contrário', () => {
    const q = toApiQuery(parseCatalogParams({ min: '300', max: '100' }))
    expect([q.get('minPriceCents'), q.get('maxPriceCents')]).toEqual(['10000', '30000'])
  })

  it('mapeia busca, coleção, ordenação e disponibilidade', () => {
    const f = parseCatalogParams({
      q: ' couro ',
      colecao: 'verao',
      ordem: 'menor-preco',
      disponivel: '1',
      pagina: '3',
    })
    expect(Object.fromEntries(toApiQuery(f))).toEqual({
      page: '3',
      pageSize: '12',
      sort: 'price_asc',
      q: 'couro',
      collection: 'verao',
      availability: 'in_stock',
    })
    expect(toApiQuery(f, { includeCollection: false }).has('collection')).toBe(false)
  })

  it('monta links que preservam filtros e voltam para a página 1 ao mudar filtro', () => {
    const f = parseCatalogParams({ q: 'couro', pagina: '3', ordem: 'nome' })
    expect(catalogHref('/bolsas', f, { pagina: 4 })).toBe('/bolsas?q=couro&ordem=nome&pagina=4')
    expect(catalogHref('/bolsas', f, { ordem: 'novidades' })).toBe(
      '/bolsas?q=couro&ordem=novidades',
    )
    expect(catalogHref('/bolsas', parseCatalogParams({}))).toBe('/bolsas')
  })
})
