import type { Metadata } from 'next'
import { CheckoutFlow } from '@/components/cart/CheckoutFlow'
import { Container, SectionHeading } from '@/components/ui/primitives'

/**
 * Checkout em etapas (identificação, entrega, revisão). Nesta fase não finaliza compra:
 * frete e pagamento serão integrados nas próximas rodadas. Nunca indexado.
 */
export const metadata: Metadata = {
  title: 'Checkout',
  robots: { index: false, follow: false },
}

export default function CheckoutPage() {
  return (
    <Container className="flex flex-col gap-8 py-10 sm:py-14">
      <SectionHeading as="h1" eyebrow="Compra" title="Checkout" />
      <CheckoutFlow />
    </Container>
  )
}
