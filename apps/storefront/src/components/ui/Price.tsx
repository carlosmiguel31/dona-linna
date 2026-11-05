import { formatBRL } from '@dona-linna/shared/format'

/** Exibe preço vindo da API (centavos). Nunca calcula preço no frontend. */
export function Price({
  cents,
  compareAtCents,
  from = false,
  size = 'md',
}: {
  cents: number
  compareAtCents?: number | null
  from?: boolean
  size?: 'md' | 'lg'
}) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2">
      {from && <span className="text-[0.75rem] text-muted">a partir de</span>}
      <span
        className={`font-medium text-rose-deep ${size === 'lg' ? 'text-2xl' : 'text-[0.95rem]'}`}
      >
        {formatBRL(cents)}
      </span>
      {compareAtCents ? (
        <s className="text-[0.8rem] text-muted">
          <span className="sr-only">Preço anterior: </span>
          {formatBRL(compareAtCents)}
        </s>
      ) : null}
    </p>
  )
}
