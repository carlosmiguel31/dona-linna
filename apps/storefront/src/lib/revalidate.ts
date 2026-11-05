import { timingSafeEqual } from 'node:crypto'
import { CATALOG_CACHE_TAG } from './api'

/** Tags que a API pode invalidar (lista fechada). */
export const REVALIDATABLE_TAGS = [CATALOG_CACHE_TAG] as const

export type RevalidateResult = { status: number; body: Record<string, unknown> }

function sameSecret(given: string | null, expected: string): boolean {
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Lógica do POST /api/revalidate, separada para teste. Chamado SOMENTE pela API
 * (servidor→servidor) com o segredo compartilhado REVALIDATE_SECRET.
 */
export async function handleRevalidate(
  request: Request,
  secret: string | undefined,
  revalidate: (tag: string) => void,
): Promise<RevalidateResult> {
  if (!secret || secret.length < 32) {
    return { status: 404, body: { error: 'not_found' } } // recurso desligado
  }
  if (!sameSecret(request.headers.get('x-revalidate-secret'), secret)) {
    return { status: 401, body: { error: 'unauthorized' } }
  }
  let tags: unknown
  try {
    tags = ((await request.json()) as { tags?: unknown }).tags
  } catch {
    return { status: 400, body: { error: 'invalid_body' } }
  }
  if (
    !Array.isArray(tags) ||
    tags.length === 0 ||
    tags.length > REVALIDATABLE_TAGS.length ||
    !tags.every((t) => (REVALIDATABLE_TAGS as readonly unknown[]).includes(t))
  ) {
    return { status: 400, body: { error: 'invalid_tags' } }
  }
  for (const tag of new Set(tags as string[])) revalidate(tag)
  return { status: 200, body: { revalidated: tags } }
}
