import Link from 'next/link'
import type { PublicCollection } from '@dona-linna/shared'
import { Ornament } from '../ui/primitives'
import { ProductImage } from './ProductImage'

export function CollectionCard({
  collection,
  eager = false,
}: {
  collection: PublicCollection
  eager?: boolean
}) {
  const count = collection.productCount === 1 ? '1 bolsa' : `${collection.productCount} bolsas`
  return (
    <Link
      href={`/colecoes/${collection.slug}`}
      className="group flex h-full flex-col overflow-hidden rounded-card bg-white shadow-soft ring-1 ring-line transition-shadow hover:shadow-lift focus-visible:outline-offset-4"
    >
      {collection.cover?.url ? (
        <ProductImage
          image={collection.cover}
          fallbackAlt={collection.name}
          aspect="4 / 3"
          eager={eager}
          sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
          className="!rounded-none"
        />
      ) : (
        <div className="flex aspect-[4/3] items-center justify-center bg-[radial-gradient(130%_90%_at_0%_0%,var(--color-rose-light),var(--color-rose-mist)_60%,white)]">
          <Ornament />
        </div>
      )}
      <div className="flex flex-1 flex-col gap-2 p-5">
        <h3 className="font-serif text-[1.6rem] font-medium italic leading-tight text-ink group-hover:text-cocoa">
          {collection.name}
        </h3>
        {collection.description && (
          <p className="line-clamp-2 text-sm text-muted">{collection.description}</p>
        )}
        <p className="mt-auto pt-2 text-[0.75rem] uppercase tracking-[0.2em] text-cocoa">
          {count}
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
