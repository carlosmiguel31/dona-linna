import type { Metadata } from 'next'
import { CollectionCard } from '@/components/catalog/CollectionCard'
import { ButtonLink } from '@/components/ui/Button'
import { Container, SectionHeading } from '@/components/ui/primitives'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { api, safe } from '@/lib/api'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Coleções',
  description: 'Coleções de bolsas da Dona Linna.',
  alternates: { canonical: '/colecoes' },
}

export default async function CollectionsPage() {
  const res = await safe(() => api().listCollections())
  const visible = res.ok ? res.value.filter((c) => c.productCount > 0) : []

  return (
    <Container className="flex flex-col gap-10 py-12 sm:py-16">
      <SectionHeading as="h1" eyebrow="Curadoria" title="Coleções" />
      {!res.ok ? (
        <ErrorState
          action={
            <ButtonLink href="/colecoes" variant="secondary">
              Tentar novamente
            </ButtonLink>
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState
          title="Coleções em preparação"
          description="Ainda não há coleções publicadas. Enquanto isso, conheça todas as bolsas."
          action={
            <ButtonLink href="/bolsas" variant="secondary">
              Ver bolsas
            </ButtonLink>
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((c) => (
            <li key={c.slug}>
              <CollectionCard collection={c} />
            </li>
          ))}
        </ul>
      )}
    </Container>
  )
}
