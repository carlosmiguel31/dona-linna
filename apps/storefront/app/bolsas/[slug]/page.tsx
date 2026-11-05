import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { SLUG_PATTERN } from '@dona-linna/shared'
import { ProductGrid } from '@/components/catalog/ProductCard'
import { ProductDetailView, selectVariant } from '@/components/catalog/ProductDetailView'
import { Breadcrumbs } from '@/components/ui/Breadcrumbs'
import { ButtonLink } from '@/components/ui/Button'
import { Container, SectionHeading } from '@/components/ui/primitives'
import { ErrorState } from '@/components/ui/states'
import { api, safe } from '@/lib/api'
import { metaDescription } from '@/lib/seo'
import { readSiteConfig } from '@/lib/site'
import { productJsonLd, serializeJsonLd } from '@/lib/structured-data'

export const dynamic = 'force-dynamic'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

// Deduplica a chamada entre generateMetadata e a página.
const loadProduct = cache((slug: string) => safe(() => api().getProduct(slug)))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  if (!SLUG_PATTERN.test(slug)) return { title: 'Bolsa não encontrada' }
  const res = await loadProduct(slug)
  // Indisponibilidade da API: página de erro, nunca indexada.
  if (!res.ok) return { title: 'Bolsa', robots: { index: false, follow: false } }
  if (!res.value) return { title: 'Bolsa não encontrada' }
  const p = res.value
  const description = metaDescription(p)
  const image = p.primaryImage?.url
  return {
    title: p.seoTitle ?? p.name,
    description,
    // Canonical sem ?cor=: as cores são a mesma página.
    alternates: { canonical: `/bolsas/${p.slug}` },
    openGraph: {
      type: 'website',
      url: `/bolsas/${p.slug}`,
      title: p.seoTitle ?? p.name,
      description,
      ...(image ? { images: [{ url: image, alt: p.primaryImage!.alt }] } : {}),
    },
  }
}

export default async function ProductPage({ params, searchParams }: Props) {
  const { slug } = await params
  if (!SLUG_PATTERN.test(slug)) notFound()
  const res = await loadProduct(slug)

  if (!res.ok) {
    return (
      <Container className="py-16">
        <ErrorState
          action={
            <ButtonLink href={`/bolsas/${slug}`} variant="secondary">
              Tentar novamente
            </ButtonLink>
          }
        />
      </Container>
    )
  }
  const product = res.value
  if (!product) notFound()

  const cor = (await searchParams).cor
  const selected = selectVariant(product, typeof cor === 'string' ? cor : undefined)
  const site = readSiteConfig()
  const related = await safe(() => api().getRelated(product.slug))

  return (
    <Container className="flex flex-col gap-8 py-6 sm:py-10">
      <Breadcrumbs
        siteUrl={site.url}
        items={[
          { href: '/', label: 'Início' },
          { href: '/bolsas', label: 'Bolsas' },
          { href: `/bolsas/${product.slug}`, label: product.name },
        ]}
      />
      <ProductDetailView product={product} selected={selected} />

      {related.ok && related.value.length > 0 && (
        <section
          aria-labelledby="relacionadas"
          className="flex flex-col gap-8 border-t border-line pt-12"
        >
          <SectionHeading
            id="relacionadas"
            eyebrow="Da mesma coleção"
            title="Você também pode gostar"
          />
          <ProductGrid products={related.value} eagerCount={0} />
        </section>
      )}

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(productJsonLd(product, site.url)) }}
      />
    </Container>
  )
}
