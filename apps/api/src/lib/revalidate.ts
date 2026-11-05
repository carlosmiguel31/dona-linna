import type { FastifyBaseLogger } from 'fastify'

export type StorefrontNotifier = (reason: string) => void

/**
 * Avisa o storefront para revalidar o cache do catálogo (tag "catalog").
 * Não bloqueia nem derruba a operação administrativa: falha vira aviso no log,
 * e o cache do storefront expira sozinho em até 60 s.
 */
export function createStorefrontNotifier(
  url: string | undefined,
  secret: string | undefined,
  log: FastifyBaseLogger,
  fetchImpl: typeof fetch = fetch,
): StorefrontNotifier {
  if (!url || !secret) return () => {}
  return (reason) => {
    fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-revalidate-secret': secret },
      body: JSON.stringify({ tags: ['catalog'] }),
      signal: AbortSignal.timeout(3_000),
    })
      .then((res) => {
        if (!res.ok) log.warn({ status: res.status, reason }, 'revalidação do storefront recusada')
      })
      .catch((err: unknown) =>
        log.warn(
          { err: (err as Error).message, reason },
          'storefront indisponível para revalidação',
        ),
      )
  }
}
