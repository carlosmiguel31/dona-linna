import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { SLUG_PATTERN } from '@dona-linna/shared'
import { ProductDetailView, selectVariant } from '@/components/catalog/ProductDetailView'
import { ButtonLink } from '@/components/ui/Button'
import { Container } from '@/components/ui/primitives'
import { ErrorState } from '@/components/ui/states'
import { api, safe } from '@/lib/api'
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
  if (!SLUG_PATTERN.test(slug)) return {}
  const res = await loadProduct(slug)
  if (!res.ok || !res.value) return { title: 'Bolsa' }
  const p = res.value
  const description = p.seoDescription ?? p.description.slice(0, 160)
  const image = p.primaryImage?.url
  return {
    title: p.seoTitle ?? p.name,
    description,
    alternates: { canonical: `/bolsas/${p.slug}` },
    openGraph: {
      title: p.name,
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

  return (
    <Container className="py-8 sm:py-12">
      <nav aria-label="Trilha" className="mb-8 text-[0.78rem] text-muted">
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <Link href="/" className="hover:text-cocoa">
              Início
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link href="/bolsas" className="hover:text-cocoa">
              Bolsas
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-ink">
            {product.name}
          </li>
        </ol>
      </nav>
      <ProductDetailView product={product} selected={selected} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(productJsonLd(product, site.url)) }}
      />
    </Container>
  )
}
