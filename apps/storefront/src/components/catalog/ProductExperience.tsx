'use client'

import type { PublicImage, PublicProductDetail, PublicVariant } from '@dona-linna/shared'
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { AddToBag } from '../cart/AddToBag'
import { Badge } from '../ui/primitives'
import { Price } from '../ui/Price'
import { ProductImage } from './ProductImage'

export function variantLabel(v: Pick<PublicVariant, 'color' | 'model'>) {
  return v.model ? `${v.color} · ${v.model}` : v.color
}

/** Índice da primeira foto da cor (ou -1). */
export function imageIndexForVariant(images: PublicImage[], sku: string | undefined): number {
  return sku ? images.findIndex((i) => i.variantSku === sku) : -1
}

/** Preço "de" só quando maior que o preço da cor escolhida. */
export function compareAtFor(product: PublicProductDetail, variant: PublicVariant | undefined) {
  if (!variant || !product.compareAtPriceCents) return null
  return product.compareAtPriceCents > variant.priceCents ? product.compareAtPriceCents : null
}

/**
 * Galeria + escolha de cor + preço + disponibilidade.
 * Sem JavaScript: as cores são um formulário GET (?cor=SKU) e a galeria mostra a foto principal
 * e as miniaturas como âncoras. Com JavaScript, trocar a cor atualiza preço, disponibilidade e
 * foto sem recarregar, mantendo ?cor= na URL (link compartilhável; voltar/avançar preservados).
 */
export function ProductExperience({
  product,
  initialSku,
}: {
  product: PublicProductDetail
  initialSku: string | undefined
}) {
  const images = product.images
  const [sku, setSku] = useState(initialSku)
  const selected = product.variants.find((v) => v.sku === sku)
  const [index, setIndex] = useState(() => Math.max(0, imageIndexForVariant(images, initialSku)))
  const [announcement, setAnnouncement] = useState('')
  const statusId = useId()

  function choose(v: PublicVariant) {
    setSku(v.sku)
    const i = imageIndexForVariant(images, v.sku)
    if (i >= 0) setIndex(i)
    const url = new URL(window.location.href)
    url.searchParams.set('cor', v.sku)
    window.history.replaceState(window.history.state, '', url)
    setAnnouncement(`${variantLabel(v)} selecionada: ${v.available ? 'disponível' : 'esgotada'}.`)
  }

  const available = selected?.available ?? false
  const compareAt = compareAtFor(product, selected)

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-16">
      <Gallery images={images} name={product.name} index={index} onIndex={setIndex} />

      <div className="flex flex-col gap-6 lg:sticky lg:top-28 lg:self-start">
        <div className="flex flex-col gap-3">
          <h1 className="font-serif text-[2.1rem] font-medium italic leading-tight text-ink sm:text-[2.6rem]">
            {product.name}
          </h1>
          {product.shortDescription && (
            <p className="text-[0.98rem] leading-relaxed text-muted">{product.shortDescription}</p>
          )}
          {selected && <Price cents={selected.priceCents} compareAtCents={compareAt} size="lg" />}
        </div>

        {product.variants.length > 0 && (
          <form method="get" className="flex flex-col gap-3">
            <fieldset>
              <legend className="mb-3 text-[0.78rem] font-medium uppercase tracking-[0.14em] text-cocoa">
                Cor{selected ? `: ${variantLabel(selected)}` : ''}
              </legend>
              <div className="flex flex-wrap gap-2">
                {product.variants.map((v) => {
                  const checked = v.sku === sku
                  return (
                    <label
                      key={v.sku}
                      className={`relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cocoa ${
                        checked
                          ? 'border-cocoa bg-cocoa text-white'
                          : 'border-line bg-white text-ink hover:border-cocoa'
                      }`}
                    >
                      <input
                        type="radio"
                        name="cor"
                        value={v.sku}
                        checked={checked}
                        onChange={() => choose(v)}
                        className="sr-only"
                        aria-describedby={v.available ? undefined : `${statusId}-${v.sku}`}
                      />
                      <span
                        className="size-3.5 rounded-full ring-1 ring-black/10"
                        style={{ background: v.colorHex ?? 'var(--color-rose-light)' }}
                        aria-hidden="true"
                      />
                      <span className={v.available ? '' : 'line-through decoration-1'}>
                        {variantLabel(v)}
                      </span>
                      {!v.available && (
                        <span id={`${statusId}-${v.sku}`} className="text-[0.7rem] opacity-80">
                          esgotada
                        </span>
                      )}
                    </label>
                  )
                })}
              </div>
            </fieldset>
            <noscript>
              <button
                type="submit"
                className="min-h-11 self-start rounded-full border border-line bg-white px-4 text-sm text-ink"
              >
                Ver cor escolhida
              </button>
            </noscript>
          </form>
        )}

        <p className="sr-only" aria-live="polite" role="status">
          {announcement}
        </p>

        <div className="flex flex-col gap-3 rounded-card border border-line bg-white/80 p-5">
          <div>
            {available ? (
              <Badge tone="success">Disponível</Badge>
            ) : (
              <Badge tone="danger">Esgotada{selected ? ` nesta cor` : ''}</Badge>
            )}
          </div>
          {product.variants.length > 0 && (
            <AddToBag
              productSlug={product.slug}
              productName={product.name}
              variant={selected}
              variantLabel={selected ? variantLabel(selected) : null}
            />
          )}
        </div>
      </div>
    </div>
  )
}

