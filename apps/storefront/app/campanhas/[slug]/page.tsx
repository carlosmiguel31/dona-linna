import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { SLUG_PATTERN } from '@dona-linna/shared/catalog'
import { ProductGrid } from '@/components/catalog/ProductCard'
import { Breadcrumbs } from '@/components/ui/Breadcrumbs'
import { ButtonLink } from '@/components/ui/Button'
import { Container, Eyebrow, Ornament } from '@/components/ui/primitives'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { api, safe } from '@/lib/api'
import { metaDescription } from '@/lib/seo'
import { readSiteConfig } from '@/lib/site'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ slug: string }> }

const load = cache((slug: string) => safe(() => api().getCampaign(slug)))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  if (!SLUG_PATTERN.test(slug)) return { title: 'Campanha não encontrada' }
  const res = await load(slug)
  if (!res.ok) return { title: 'Campanha', robots: { index: false, follow: false } }
  if (!res.value) return { title: 'Campanha não encontrada' }
  return {
    title: res.value.title,
    description: metaDescription({ seoDescription: null, description: res.value.description }),
    alternates: { canonical: `/campanhas/${slug}` },
  }
}

/**
 * Campanha vigente (ativa e dentro do período). Fora disso → 404. Mostra só o que foi
 * cadastrado: nenhum desconto, percentual ou contador de urgência é criado aqui.
 */
export default async function CampaignPage({ params }: Props) {
  const { slug } = await params
  if (!SLUG_PATTERN.test(slug)) notFound()
  const [campaign, products] = await Promise.all([
    load(slug),
    safe(() => api().getCampaignProducts(slug)),
  ])
  if (!campaign.ok || !products.ok)
    return (
      <Container className="py-16">
        <ErrorState
          action={
            <ButtonLink href={`/campanhas/${slug}`} variant="secondary">
              Tentar novamente
            </ButtonLink>
          }
        />
      </Container>
    )
  const c = campaign.value
  if (!c) notFound()

  return (
    <Container className="flex flex-col gap-8 py-6 sm:py-10">
      <Breadcrumbs
        siteUrl={readSiteConfig().url}
        items={[
          { href: '/', label: 'Início' },
          { href: `/campanhas/${c.slug}`, label: c.title },
        ]}
      />
      <header className="flex flex-col gap-4">
        <Eyebrow>Campanha</Eyebrow>
        <h1 className="font-serif text-[2.4rem] font-medium italic leading-tight text-ink sm:text-[3.2rem]">
          {c.title}
        </h1>
        <Ornament />
        {c.description && (
          <p className="max-w-prose whitespace-pre-line text-[0.98rem] leading-relaxed text-muted">
            {c.description}
          </p>
        )}
        {c.collections.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Coleções da campanha">
            {c.collections.map((col) => (
              <li key={col.slug}>
                <Link
                  href={`/colecoes/${col.slug}`}
                  className="inline-flex min-h-10 items-center rounded-full border border-line bg-white px-4 text-sm text-ink hover:border-cocoa"
                >
                  {col.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </header>
      <h2 className="sr-only">Bolsas da campanha</h2>
      {products.value.length === 0 ? (
        <EmptyState title="Em breve" description="As bolsas desta campanha aparecerão aqui." />
      ) : (
        <ProductGrid products={products.value} />
      )}
    </Container>
  )
}
