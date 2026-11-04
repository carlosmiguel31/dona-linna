import Link from 'next/link'
import { BRAND } from '@dona-linna/shared'

/**
 * PROVISÓRIO: nome da marca em texto, no mesmo estilo do Linktree (caixa alta
 * espaçada). Será substituído pelo logotipo oficial quando o arquivo for
 * fornecido/autorizado — ver docs/DESIGN_DIRECTION.md §Recursos pendentes.
 * Não é um logotipo novo.
 */
export function Wordmark() {
  return (
    <Link
      href="/"
      className="group inline-flex flex-col leading-none"
      aria-label={`${BRAND.name} — página inicial`}
    >
      <span className="font-sans text-[0.95rem] font-medium uppercase tracking-[0.38em] text-cocoa group-hover:text-ink">
        {BRAND.name}
      </span>
    </Link>
  )
}
