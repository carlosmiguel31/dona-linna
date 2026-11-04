import { ButtonLink } from '@/components/ui/Button'
import { Container } from '@/components/ui/primitives'
import { EmptyState } from '@/components/ui/states'

export default function NotFound() {
  return (
    <Container className="py-20">
      <EmptyState
        title="Página não encontrada"
        description="A página que você procura não existe ou não está mais disponível."
        action={<ButtonLink href="/bolsas">Ver bolsas</ButtonLink>}
      />
    </Container>
  )
}
