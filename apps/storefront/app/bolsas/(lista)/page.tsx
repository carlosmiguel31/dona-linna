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
    title: 'Bolsas',
    description: 'Todas as bolsas da Dona Linna.',
    alternates: { canonical: '/bolsas' },
    // Variações filtradas não devem ser indexadas como páginas separadas.
    ...(hasActiveFilters(filters) || filters.pagina > 1
      ? { robots: { index: false, follow: true } }
      : {}),
  }
}

export default async function CatalogPage({ searchParams }: Props) {
  const filters = parseCatalogParams(await searchParams)
  const [result, collections] = await Promise.all([
    safe(() => api().listProducts(toApiQuery(filters))),
    safe(() => api().listCollections()),
  ])

  return (
    <Container className="flex flex-col gap-10 py-12 sm:py-16">
      <SectionHeading
        as="h1"
        eyebrow="Catálogo"
        title={filters.q ? `Busca: “${filters.q}”` : 'Bolsas'}
      />
      <CatalogFilters filters={filters} collections={collections.ok ? collections.value : []} />
      {result.ok ? (
        <CatalogResults result={result.value} filters={filters} />
      ) : (
        <ErrorState
          action={
            <ButtonLink href={catalogHref('/bolsas', filters)} variant="secondary">
              Tentar novamente
            </ButtonLink>
          }
        />
      )}
    </Container>
  )
}
