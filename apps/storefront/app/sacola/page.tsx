import type { Metadata } from 'next'
import { CartView } from '@/components/cart/CartView'
import { Container, SectionHeading } from '@/components/ui/primitives'

/** Sacola: lida do navegador e cotada no servidor. Nunca indexada. */
export const metadata: Metadata = {
  title: 'Sacola',
  robots: { index: false, follow: false },
}

export default function CartPage() {
  return (
    <Container className="flex flex-col gap-8 py-10 sm:py-14">
      <SectionHeading as="h1" eyebrow="Sua seleção" title="Sacola" />
      <CartView />
    </Container>
  )
}
