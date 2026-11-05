import Link from 'next/link'
import type { ReactNode } from 'react'
import { isExternalHref, isSafeHref } from '@dona-linna/shared/links'

/**
 * Link de conteúdo comercial. Revalida o destino (defesa em profundidade: a API e o banco
 * já recusam esquemas perigosos). Destino inválido → não vira link.
 */
export function SmartLink({
  href,
  className,
  children,
}: {
  href: string
  className?: string
  children: ReactNode
}) {
  if (!isSafeHref(href)) return null
  if (isExternalHref(href))
    return (
      <a href={href} className={className} rel="noopener noreferrer">
        {children}
      </a>
    )
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  )
}
