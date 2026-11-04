import { ProductGridSkeleton } from '@/components/catalog/ProductCard'
import { Container, Skeleton } from '@/components/ui/primitives'

// Fica dentro do grupo (lista) para não envolver /colecoes/[slug]: lá o 404 precisa ser real.
export default function Loading() {
  return (
    <Container className="flex flex-col gap-10 py-12 sm:py-16">
      <span className="sr-only" role="status">
        Carregando coleções…
      </span>
      <Skeleton className="h-10 w-48 rounded-full" />
      <Skeleton className="h-12 w-full" />
      <ProductGridSkeleton count={8} />
    </Container>
  )
}
