import type { PublicImage } from '@dona-linna/shared'

/** Proporção das fotos da loja (900 × 1600) — mostra a bolsa inteira, com alças. */
export const PHOTO_ASPECT = '9 / 16'

/**
 * Foto do produto. Sem URL pública (bucket ainda não configurado) ou sem foto,
 * mostra um espaço reservado explícito — nunca uma foto de banco de imagens.
 */
export function ProductImage({
  image,
  fallbackAlt,
  eager = false,
  sizes = '(min-width: 1024px) 25vw, 50vw',
  className = '',
}: {
  image: PublicImage | null
  fallbackAlt: string
  eager?: boolean
  sizes?: string
  className?: string
}) {
  return (
    <div
      className={`relative overflow-hidden rounded-card bg-rose-mist ${className}`}
      style={{ aspectRatio: PHOTO_ASPECT }}
    >
      {image?.url ? (
        // Imagens já são otimizadas no upload (R2). next/image será avaliado
        // quando o domínio definitivo das imagens existir (remotePatterns).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image.url}
          alt={image.alt}
          width={image.width ?? 900}
          height={image.height ?? 1600}
          sizes={sizes}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          className="h-full w-full object-cover transition-transform duration-[1.2s] ease-brand group-hover:scale-[1.035]"
        />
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
