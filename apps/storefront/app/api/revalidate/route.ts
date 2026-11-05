import { revalidateTag } from 'next/cache'
import { handleRevalidate } from '@/lib/revalidate'

export const dynamic = 'force-dynamic'

/**
 * Aviso da API após alterações no painel: invalida o cache do catálogo para que
 * a loja mostre a mudança na próxima visita (sem esperar os 60 s).
 */
export async function POST(request: Request) {
  const result = await handleRevalidate(request, process.env.REVALIDATE_SECRET, (tag) =>
    revalidateTag(tag, { expire: 0 }),
  )
  return Response.json(result.body, {
    status: result.status,
    headers: { 'cache-control': 'no-store' },
  })
}
