import type { Metadata } from 'next'
import { CatalogFilters } from '@/components/catalog/CatalogFilters'
import { CatalogResults } from '@/components/catalog/CatalogResults'
import { ButtonLink } from '@/components/ui/Button'
import { Container, SectionHeading } from '@/components/ui/primitives'
import { ErrorState } from '@/components/ui/states'
import { api, safe } from '@/lib/api'
import { catalogHref, hasActiveFilters, parseCatalogParams, toApiQuery } from '@/lib/catalog-params'

export const dynamic = 'force-dynamic'

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const filters = parseCatalogParams(await searchParams)
  return {
    title: filters.q ? `Busca: ${filters.q}` : 'Bolsas',
    description: 'Todas as bolsas da Dona Linna.',
    alternates: { canonical: '/bolsas' },
    // Buscas, filtros e páginas seguintes não são páginas próprias para buscadores.
    ...(hasActiveFilters(filters) || filters.pagina > 1 || filters.ordem !== 'destaques'
      ? { robots: { index: false, follow: true } }
      : {}),
  }
}

export default async function CatalogPage({ searchParams }: Props) {
  const filters = parseCatalogParams(await searchParams)
  const [result, collections, facets] = await Promise.all([
    safe(() => api().listProducts(toApiQuery(filters))),
    safe(() => api().listCollections()),
    safe(() => api().getFacets()),
  ])
  const collectionList = collections.ok ? collections.value.filter((c) => c.productCount > 0) : []
  const nameOf = (slug: string) => collectionList.find((c) => c.slug === slug)?.name

  return (
    <Container className="flex flex-col gap-8 py-10 sm:py-14">
      <SectionHeading
        as="h1"
        eyebrow="Catálogo"
        title={filters.q ? `Busca: “${filters.q}”` : 'Bolsas'}
      />
      <div className="grid gap-8 lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:gap-12">
        <CatalogFilters
          filters={filters}
          collections={collectionList}
          facets={facets.ok ? facets.value : null}
        />
        {result.ok ? (
          <CatalogResults result={result.value} filters={filters} collectionName={nameOf} />
        ) : (
          <ErrorState
            action={
              <ButtonLink href={catalogHref('/bolsas', filters)} variant="secondary">
                Tentar novamente
              </ButtonLink>
            }
          />
        )}
      </div>
    </Container>
  )
}
