import Link from 'next/link'
import type { PublicCollection } from '@dona-linna/shared'
import { Ornament } from '../ui/primitives'

export function CollectionCard({ collection }: { collection: PublicCollection }) {
  return (
    <Link
      href={`/colecoes/${collection.slug}`}
      className="group flex min-h-48 flex-col justify-between gap-6 rounded-card bg-[radial-gradient(130%_90%_at_0%_0%,var(--color-rose-light),var(--color-rose-mist)_60%,white)] p-6 shadow-soft ring-1 ring-line transition-shadow hover:shadow-lift"
    >
      <Ornament />
      <div className="flex flex-col gap-2">
        <h3 className="font-serif text-[1.8rem] font-medium italic leading-tight text-ink">
          {collection.name}
        </h3>
        {collection.description && (
          <p className="line-clamp-2 text-sm text-muted">{collection.description}</p>
        )}
        <p className="text-[0.75rem] uppercase tracking-[0.2em] text-cocoa">
          {collection.productCount === 1 ? '1 bolsa' : `${collection.productCount} bolsas`}
          <span
            aria-hidden="true"
            className="ml-2 inline-block transition-transform group-hover:translate-x-1"
          >
            →
          </span>
        </p>
      </div>
    </Link>
  )
}
