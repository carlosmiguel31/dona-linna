'use client'

import { getImageProps } from 'next/image'
import { useState } from 'react'
import type { PublicBanner } from '@dona-linna/shared'
import { isOptimizable } from '@/lib/image-config'
import { SmartLink } from './SmartLink'

const PREFIXES = (process.env.NEXT_PUBLIC_IMAGE_PREFIXES ?? '').split(',').filter(Boolean)

/** <picture> com imagem própria para celular (até 640 px de largura de tela). */
export function BannerPicture({
  banner,
  eager,
  className = '',
}: {
  banner: PublicBanner
  eager: boolean
  className?: string
}) {
  const desktop = banner.desktopImage?.url
  if (!desktop) return null
  const mobile = banner.mobileImage?.url ?? null
  const common = {
    alt: banner.imageAlt,
    fill: true,
    preload: eager,
    loading: eager ? ('eager' as const) : ('lazy' as const),
  }
  const optimized = isOptimizable(desktop, PREFIXES) && (!mobile || isOptimizable(mobile, PREFIXES))
  if (optimized) {
    const {
      props: { srcSet: desktopSet, ...rest },
    } = getImageProps({ ...common, src: desktop, sizes: '100vw' })
    const mobileSet = mobile
      ? getImageProps({ ...common, src: mobile, sizes: '100vw' }).props.srcSet
      : undefined
    return (
      <picture>
        {mobileSet && <source media="(max-width: 640px)" srcSet={mobileSet} />}
        <source media="(min-width: 641px)" srcSet={desktopSet} />
        {/* alt vem de getImageProps (rest) */}
        {}
        <img {...rest} className={`absolute inset-0 h-full w-full object-cover ${className}`} />
      </picture>
    )
  }
  return (
    <picture>
      {mobile && <source media="(max-width: 640px)" srcSet={mobile} />}
      {}
      <img
        src={desktop}
        alt={banner.imageAlt}
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : 'auto'}
        decoding="async"
        className={`absolute inset-0 h-full w-full object-cover ${className}`}
      />
    </picture>
  )
}

function Slide({
  banner,
  eager,
  headingLevel,
}: {
  banner: PublicBanner
  eager: boolean
  headingLevel: 'h1' | 'h2'
}) {
  const Heading = headingLevel
  const hasText = Boolean(banner.title || banner.subtitle || banner.ctaLabel)
  return (
    <div className="relative overflow-hidden rounded-card bg-rose-mist">
      <div className="relative aspect-[4/5] sm:aspect-[21/9]">
        <BannerPicture banner={banner} eager={eager} />
      </div>
      {hasText && (
        // Texto sobre painel sólido: contraste garantido com qualquer imagem.
        <div className="relative flex flex-col items-start gap-3 bg-cream/95 p-5 sm:absolute sm:bottom-6 sm:left-6 sm:max-w-md sm:rounded-card sm:p-7 sm:shadow-lift">
          {banner.title && (
            <Heading className="font-serif text-[1.9rem] font-medium italic leading-tight text-ink sm:text-[2.4rem]">
              {banner.title}
            </Heading>
          )}
          {banner.subtitle && (
            <p className="text-[0.98rem] leading-relaxed text-muted">{banner.subtitle}</p>
          )}
          {banner.ctaLabel && banner.ctaHref && (
            <SmartLink
              href={banner.ctaHref}
              className="mt-1 inline-flex min-h-11 items-center justify-center rounded-full bg-cocoa px-6 text-sm font-medium text-white transition-colors hover:bg-ink"
            >
              {banner.ctaLabel}
            </SmartLink>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Destaque da home com banners do painel. SEM rotação automática: a pessoa troca pelos
 * botões (acessíveis por teclado e leitores de tela). Um banner: sem controles.
 */
export function BannerHero({
  banners,
  headingLevel = 'h2',
}: {
  banners: PublicBanner[]
  headingLevel?: 'h1' | 'h2'
}) {
  const [selected, setIndex] = useState(0)
  const total = banners.length
  if (total === 0) return null
  const index = Math.min(selected, total - 1)
  if (total === 1) return <Slide banner={banners[0]!} eager headingLevel={headingLevel} />
  const go = (i: number) => setIndex((i + total) % total)
  return (
    <section
      aria-roledescription="carrossel"
      aria-label="Destaques da loja"
      className="flex flex-col gap-3"
    >
      {banners.map((b, i) => (
        <div
          key={b.id}
          role="group"
          aria-roledescription="destaque"
          aria-label={`${i + 1} de ${total}`}
          hidden={i !== index}
        >
          <Slide banner={b} eager={i === 0} headingLevel={headingLevel} />
        </div>
      ))}
      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => go(index - 1)}
          aria-label="Destaque anterior"
          className="inline-flex size-11 items-center justify-center rounded-full border border-line bg-white text-ink hover:border-cocoa"
        >
          <span aria-hidden="true">‹</span>
        </button>
        <ul className="flex items-center gap-1">
          {banners.map((b, i) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => go(i)}
                aria-label={`Ver destaque ${i + 1} de ${total}`}
                aria-current={i === index ? 'true' : undefined}
                className="inline-flex size-8 items-center justify-center"
              >
                <span
                  className={`block size-2.5 rounded-full ${i === index ? 'bg-cocoa' : 'bg-line'}`}
                  aria-hidden="true"
                />
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => go(index + 1)}
          aria-label="Próximo destaque"
          className="inline-flex size-11 items-center justify-center rounded-full border border-line bg-white text-ink hover:border-cocoa"
        >
          <span aria-hidden="true">›</span>
        </button>
      </div>
      <p className="sr-only" aria-live="polite">
        Destaque {index + 1} de {total}
        {banners[index]?.title ? `: ${banners[index]!.title}` : ''}
      </p>
    </section>
  )
}
