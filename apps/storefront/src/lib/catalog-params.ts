import type { CatalogSort } from '@dona-linna/shared'
import { SLUG_PATTERN } from '@dona-linna/shared/catalog'
import { parseBRLToCents } from '@dona-linna/shared/format'
import { LIMITS } from '@dona-linna/shared/limits'

/**
 * Parâmetros amigáveis da URL do catálogo (pt-BR) ⇄ parâmetros da API.
 * Valores inválidos digitados na URL são descartados (a página não quebra);
 * a validação definitiva acontece na API.
 */

export const SORT_OPTIONS = [
  { value: 'destaques', api: 'featured', label: 'Destaques' },
  { value: 'novidades', api: 'newest', label: 'Novidades' },
  { value: 'menor-preco', api: 'price_asc', label: 'Menor preço' },
  { value: 'maior-preco', api: 'price_desc', label: 'Maior preço' },
  { value: 'nome', api: 'name_asc', label: 'Nome (A–Z)' },
  { value: 'colecao', api: 'collection', label: 'Ordem da coleção' },
] as const satisfies readonly { value: string; api: CatalogSort; label: string }[]

export type SortValue = (typeof SORT_OPTIONS)[number]['value']

export const PAGE_SIZE = 12

export type CatalogFilters = {
  q?: string
  colecao?: string
  /** Nome da cor, como exibido nos filtros. */
  cor?: string
  /** Texto em reais como digitado ("150" ou "150,00"). */
  min?: string
  max?: string
  disponivel: boolean
  ordem: SortValue
  pagina: number
}

type RawParams = Record<string, string | string[] | undefined>

const first = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v)?.trim() || undefined

function centsOrUndefined(text: string | undefined): number | undefined {
  if (!text) return undefined
  try {
    const cents = parseBRLToCents(text)
    return cents <= LIMITS.priceCentsMax ? cents : undefined
  } catch {
    return undefined
  }
}

/** Ordem padrão: "destaques" no catálogo; "ordem da coleção" dentro de uma coleção. */
export function defaultSort(scope: 'catalog' | 'collection'): SortValue {
  return scope === 'collection' ? 'colecao' : 'destaques'
}

export function parseCatalogParams(
  raw: RawParams,
  scope: 'catalog' | 'collection' = 'catalog',
): CatalogFilters {
  const q = first(raw.q)?.slice(0, LIMITS.searchMaxLength)
  const cor = first(raw.cor)
  const colecao = first(raw.colecao)
  const ordem = first(raw.ordem)
  const pagina = Number(first(raw.pagina))
  const min = first(raw.min)
  const max = first(raw.max)
  return {
    q,
    colecao: colecao && SLUG_PATTERN.test(colecao) ? colecao : undefined,
    cor: cor && cor.length <= LIMITS.colorMaxLength ? cor : undefined,
    min: centsOrUndefined(min) !== undefined ? min : undefined,
    max: centsOrUndefined(max) !== undefined ? max : undefined,
    disponivel: first(raw.disponivel) === '1',
    ordem:
      SORT_OPTIONS.some((o) => o.value === ordem) && (ordem !== 'colecao' || scope === 'collection')
        ? (ordem as SortValue)
        : defaultSort(scope),
    pagina: Number.isInteger(pagina) && pagina >= 1 && pagina <= LIMITS.pageMax ? pagina : 1,
  }
}

export function hasActiveFilters(f: CatalogFilters): boolean {
  return Boolean(f.q || f.colecao || f.cor || f.min || f.max || f.disponivel)
}

/** Filtros ativos como "etiquetas" removíveis (cada uma com o link sem aquele filtro). */
export function activeFilterChips(
  basePath: string,
  f: CatalogFilters,
  collectionName?: (slug: string) => string | undefined,
  scope: 'catalog' | 'collection' = 'catalog',
): { key: string; label: string; href: string }[] {
  const chips: { key: string; label: string; href: string }[] = []
  const without = (patch: Partial<CatalogFilters>) => catalogHref(basePath, f, patch, scope)
  if (f.q) chips.push({ key: 'q', label: `Busca: “${f.q}”`, href: without({ q: undefined }) })
  if (f.colecao)
    chips.push({
      key: 'colecao',
      label: `Coleção: ${collectionName?.(f.colecao) ?? f.colecao}`,
      href: without({ colecao: undefined }),
    })
  if (f.cor) chips.push({ key: 'cor', label: `Cor: ${f.cor}`, href: without({ cor: undefined }) })
  if (f.min)
    chips.push({ key: 'min', label: `A partir de R$ ${f.min}`, href: without({ min: undefined }) })
  if (f.max) chips.push({ key: 'max', label: `Até R$ ${f.max}`, href: without({ max: undefined }) })
  if (f.disponivel)
    chips.push({
      key: 'disponivel',
      label: 'Somente disponíveis',
      href: without({ disponivel: false }),
    })
  return chips
}

/** Converte os filtros da URL nos parâmetros da API. */
export function toApiQuery(
  f: CatalogFilters,
  opts: { includeCollection?: boolean } = {},
): URLSearchParams {
  const p = new URLSearchParams()
  p.set('page', String(f.pagina))
  p.set('pageSize', String(PAGE_SIZE))
  p.set('sort', SORT_OPTIONS.find((o) => o.value === f.ordem)!.api)
  if (f.q) p.set('q', f.q)
  if (f.colecao && opts.includeCollection !== false) p.set('collection', f.colecao)
  if (f.cor) p.set('color', f.cor)
  let min = centsOrUndefined(f.min)
  let max = centsOrUndefined(f.max)
  if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min]
  if (min !== undefined) p.set('minPriceCents', String(min))
  if (max !== undefined) p.set('maxPriceCents', String(max))
  if (f.disponivel) p.set('availability', 'in_stock')
  return p
}

/** Monta o href do catálogo mantendo filtros (mudar filtro volta para a página 1). */
export function catalogHref(
  basePath: string,
  f: CatalogFilters,
  patch: Partial<CatalogFilters> = {},
  scope: 'catalog' | 'collection' = 'catalog',
): string {
  const next = { ...f, ...('pagina' in patch ? {} : { pagina: 1 }), ...patch }
  const p = new URLSearchParams()
  if (next.q) p.set('q', next.q)
  if (next.colecao) p.set('colecao', next.colecao)
  if (next.cor) p.set('cor', next.cor)
  if (next.min) p.set('min', next.min)
  if (next.max) p.set('max', next.max)
  if (next.disponivel) p.set('disponivel', '1')
  if (next.ordem !== defaultSort(scope)) p.set('ordem', next.ordem)
  if (next.pagina > 1) p.set('pagina', String(next.pagina))
  const qs = p.toString()
  return qs ? `${basePath}?${qs}` : basePath
}
