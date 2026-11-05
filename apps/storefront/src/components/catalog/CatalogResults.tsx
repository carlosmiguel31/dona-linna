import type { Paginated, PublicProductSummary } from '@dona-linna/shared'
import Link from 'next/link'
import {
  activeFilterChips,
  catalogHref,
  hasActiveFilters,
  type CatalogFilters,
} from '@/lib/catalog-params'
import { ButtonLink } from '../ui/Button'
import { Pagination } from '../ui/Pagination'
import { EmptyState } from '../ui/states'
import { ProductGrid } from './ProductCard'

/**
 * Resultado do catálogo com os três estados vazios possíveis:
 *  1. catálogo sem nenhuma bolsa publicada;
 *  2. filtros sem resultado;
 *  3. página além do fim.
 */
export function CatalogResults({
  result,
  filters,
  basePath = '/bolsas',
  scope = 'catalog',
  collectionName,
}: {
  result: Paginated<PublicProductSummary>
  filters: CatalogFilters
  basePath?: string
  scope?: 'catalog' | 'collection'
  collectionName?: (slug: string) => string | undefined
}) {
  const { data, pagination } = result
  const filtered = hasActiveFilters(filters)
  const chips = activeFilterChips(basePath, filters, collectionName, scope)
  const summary = (
    <div className="flex flex-col gap-3">
      <h2 className="sr-only">Resultados</h2>
      <p className="text-sm text-muted" role="status" aria-live="polite">
        {pagination.total === 0
          ? 'Nenhuma bolsa'
          : pagination.total === 1
            ? '1 bolsa'
            : `${pagination.total} bolsas`}
        {filtered && pagination.total > 0
          ? pagination.total === 1
            ? ' encontrada'
            : ' encontradas'
          : ''}
      </p>
      {chips.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Filtros aplicados">
          {chips.map((c) => (
            <li key={c.key}>
              <Link
                href={c.href}
                scroll={false}
                className="inline-flex min-h-9 items-center gap-2 rounded-full bg-rose-mist px-3 text-[0.8rem] text-ink hover:bg-rose-light"
              >
                {c.label}
                <span aria-hidden="true">×</span>
                <span className="sr-only">(remover filtro)</span>
              </Link>
            </li>
          ))}
          <li>
            <Link
              href={basePath}
              scroll={false}
              className="inline-flex min-h-9 items-center px-2 text-[0.8rem] text-cocoa underline underline-offset-4"
            >
              Limpar tudo
            </Link>
          </li>
        </ul>
      )}
    </div>
  )

  if (data.length === 0) {
    if (pagination.total > 0) {
      return (
        <div className="flex flex-col gap-8">
          {summary}
          <EmptyState
            title="Esta página não existe"
            description={`O catálogo tem ${pagination.totalPages} página(s).`}
            action={
              <ButtonLink
                href={catalogHref(basePath, filters, { pagina: 1 }, scope)}
                variant="secondary"
              >
                Ir para a primeira página
              </ButtonLink>
            }
          />
        </div>
      )
    }
    if (filtered) {
      return (
        <div className="flex flex-col gap-8">
          {summary}
          <EmptyState
            title="Nenhuma bolsa encontrada"
            description="Não encontramos bolsas com esses filtros. Tente ampliar a faixa de preço ou buscar outro termo."
            action={
              <ButtonLink href={basePath} variant="secondary">
                Limpar filtros
              </ButtonLink>
            }
          />
        </div>
      )
    }
    return (
      <EmptyState
        title="Em breve, novas bolsas"
        description="Ainda não há bolsas publicadas aqui. Volte em breve para conhecer a coleção."
      />
    )
  }

  return (
    <div className="flex flex-col gap-12">
      {summary}
      <ProductGrid products={data} />
      <Pagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        hrefFor={(p) => catalogHref(basePath, filters, { pagina: p }, scope)}
      />
    </div>
  )
}
