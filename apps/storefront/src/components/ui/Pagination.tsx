import Link from 'next/link'

/** Páginas exibidas: primeira, última e vizinhas da atual, com reticências. */
export function pageWindow(current: number, total: number): (number | 'gap')[] {
  const pages = new Set([1, total, current - 1, current, current + 1])
  const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b)
  const out: (number | 'gap')[] = []
  for (const p of sorted) {
    const prev = out[out.length - 1]
    if (typeof prev === 'number' && p - prev > 1) out.push('gap')
    out.push(p)
  }
  return out
}

const item =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 text-sm transition-colors'

export function Pagination({
  page,
  totalPages,
  hrefFor,
}: {
  page: number
  totalPages: number
  hrefFor: (page: number) => string
}) {
  if (totalPages <= 1) return null
  return (
    <nav aria-label="Paginação" className="flex flex-wrap items-center justify-center gap-1">
      {page > 1 ? (
        <Link
          href={hrefFor(page - 1)}
          rel="prev"
          className={`${item} text-cocoa hover:bg-rose-mist`}
        >
          ‹ Anterior
        </Link>
      ) : (
        <span aria-disabled="true" className={`${item} text-muted/50`}>
          ‹ Anterior
        </span>
      )}
      {pageWindow(page, totalPages).map((p, i) =>
        p === 'gap' ? (
          <span key={`gap-${i}`} className={`${item} text-muted`} aria-hidden="true">
            …
          </span>
        ) : p === page ? (
          <span key={p} aria-current="page" className={`${item} bg-cocoa font-medium text-white`}>
            {p}
          </span>
        ) : (
          <Link key={p} href={hrefFor(p)} className={`${item} text-ink hover:bg-rose-mist`}>
            {p}
          </Link>
        ),
      )}
      {page < totalPages ? (
        <Link
          href={hrefFor(page + 1)}
          rel="next"
          className={`${item} text-cocoa hover:bg-rose-mist`}
        >
          Próxima ›
        </Link>
      ) : (
        <span aria-disabled="true" className={`${item} text-muted/50`}>
          Próxima ›
        </span>
      )}
    </nav>
  )
}