function Gallery({
  images,
  name,
  index,
  onIndex,
}: {
  images: PublicImage[]
  name: string
  index: number
  onIndex: (i: number) => void
}) {
  const total = images.length
  const current = images[index] ?? images[0] ?? null
  const start = useRef<number | null>(null)
  const go = (delta: number) => total > 1 && onIndex((index + delta + total) % total)

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') go(1)
    else if (e.key === 'ArrowLeft') go(-1)
    else return
    e.preventDefault()
  }
  // Deslizar no celular troca a foto (gesto horizontal de pelo menos 40 px).
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') start.current = e.clientX
  }
  const onPointerUp = (e: PointerEvent) => {
    if (start.current === null) return
    const dx = e.clientX - start.current
    start.current = null
    if (Math.abs(dx) >= 40) go(dx < 0 ? 1 : -1)
  }

  return (
    <section aria-label="Fotos da bolsa" className="flex flex-col gap-3">
      <div
        className="relative touch-pan-y focus-visible:outline-offset-4"
        tabIndex={total > 1 ? 0 : undefined}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        aria-roledescription={total > 1 ? 'galeria' : undefined}
        aria-label={
          total > 1 ? `Foto ${index + 1} de ${total}. Use as setas para trocar.` : undefined
        }
      >
        <ProductImage
          key={current?.storageKey ?? 'vazio'}
          image={current}
          fallbackAlt={name}
          eager
          sizes="(min-width: 1024px) 55vw, 100vw"
        />
        {total > 1 && (
          <>
            <GalleryArrow side="left" label="Foto anterior" onClick={() => go(-1)} />
            <GalleryArrow side="right" label="Próxima foto" onClick={() => go(1)} />
            <p
              className="absolute bottom-3 right-3 rounded-full bg-white/85 px-2.5 py-1 text-[0.72rem] tabular-nums text-ink"
              aria-hidden="true"
            >
              {index + 1} / {total}
            </p>
          </>
        )}
      </div>

      {total > 1 && (
        <ul
          className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]"
          aria-label="Miniaturas"
        >
          {images.map((img, i) => (
            <li key={img.storageKey} className="w-16 shrink-0 sm:w-20">
              <button
                type="button"
                onClick={() => onIndex(i)}
                aria-label={`Ver foto ${i + 1} de ${total}: ${img.alt}`}
                aria-current={i === index ? 'true' : undefined}
                className={`block w-full overflow-hidden rounded-xl ring-offset-2 transition ${
                  i === index
                    ? 'ring-2 ring-cocoa'
                    : 'opacity-75 ring-1 ring-line hover:opacity-100'
                }`}
              >
                <ProductImage image={img} fallbackAlt={name} sizes="96px" className="!rounded-xl" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function GalleryArrow({
  side,
  label,
  onClick,
}: {
  side: 'left' | 'right'
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`absolute top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-ink shadow-soft hover:bg-white ${
        side === 'left' ? 'left-3' : 'right-3'
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        aria-hidden="true"
      >
        <path
          d={side === 'left' ? 'm15 5-7 7 7 7' : 'm9 5 7 7-7 7'}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
}
