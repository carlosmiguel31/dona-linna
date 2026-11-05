import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { SLUG_PATTERN } from '@dona-linna/shared'
import { CatalogFilters } from '@/components/catalog/CatalogFilters'
import { CatalogResults } from '@/components/catalog/CatalogResults'
import { ProductImage } from '@/components/catalog/ProductImage'
import { Breadcrumbs } from '@/components/ui/Breadcrumbs'
import { ButtonLink } from '@/components/ui/Button'
import { Container, Eyebrow, Ornament } from '@/components/ui/primitives'
import { ErrorState } from '@/components/ui/states'
import { api, safe } from '@/lib/api'
import { hasActiveFilters, parseCatalogParams, toApiQuery } from '@/lib/catalog-params'
import { metaDescription } from '@/lib/seo'
import { readSiteConfig } from '@/lib/site'

export const dynamic = 'force-dynamic'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const loadCollection = cache((slug: string) => safe(() => api().getCollection(slug)))

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { slug } = await params
  if (!SLUG_PATTERN.test(slug)) return { title: 'Coleção não encontrada' }
  const res = await loadCollection(slug)
  if (!res.ok) return { title: 'Coleção', robots: { index: false, follow: false } }
  if (!res.value) return { title: 'Coleção não encontrada' }
  const c = res.value
  const filters = parseCatalogParams(await searchParams, 'collection')
  const description =
    metaDescription({ seoDescription: c.seoDescription, description: c.description }) ??
    `Coleção ${c.name} da Dona Linna.`
  return {
    title: c.seoTitle ?? c.name,
    description,
    alternates: { canonical: `/colecoes/${slug}` },
    openGraph: {
      type: 'website',
      url: `/colecoes/${slug}`,
      title: c.seoTitle ?? c.name,
      description,
      ...(c.cover?.url ? { images: [{ url: c.cover.url, alt: c.cover.alt }] } : {}),
    },
    ...(hasActiveFilters(filters) || filters.pagina > 1 || filters.ordem !== 'colecao'
      ? { robots: { index: false, follow: true } }
      : {}),
  }
}

export default async function CollectionPage({ params, searchParams }: Props) {
  const { slug } = await params
  if (!SLUG_PATTERN.test(slug)) notFound()
  const filters = { ...parseCatalogParams(await searchParams, 'collection'), colecao: undefined }
  const basePath = `/colecoes/${slug}`

  const [collection, result, facets] = await Promise.all([
    loadCollection(slug),
    safe(() =>
      api().listCollectionProducts(slug, toApiQuery(filters, { includeCollection: false })),
    ),
    safe(() => api().getFacets(slug)),
  ])

  // Inexistente, arquivada ou não publicada: a API responde 404 → página "não encontrada".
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
  const c = collection.value!

  return (
    <Container className="flex flex-col gap-8 py-6 sm:py-10">
      <Breadcrumbs
        siteUrl={readSiteConfig().url}
        items={[
          { href: '/', label: 'Início' },
          { href: '/colecoes', label: 'Coleções' },
          { href: basePath, label: c.name },
        ]}
      />
      <header
        className={`grid items-center gap-8 ${c.cover?.url ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]' : ''}`}
      >
        <div className="flex flex-col gap-4">
          <Eyebrow>Coleção</Eyebrow>
          <h1 className="font-serif text-[2.4rem] font-medium italic leading-tight text-ink sm:text-[3.2rem]">
            {c.name}
          </h1>
          <Ornament />
          {c.description && (
            <p className="max-w-prose whitespace-pre-line text-[0.98rem] leading-relaxed text-muted">
              {c.description}
            </p>
          )}
        </div>
        {c.cover?.url && (
          <ProductImage
            image={c.cover}
            fallbackAlt={c.name}
            eager
            aspect="16 / 10"
            sizes="(min-width: 1024px) 55vw, 100vw"
          />
        )}
      </header>

      <div className="grid gap-8 lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:gap-12">
        <CatalogFilters
          filters={filters}
          collections={[]}
          facets={facets.ok ? facets.value : null}
          basePath={basePath}
          scope="collection"
        />
        <CatalogResults
          result={result.value}
          filters={filters}
          basePath={basePath}
          scope="collection"
        />
      </div>
    </Container>
  )
}
