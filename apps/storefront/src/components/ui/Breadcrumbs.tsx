import Link from 'next/link'
import { breadcrumbJsonLd, serializeJsonLd } from '@/lib/structured-data'

export type Crumb = { href: string; label: string }

/** Trilha de navegação + BreadcrumbList (JSON-LD só com URL definitiva do site). */
export function Breadcrumbs({ items, siteUrl }: { items: Crumb[]; siteUrl: string | null }) {
  const jsonLd = breadcrumbJsonLd(items, siteUrl)
  return (
    <>
      <nav aria-label="Trilha de navegação" className="text-[0.78rem] text-muted">
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {items.map((c, i) => {
            const last = i === items.length - 1
            return (
              <li key={c.href} className="flex items-center gap-2">
                {last ? (
                  <span aria-current="page" className="text-ink">
                    {c.label}
                  </span>
                ) : (
                  <>
                    <Link
                      href={c.href}
                      className="inline-flex min-h-8 items-center hover:text-cocoa"
                    >
                      {c.label}
                    </Link>
                    <span aria-hidden="true">/</span>
                  </>
                )}
              </li>
            )
          })}
        </ol>
      </nav>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
        />
      )}
    </>
  )
}
