import Link from 'next/link'
import type { PublicCollection } from '@dona-linna/shared'
import { Ornament } from '../ui/primitives'

export function CollectionCard({ collection }: { collection: PublicCollection }) {
  return (
    <Link
      href={`/colecoes/${collection.slug}`}
      className="group flex min-h-48 flex-col justify-between gap-6 overflow-hidden rounded-card bg-[radial-gradient(130%_90%_at_0%_0%,var(--color-rose-light),var(--color-rose-mist)_60%,white)] p-6 shadow-soft ring-1 ring-line transition-shadow hover:shadow-lift"
    >
      {collection.cover?.url ? (
        <div className="-mx-6 -mt-6 aspect-[16/9] overflow-hidden bg-rose-mist">
          {/* Imagem já otimizada (WebP ≤ 1600 px) no upload pelo painel. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={collection.cover.url}
            alt={collection.cover.alt}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-[1.2s] ease-brand group-hover:scale-[1.035]"
          />
        </div>
      ) : (
        <Ornament />
      )}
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
