import { CollectionCard } from '@/components/catalog/CollectionCard'
import { ProductGrid } from '@/components/catalog/ProductCard'
import { ButtonLink } from '@/components/ui/Button'
import { Container, Eyebrow, Ornament, SectionHeading } from '@/components/ui/primitives'
import { ContentPlaceholder, EmptyState, ErrorState, StatusTag } from '@/components/ui/states'
import { brandStory, purchaseInfo } from '@/config/store-info'
import { api, safe } from '@/lib/api'

// Catálogo vem da API em tempo de requisição (cache de dados de 60 s em lib/api).
export const dynamic = 'force-dynamic'

async function loadHome() {
  const featured = new URLSearchParams({ featured: 'true', pageSize: '4' })
  const newest = new URLSearchParams({ sort: 'newest', pageSize: '4' })
  const [highlights, collections] = await Promise.all([
    safe(async () => {
      const f = await api().listProducts(featured)
      // Sem destaques marcados: mostra as bolsas publicadas mais recentes.
      return f.data.length > 0 ? f.data : (await api().listProducts(newest)).data
    }),
    safe(() => api().listCollections()),
  ])
  return { highlights, collections }
}

export default async function HomePage() {
  const { highlights, collections } = await loadHome()
  const visibleCollections = collections.ok
    ? collections.value.filter((c) => c.productCount > 0)
    : []

  return (
    <>
      {/* Hero — tipográfico até a loja fornecer a fotografia principal */}
      <section className="relative overflow-hidden bg-[radial-gradient(120%_70%_at_50%_0%,var(--color-rose-light),transparent_72%)]">
        <Container className="flex flex-col items-center gap-6 py-20 text-center sm:py-28">
          <Eyebrow>Loja oficial</Eyebrow>
          <h1 className="animate-rise font-serif text-[2.8rem] font-medium italic leading-[1.05] text-ink sm:text-[4rem]">
            Bolsas Dona Linna
          </h1>
          <Ornament />
          <p className="max-w-md text-[0.98rem] leading-relaxed text-muted">
            Conheça as bolsas da Dona Linna e encontre a sua.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <ButtonLink href="/bolsas">Ver bolsas</ButtonLink>
            <ButtonLink href="/colecoes" variant="secondary">
              Coleções
            </ButtonLink>
          </div>
        </Container>
      </section>

      {/* Bolsas em destaque */}
      <section aria-labelledby="destaques" className="py-16 sm:py-20">
        <Container className="flex flex-col gap-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div id="destaques">
              <SectionHeading eyebrow="Seleção" title="Bolsas em destaque" />
            </div>
            {highlights.ok && highlights.value.length > 0 && (
              <ButtonLink href="/bolsas" variant="ghost" size="sm">
                Ver todas →
              </ButtonLink>
            )}
          </div>
          {!highlights.ok ? (
            <ErrorState description="Não foi possível carregar as bolsas agora. Tente novamente em instantes." />
          ) : highlights.value.length === 0 ? (
            <EmptyState
              title="Em breve, novas bolsas"
              description="As primeiras bolsas da loja aparecerão aqui assim que forem publicadas."
            />
          ) : (
            <ProductGrid products={highlights.value} />
          )}
        </Container>
      </section>

      {/* Apresentação da marca */}
      <section aria-labelledby="marca" className="bg-white/70 py-16 sm:py-20">
        <Container className="grid items-center gap-10 lg:grid-cols-2">
          <div id="marca">
            <SectionHeading eyebrow="Sobre" title="A Dona Linna" />
          </div>
          {brandStory.text ? (
            <p className="text-[0.98rem] leading-relaxed text-ink">{brandStory.text}</p>
          ) : (
            <ContentPlaceholder label="Texto de apresentação da marca">
              A história e a proposta da Dona Linna serão escritas pela própria marca. Este espaço
              não usa texto provisório.
            </ContentPlaceholder>
          )}
        </Container>
      </section>

      {/* Coleções */}
      <section aria-labelledby="colecoes" className="py-16 sm:py-20">
        <Container className="flex flex-col gap-10">
          <div id="colecoes">
            <SectionHeading eyebrow="Curadoria" title="Coleções" />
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
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visibleCollections.map((c) => (
                <li key={c.slug}>
                  <CollectionCard collection={c} />
                </li>
              ))}
            </ul>
          )}
        </Container>
      </section>

      {/* Informações da compra — cada item com status explícito */}
      <section aria-labelledby="compra" className="border-y border-line bg-white/70 py-14">
        <Container className="flex flex-col gap-8">
          <h2
            id="compra"
            className="text-center text-[0.78rem] font-medium uppercase tracking-[0.24em] text-cocoa"
          >
            Como funciona a compra
          </h2>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {purchaseInfo.map((item) => (
              <li
                key={item.title}
                className="flex flex-col gap-2 rounded-card bg-cream/80 p-5 ring-1 ring-line"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-serif text-xl italic text-ink">{item.title}</p>
                  <StatusTag status={item.status} />
                </div>
                <p className="text-sm leading-relaxed text-muted">{item.description}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>
    </>
  )
}
