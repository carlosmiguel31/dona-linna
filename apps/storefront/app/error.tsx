'use client'

import { useEffect } from 'react'
import { Container } from '@/components/ui/primitives'
import { ErrorState } from '@/components/ui/states'

/** Erro inesperado de renderização: mensagem amigável, sem detalhes técnicos. */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])
  return (
    <Container className="py-20">
      <ErrorState
        title="Algo não saiu como esperado"
        description="Tente novamente. Se o problema continuar, volte em alguns minutos."
        action={
          <button
            type="button"
            onClick={reset}
            className="inline-flex min-h-12 items-center rounded-full border border-cocoa/40 bg-white px-6 text-sm font-medium text-cocoa hover:border-cocoa"
          >
            Tentar novamente
          </button>
        }
      />
    </Container>
  )
}
