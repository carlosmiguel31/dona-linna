import Link from 'next/link'
import type { PublicProductDetail, PublicVariant } from '@dona-linna/shared'
import { Badge, Eyebrow, Ornament } from '../ui/primitives'
import { Price } from '../ui/Price'
import { ProductImage } from './ProductImage'

/** Variação escolhida pela URL (?cor=SKU); padrão: primeira disponível, senão a primeira. */
export function selectVariant(
  product: PublicProductDetail,
  sku: string | undefined,
): PublicVariant | undefined {
  return (
    product.variants.find((v) => v.sku === sku) ??
    product.variants.find((v) => v.available) ??
    product.variants[0]
  )
}

function variantLabel(v: PublicVariant) {
  return v.model ? `${v.color} · ${v.model}` : v.color
}

export function ProductGallery({ product }: { product: PublicProductDetail }) {
  const images = product.images.length > 0 ? product.images : [null]
  return (
    <div className="flex flex-col gap-3">
      <ul
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 [scrollbar-width:thin] lg:flex-col lg:overflow-visible lg:pb-0"
        aria-label="Fotos da bolsa"
      >
        {images.map((img, i) => (
          <li
            key={img?.storageKey ?? 'placeholder'}
            id={`foto-${i + 1}`}
            className="w-[82%] shrink-0 snap-center sm:w-[60%] lg:w-full"
          >
            <ProductImage
              image={img}
              fallbackAlt={product.name}
              eager={i === 0}
              sizes="(min-width: 1024px) 50vw, 85vw"
            />
          </li>
        ))}
      </ul>
      {images.length > 1 && (
        <p className="text-center text-[0.75rem] text-muted lg:hidden">
          Deslize para ver {images.length} fotos
        </p>
      )}
    </div>
  )
}

export function ProductDetailView({
  product,
  selected,
}: {
  product: PublicProductDetail
  selected: PublicVariant | undefined
}) {
  const available = selected?.available ?? false
  return (
    <div className="grid gap-10 lg:grid-cols-2 lg:gap-16">
      <ProductGallery product={product} />

      <div className="flex flex-col gap-6 lg:sticky lg:top-28 lg:self-start">
        <div className="flex flex-col gap-3">
          {product.collections[0] && (
            <Link href={`/colecoes/${product.collections[0].slug}`} className="self-start">
              <Eyebrow>{product.collections[0].name}</Eyebrow>
            </Link>
          )}
          <h1 className="font-serif text-[2.4rem] font-medium italic leading-tight text-ink">
            {product.name}
          </h1>
          <Ornament />
          {selected && (
            <Price
              cents={selected.priceCents}
              compareAtCents={
                product.compareAtPriceCents && product.compareAtPriceCents > selected.priceCents
                  ? product.compareAtPriceCents
                  : null
              }
              size="lg"
            />
          )}
        </div>

        {product.variants.length > 0 && (
          <div className="flex flex-col gap-3">
            <p
              id="cores"
              className="text-[0.78rem] font-medium uppercase tracking-[0.14em] text-cocoa"
            >
              Cor{selected ? `: ${variantLabel(selected)}` : ''}
            </p>
            <ul className="flex flex-wrap gap-2" aria-labelledby="cores">
              {product.variants.map((v) => {
                const isSelected = v.sku === selected?.sku
                return (
                  <li key={v.sku}>
                    <Link
                      href={`/bolsas/${product.slug}?cor=${encodeURIComponent(v.sku)}`}
                      scroll={false}
                      replace
                      aria-current={isSelected ? 'true' : undefined}
                      className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm transition-colors ${
                        isSelected
                          ? 'border-cocoa bg-cocoa text-white'
                          : 'border-line bg-white text-ink hover:border-cocoa'
                      } ${v.available ? '' : 'opacity-60'}`}
                    >
                      <span
                        className="size-3.5 rounded-full ring-1 ring-black/10"
                        style={{ background: v.colorHex ?? 'var(--color-rose-light)' }}
                        aria-hidden="true"
                      />
                      {variantLabel(v)}
                      {!v.available && <span className="sr-only">(esgotada)</span>}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        <div className="flex flex-col gap-3 rounded-card border border-line bg-white/80 p-5">
          <div className="flex items-center gap-2">
            {available ? (
              <Badge tone="success">Disponível</Badge>
            ) : (
              <Badge tone="danger">Esgotada</Badge>
            )}
          </div>
          <p className="text-sm leading-relaxed text-muted">
            A compra pelo site será liberada em breve. Nenhum pedido é feito nesta página.
          </p>
        </div>

        <section aria-labelledby="descricao" className="flex flex-col gap-3">
          <h2
            id="descricao"
            className="text-[0.78rem] font-medium uppercase tracking-[0.14em] text-cocoa"
          >
            Descrição
          </h2>
          <div className="whitespace-pre-line text-[0.95rem] leading-relaxed text-ink">
            {product.description}
          </div>
        </section>

        {(product.material || product.referenceCode) && (
          <section aria-labelledby="info" className="flex flex-col gap-3">
            <h2
              id="info"
              className="text-[0.78rem] font-medium uppercase tracking-[0.14em] text-cocoa"
            >
              Informações adicionais
            </h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              {product.material && (
                <>
                  <dt className="text-muted">Material</dt>
                  <dd className="text-ink">{product.material}</dd>
                </>
              )}
              {product.referenceCode && (
                <>
                  <dt className="text-muted">Referência</dt>
                  <dd className="text-ink">{product.referenceCode}</dd>
                </>
              )}
            </dl>
          </section>
        )}
      </div>
    </div>
  )
}
