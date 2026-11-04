import Link from 'next/link'
import type { PublicProductSummary } from '@dona-linna/shared'
import { Badge, Skeleton } from '../ui/primitives'
import { Price } from '../ui/Price'
import { ProductImage } from './ProductImage'

export function productHref(slug: string) {
  return `/bolsas/${slug}`
}

export function ProductCard({
  product,
  eager = false,
}: {
  product: PublicProductSummary
  eager?: boolean
}) {
  return (
    <article className="group">
      <Link
        href={productHref(product.slug)}
        className="block rounded-card focus-visible:outline-offset-4"
      >
        <div className="relative">
          <ProductImage image={product.primaryImage} fallbackAlt={product.name} eager={eager} />
          <div className="absolute left-3 top-3 flex flex-col items-start gap-1.5">
            {!product.available && <Badge>Esgotada</Badge>}
            {product.compareAtPriceCents && product.available && <Badge tone="brand">Oferta</Badge>}
          </div>
        </div>
        <div className="mt-3 flex flex-col gap-1 px-0.5">
          <h3 className="font-serif text-[1.2rem] font-medium italic leading-snug text-ink group-hover:text-cocoa">
            {product.name}
          </h3>
          <Price
            cents={product.priceCents}
            compareAtCents={product.compareAtPriceCents}
            from={product.priceVaries}
          />
          {product.colors.length > 0 && (
            <ul
              className="mt-1 flex items-center gap-1.5"
              aria-label={`Cores: ${product.colors.map((c) => c.name).join(', ')}`}
            >
              {product.colors.slice(0, 5).map((c) => (
                <li
                  key={c.name}
                  title={c.name}
                  className="size-3.5 rounded-full ring-1 ring-line"
                  style={{ background: c.hex ?? 'var(--color-rose-light)' }}
                />
              ))}
              {product.colors.length > 5 && (
                <li className="text-[0.7rem] text-muted">+{product.colors.length - 5}</li>
              )}
            </ul>
          )}
        </div>
      </Link>
    </article>
  )
}

export function ProductGrid({
  products,
  eagerCount = 2,
}: {
  products: PublicProductSummary[]
  eagerCount?: number
}) {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
      {products.map((p, i) => (
        <li key={p.slug}>
          <ProductCard product={p} eager={i < eagerCount} />
        </li>
      ))}
    </ul>
  )
}

export function ProductGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <ul
      className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4"
      aria-label="Carregando bolsas"
      aria-busy="true"
    >
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex flex-col gap-3">
          <Skeleton className="aspect-[9/16] w-full" />
          <Skeleton className="h-5 w-3/4 rounded-full" />
          <Skeleton className="h-4 w-1/3 rounded-full" />
        </li>
      ))}
    </ul>
  )
}
