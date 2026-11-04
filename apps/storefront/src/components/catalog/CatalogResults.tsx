import type { Paginated, PublicProductSummary } from '@dona-linna/shared'
import { catalogHref, hasActiveFilters, type CatalogFilters } from '@/lib/catalog-params'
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
}: {
  result: Paginated<PublicProductSummary>
  filters: CatalogFilters
  basePath?: string
}) {
  const { data, pagination } = result
  const filtered = hasActiveFilters(filters)

  if (data.length === 0) {
    if (pagination.total > 0) {
      return (
        <EmptyState
          title="Esta página não existe"
          description={`O catálogo tem ${pagination.totalPages} página(s).`}
          action={
            <ButtonLink href={catalogHref(basePath, filters, { pagina: 1 })} variant="secondary">
              Ir para a primeira página
            </ButtonLink>
          }
        />
      )
    }
    if (filtered) {
      return (
        <EmptyState
          title="Nenhuma bolsa encontrada"
          description="Não encontramos bolsas com esses filtros. Tente ampliar a faixa de preço ou buscar outro termo."
          action={
            <ButtonLink href={basePath} variant="secondary">
              Limpar filtros
            </ButtonLink>
          }
        />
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
      <p className="text-sm text-muted" aria-live="polite">
        {pagination.total === 1 ? '1 bolsa' : `${pagination.total} bolsas`}
        {filtered ? ' encontradas' : ''}
      </p>
      <ProductGrid products={data} />
      <Pagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        hrefFor={(p) => catalogHref(basePath, filters, { pagina: p })}
      />
    </div>
  )
}
