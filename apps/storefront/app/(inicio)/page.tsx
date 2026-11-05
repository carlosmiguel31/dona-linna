import type { Metadata } from 'next'
import Link from 'next/link'
import type { PublicProductSummary } from '@dona-linna/shared'
import { CollectionCard } from '@/components/catalog/CollectionCard'
import { ProductGrid, productHref } from '@/components/catalog/ProductCard'
import { ProductImage } from '@/components/catalog/ProductImage'
import { ButtonLink } from '@/components/ui/Button'
import { Container, Eyebrow, Ornament, SectionHeading } from '@/components/ui/primitives'
import { EmptyState, ErrorState, StatusTag } from '@/components/ui/states'
import { BannerHero } from '@/components/marketing/BannerHero'
import { purchaseInfo } from '@/config/store-info'
import { api, safe } from '@/lib/api'

// Catálogo vem da API a cada requisição (com o cache de dados de lib/api: tag "catalog", 60 s).
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  alternates: { canonical: '/' },
}

async function loadHome() {
  const [featured, newest, collections, facets, heroBanners, secondaryBanners, settings] =
    await Promise.all([
      safe(() => api().listProducts(new URLSearchParams({ featured: 'true', pageSize: '4' }))),
      safe(() => api().listProducts(new URLSearchParams({ sort: 'newest', pageSize: '8' }))),
      safe(() => api().listCollections()),
      safe(() => api().getFacets()),
      safe(() => api().getBanners('home_hero')),
      safe(() => api().getBanners('home_secondary')),
      safe(() => api().getSettings()),
    ])
  return { featured, newest, collections, facets, heroBanners, secondaryBanners, settings }
}

/** Até 3 fotos reais para o hero (destaques primeiro, depois novidades). */
function heroPicks(...lists: PublicProductSummary[][]) {
  const picks: PublicProductSummary[] = []
  for (const p of lists.flat()) {
    if (picks.length === 3) break
    if (p.primaryImage?.url && !picks.some((x) => x.slug === p.slug)) picks.push(p)
  }
  return picks
}

const sectionPad = 'py-14 sm:py-20'

