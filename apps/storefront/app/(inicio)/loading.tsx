import { ProductGridSkeleton } from '@/components/catalog/ProductCard'
// Só envolve a página inicial (não as rotas dinâmicas que podem responder 404).
import { Container, Skeleton } from '@/components/ui/primitives'

export default function Loading() {
  return (
    <Container className="flex flex-col gap-10 py-12 sm:py-16">
      <span className="sr-only" role="status">
        Carregando…
      </span>
      <Skeleton className="h-10 w-48 rounded-full" />
      <ProductGridSkeleton count={4} />
    </Container>
  )
}
