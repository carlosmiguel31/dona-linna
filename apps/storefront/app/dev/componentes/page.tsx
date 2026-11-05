import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import type { PublicProductDetail, PublicProductSummary } from '@dona-linna/shared'
import { CatalogResults } from '@/components/catalog/CatalogResults'
import { ProductGrid, ProductGridSkeleton } from '@/components/catalog/ProductCard'
import { ProductDetailView } from '@/components/catalog/ProductDetailView'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Checkbox, Field, Input, Select } from '@/components/ui/Field'
import { Pagination } from '@/components/ui/Pagination'
import { Badge, Container, SectionHeading } from '@/components/ui/primitives'
import { ContentPlaceholder, EmptyState, ErrorState, StatusTag } from '@/components/ui/states'
import { parseCatalogParams } from '@/lib/catalog-params'

export const metadata: Metadata = {
  title: 'Prévia de componentes',
  robots: { index: false, follow: false },
}

/**
 * PRÉVIA VISUAL DE DESENVOLVIMENTO — dados FICTÍCIOS, claramente identificados.
 * Esta página não existe em produção (404) e nada aqui é vendido.
 */
const DEMO = '[Exemplo fictício]'

const demo = (n: number, patch: Partial<PublicProductSummary> = {}): PublicProductSummary => ({
  slug: `exemplo-${n}`,
  name: `${DEMO} Bolsa ${n}`,
  priceCents: 10000 * n + 9990,
  priceVaries: n % 2 === 0,
  compareAtPriceCents: null,
  available: true,
  isFeatured: false,
  primaryImage: null,
  colors: [
    { name: 'Preto', hex: '#2B2522' },
    { name: 'Caramelo', hex: '#B07A4F' },
  ],
  ...patch,
})

const products = [
  demo(1),
  demo(2, { compareAtPriceCents: 39990 }),
  demo(3, { available: false }),
  demo(4, { colors: [{ name: 'Nude', hex: null }] }),
]

const detail: PublicProductDetail = {
  ...demo(1),
  description: 'Texto de exemplo para visualizar a página de produto. Não descreve uma bolsa real.',
  shortDescription: null,
  material: '[exemplo]',
  referenceCode: 'EXEMPLO-01',
  seoTitle: null,
  seoDescription: null,
  publishedAt: null,
  images: [],
  collections: [{ slug: 'exemplo', name: '[Exemplo] Coleção' }],
  variants: [
    {
      sku: 'EX-PRETO',
      color: 'Preto',
      colorHex: '#2B2522',
      model: null,
      priceCents: 19990,
      available: true,
    },
    {
      sku: 'EX-CARAMELO',
      color: 'Caramelo',
      colorHex: '#B07A4F',
      model: null,
      priceCents: 19990,
      available: false,
    },
  ],
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-6 border-t border-line pt-10">
      <h2 className="text-[0.8rem] font-medium uppercase tracking-[0.2em] text-cocoa">{title}</h2>
      {children}
    </section>
  )
}

export default function ComponentsPreview() {
  if (process.env.NODE_ENV === 'production') notFound()
  const noFilters = parseCatalogParams({})
  const withFilters = parseCatalogParams({ q: 'exemplo' })
  const empty = { data: [], pagination: { page: 1, pageSize: 12, total: 0, totalPages: 0 } }

  return (
    <Container className="flex flex-col gap-12 py-10">
      <div
        role="note"
        className="rounded-card border-2 border-warning bg-warning-soft px-5 py-4 text-sm text-warning"
      >
        <strong>PRÉVIA DE DESENVOLVIMENTO.</strong> Todos os produtos desta página são fictícios e
        servem apenas para revisar o visual. Não estão à venda. Esta página responde 404 em
        produção.
      </div>

      <SectionHeading as="h1" eyebrow="Design system" title="Componentes da loja" />

      <Section title="Botões e selos">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primário</Button>
          <Button variant="secondary">Secundário</Button>
          <Button variant="ghost">Terciário</Button>
          <Button disabled>Desabilitado</Button>
          <ButtonLink href="#" size="sm">
            Link pequeno
          </ButtonLink>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>Esgotada</Badge>
          <Badge tone="brand">Oferta</Badge>
          <Badge tone="success">Disponível</Badge>
          <Badge tone="warning">Aviso</Badge>
          <Badge tone="danger">Erro</Badge>
          <StatusTag status="planned" />
          <StatusTag status="pending" />
        </div>
      </Section>

      <Section title="Cartões de produto (dados fictícios)">
        <ProductGrid products={products} />
      </Section>

      <Section title="Carregando">
        <ProductGridSkeleton count={4} />
      </Section>

      <Section title="Estados vazios e de erro">
        <CatalogResults result={empty} filters={noFilters} />
        <CatalogResults result={empty} filters={withFilters} />
        <ErrorState />
        <ContentPlaceholder label="Conteúdo a fornecer pela loja">
          Exemplo de espaço reservado.
        </ContentPlaceholder>
      </Section>

      <Section title="Formulário">
        <div className="grid max-w-2xl gap-5 sm:grid-cols-2">
          <Field id="d-nome" label="Campo" hint="Texto de ajuda">
            <Input id="d-nome" placeholder="Digite" />
          </Field>
          <Field id="d-erro" label="Campo com erro" error="Mensagem de erro clara e específica">
            <Input
              id="d-erro"
              aria-invalid="true"
              aria-describedby="d-erro-error"
              defaultValue="valor"
            />
          </Field>
          <Field id="d-sel" label="Seleção">
            <Select id="d-sel">
              <option>Opção</option>
            </Select>
          </Field>
          <Checkbox label="Caixa de seleção" />
        </div>
      </Section>

      <Section title="Paginação">
        <Pagination page={4} totalPages={9} hrefFor={(p) => `#p${p}`} />
      </Section>

      <Section title="Página de produto (dados fictícios)">
        <ProductDetailView product={detail} selected={detail.variants[0]} />
      </Section>

      <EmptyState compact title="Fim da prévia" />
    </Container>
  )
}