export default async function HomePage() {
  const { featured, newest, collections, facets, heroBanners, secondaryBanners, settings } =
    await loadHome()
  // Banners do painel (publicados e vigentes). Sem banners ou API fora do ar: hero editorial.
  const banners = heroBanners.ok ? heroBanners.value : []
  const strip = secondaryBanners.ok ? secondaryBanners.value : []
  const s = settings.ok ? settings.value : null
  const featuredList = featured.ok ? featured.value.data : []
  const featuredSlugs = new Set(featuredList.map((p) => p.slug))
  // Novidades sem repetir o que já está em destaque (até 4).
  const newestList = newest.ok
    ? newest.value.data.filter((p) => !featuredSlugs.has(p.slug)).slice(0, 4)
    : []
  const picks = heroPicks(featuredList, newest.ok ? newest.value.data : [])
  const visibleCollections = collections.ok
    ? collections.value.filter((c) => c.productCount > 0)
    : []
  const colors = facets.ok ? facets.value.colors.slice(0, 8) : []
  const catalogDown = !featured.ok && !newest.ok

  return (
    <>
      {banners.length > 0 ? (
        <section className="border-b border-line/70 py-6 sm:py-8">
          <Container>
            <h1 className="sr-only">{s?.storeName ?? 'Dona Linna'} — bolsas femininas</h1>
            <BannerHero banners={banners} />
          </Container>
        </section>
      ) : (
        /* Hero editorial: texto da marca + fotos reais do catálogo, quando houver */
        <section className="overflow-hidden border-b border-line/70 bg-[radial-gradient(110%_80%_at_15%_0%,var(--color-rose-light),transparent_70%)]">
          <Container
            className={`grid items-center gap-10 py-14 sm:py-20 ${picks.length > 0 ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]' : ''}`}
          >
            <div
              className={`flex flex-col gap-6 ${picks.length > 0 ? 'items-start' : 'items-center text-center'}`}
            >
              <Eyebrow>Bolsas femininas</Eyebrow>
              <h1 className="animate-rise font-serif text-[3rem] font-medium italic leading-[1.02] text-ink sm:text-[4.4rem]">
                Dona Linna
              </h1>
              <Ornament />
              <p className="max-w-md text-[1rem] leading-relaxed text-muted">
                Conheça as bolsas da Dona Linna e encontre a sua.
              </p>
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
                <ButtonLink href="/bolsas">Ver bolsas</ButtonLink>
                <ButtonLink href="/colecoes" variant="secondary">
                  Coleções
                </ButtonLink>
              </div>
            </div>
            {picks.length > 0 && (
              <ul
                className="grid grid-cols-3 items-end gap-3 sm:gap-4"
                aria-label="Algumas bolsas da loja"
              >
                {picks.map((p, i) => (
                  <li key={p.slug} className={i === 1 ? '-translate-y-6 sm:-translate-y-10' : ''}>
                    <Link
                      href={productHref(p.slug)}
                      className="group block rounded-card focus-visible:outline-offset-4"
                    >
                      <ProductImage
                        image={p.primaryImage}
                        fallbackAlt={p.name}
                        eager
                        sizes="(min-width: 1024px) 18vw, 32vw"
                        className="shadow-lift"
                      />
                      <span className="sr-only">{p.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Container>
        </section>
      )}

      {catalogDown ? (
        <section className={sectionPad}>
          <Container>
            <ErrorState description="Não foi possível carregar as bolsas agora. Tente novamente em instantes." />
          </Container>
        </section>
      ) : featuredList.length === 0 && newestList.length === 0 ? (
        <section className={sectionPad}>
          <Container>
            <EmptyState
              title="Em breve, novas bolsas"
              description="As primeiras bolsas da loja aparecerão aqui assim que forem publicadas."
            />
          </Container>
        </section>
      ) : (
        <>
          {featuredList.length > 0 && (
            <ProductSection
              id="destaques"
              eyebrow="Seleção"
              title="Em destaque"
              href="/bolsas"
              products={featuredList}
            />
          )}
          {newestList.length > 0 && (
            <ProductSection
              id="novidades"
              eyebrow="Recém-chegadas"
              title="Novidades"
              href="/bolsas?ordem=novidades"
              products={newestList}
              tinted
            />
          )}
        </>
      )}

      {strip.length > 0 && (
        <section aria-label="Destaque" className="pb-6">
          <Container>
            <BannerHero banners={strip.slice(0, 1)} />
          </Container>
        </section>
      )}

      {colors.length > 1 && (
        <section aria-labelledby="descobrir" className={sectionPad}>
          <Container className="flex flex-col gap-8">
            <SectionHeading id="descobrir" eyebrow="Descubra" title="Explore por cor" />
            <ul className="flex flex-wrap gap-2.5">
              {colors.map((c) => (
                <li key={c.name}>
                  <Link
                    href={`/bolsas?cor=${encodeURIComponent(c.name)}`}
                    className="inline-flex min-h-11 items-center gap-2.5 rounded-full border border-line bg-white px-4 text-sm text-ink transition-colors hover:border-cocoa"
                  >
                    <span
                      className="size-4 rounded-full ring-1 ring-black/10"
                      style={{ background: c.hex ?? 'var(--color-rose-light)' }}
                      aria-hidden="true"
                    />
                    {c.name}
                    <span className="text-muted">{` (${c.count})`}</span>
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href="/bolsas?disponivel=1"
                  className="inline-flex min-h-11 items-center rounded-full bg-rose-mist px-4 text-sm text-ink hover:bg-rose-light"
                >
                  Disponíveis agora →
                </Link>
              </li>
            </ul>
          </Container>
        </section>
      )}

      <section aria-labelledby="colecoes" className={`bg-white/70 ${sectionPad}`}>
        <Container className="flex flex-col gap-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <SectionHeading id="colecoes" eyebrow="Curadoria" title="Coleções" />
            {visibleCollections.length > 0 && (
              <ButtonLink href="/colecoes" variant="ghost" size="sm">
                Todas as coleções →
              </ButtonLink>
            )}
          </div>
          {!collections.ok ? (
            <ErrorState description="Não foi possível carregar as coleções agora." />
          ) : visibleCollections.length === 0 ? (
            <EmptyState
              compact
              title="Coleções em preparação"
              description="As coleções serão exibidas aqui quando forem publicadas."
            />
          ) : (
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleCollections.slice(0, 3).map((c) => (
                <li key={c.slug}>
                  <CollectionCard collection={c} />
                </li>
              ))}
            </ul>
          )}
        </Container>
      </section>

      {/* Texto da marca: só o aprovado no painel (Configurações → Descrição institucional). */}
      {s?.about && (
        <section aria-labelledby="marca" className={sectionPad}>
          <Container className="grid items-center gap-10 lg:grid-cols-2">
            <SectionHeading id="marca" eyebrow="Sobre" title="A Dona Linna" />
            <p className="whitespace-pre-line text-[0.98rem] leading-relaxed text-ink">{s.about}</p>
          </Container>
        </section>
      )}

      {/* Informações da compra — cada item com status explícito (pode ser ocultado no painel) */}
      {(s?.showPurchaseInfo ?? true) && (
        <section aria-labelledby="compra" className="border-t border-line py-14">
          <Container className="flex flex-col gap-8">
            <h2
              id="compra"
              className="text-center text-[0.78rem] font-medium uppercase tracking-[0.24em] text-cocoa"
            >
              Como funciona a compra
            </h2>
            <ul className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
              {purchaseInfo.map((item) => (
                <li key={item.title} className="flex flex-col gap-2 border-t border-line pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-serif text-[1.15rem] italic text-ink">{item.title}</p>
                    <StatusTag status={item.status} />
                  </div>
                  <p className="text-sm leading-relaxed text-muted">{item.description}</p>
                </li>
              ))}
            </ul>
          </Container>
        </section>
      )}
    </>
  )
}

function ProductSection({
  id,
  eyebrow,
  title,
  href,
  products,
  tinted = false,
}: {
  id: string
  eyebrow: string
  title: string
  href: string
  products: PublicProductSummary[]
  tinted?: boolean
}) {
  return (
    <section aria-labelledby={id} className={`${tinted ? 'bg-white/70' : ''} ${sectionPad}`}>
      <Container className="flex flex-col gap-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <SectionHeading id={id} eyebrow={eyebrow} title={title} />
          <ButtonLink href={href} variant="ghost" size="sm">
            Ver todas →
          </ButtonLink>
        </div>
        <ProductGrid products={products} eagerCount={0} />
      </Container>
    </section>
  )
}
