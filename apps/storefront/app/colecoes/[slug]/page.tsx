import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { SLUG_PATTERN } from '@dona-linna/shared'
import { CatalogFilters } from '@/components/catalog/CatalogFilters'
import { CatalogResults } from '@/components/catalog/CatalogResults'
import { ButtonLink } from '@/components/ui/Button'
import { Container, SectionHeading } from '@/components/ui/primitives'
import { ErrorState } from '@/components/ui/states'
import { api, safe } from '@/lib/api'
import { hasActiveFilters, parseCatalogParams, toApiQuery } from '@/lib/catalog-params'

export const dynamic = 'force-dynamic'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const loadCollection = cache((slug: string) => safe(() => api().getCollection(slug)))

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { slug } = await params
  if (!SLUG_PATTERN.test(slug)) return {}
  const res = await loadCollection(slug)
  if (!res.ok || !res.value) return { title: 'Coleção' }
  const filters = parseCatalogParams(await searchParams)
  return {
    title: res.value.seoTitle ?? res.value.name,
    description:
      res.value.seoDescription ??
      res.value.description ??
      `Coleção ${res.value.name} da Dona Linna.`,
    alternates: { canonical: `/colecoes/${slug}` },
    ...(hasActiveFilters(filters) || filters.pagina > 1
      ? { robots: { index: false, follow: true } }
      : {}),
  }
}

export default async function CollectionPage({ params, searchParams }: Props) {
  const { slug } = await params
  if (!SLUG_PATTERN.test(slug)) notFound()
  const filters = { ...parseCatalogParams(await searchParams), colecao: undefined }
  const basePath = `/colecoes/${slug}`

  const [collection, result] = await Promise.all([
    loadCollection(slug),
    safe(() =>
      api().listCollectionProducts(slug, toApiQuery(filters, { includeCollection: false })),
    ),
  ])

  if (collection.ok && !collection.value) notFound()
  if (!collection.ok || !result.ok || !result.value) {
    return (
      <Container className="py-16">
        <ErrorState
          action={
            <ButtonLink href={basePath} variant="secondary">
              Tentar novamente
            </ButtonLink>
          }
        />
      </Container>
    )
  }

  return (
    <Container className="flex flex-col gap-10 py-12 sm:py-16">
      <SectionHeading
        as="h1"
        eyebrow="Coleção"
        title={collection.value!.name}
        description={collection.value!.description ?? undefined}
      />
      <CatalogFilters
        filters={filters}
        collections={[]}
        basePath={basePath}
        showCollection={false}
      />
      <CatalogResults result={result.value} filters={filters} basePath={basePath} />
    </Container>
  )
}
