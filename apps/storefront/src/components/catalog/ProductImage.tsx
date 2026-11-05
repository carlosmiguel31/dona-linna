import Image from 'next/image'
import type { PublicImage } from '@dona-linna/shared'
import { isOptimizable } from '@/lib/image-config'

/** Proporção das fotos da loja (900 × 1600) — mostra a bolsa inteira, com alças. */
export const PHOTO_ASPECT = '9 / 16'

const PREFIXES = (process.env.NEXT_PUBLIC_IMAGE_PREFIXES ?? '').split(',').filter(Boolean)

/**
 * Foto do produto. Origem configurada → next/image (tamanho certo para cada tela, AVIF/WebP);
 * outra origem → <img> simples. Sem foto: espaço reservado explícito, nunca foto de banco de imagens.
 */
export function ProductImage({
  image,
  fallbackAlt,
  eager = false,
  sizes = '(min-width: 1024px) 25vw, 50vw',
  className = '',
  aspect = PHOTO_ASPECT,
}: {
  image: PublicImage | null
  fallbackAlt: string
  eager?: boolean
  sizes?: string
  className?: string
  aspect?: string
}) {
  const imgClass =
    'h-full w-full object-cover transition-transform duration-[1.2s] ease-brand group-hover:scale-[1.035]'
  return (
    <div
      className={`relative overflow-hidden rounded-card bg-rose-mist ${className}`}
      style={{ aspectRatio: aspect }}
    >
      {image?.url ? (
        isOptimizable(image.url, PREFIXES) ? (
          <Image
            src={image.url}
            alt={image.alt}
            fill
            sizes={sizes}
            preload={eager}
            loading={eager ? 'eager' : 'lazy'}
            className={imgClass}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image.url}
            alt={image.alt}
            width={image.width ?? 900}
            height={image.height ?? 1600}
            sizes={sizes}
            loading={eager ? 'eager' : 'lazy'}
            fetchPriority={eager ? 'high' : 'auto'}
            decoding="async"
            className={imgClass}
          />
        )
      ) : (
        <div
          role="img"
          aria-label={image ? image.alt : `${fallbackAlt} — foto ainda não disponível`}
          data-placeholder="image"
          className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[radial-gradient(120%_70%_at_50%_0%,var(--color-rose-light),transparent_70%)] p-4 text-center"
        >
          <svg
            viewBox="0 0 48 48"
            className="size-10 text-rose-burnt"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            aria-hidden="true"
          >
            <path d="M14 18c0-5.5 4.5-10 10-10s10 4.5 10 10" strokeLinecap="round" />
            <rect x="8" y="18" width="32" height="22" rx="5" />
          </svg>
          <span className="text-[0.65rem] uppercase tracking-[0.2em] text-muted">
            Foto em breve
          </span>
        </div>
      )}
    </div>
  )
}
