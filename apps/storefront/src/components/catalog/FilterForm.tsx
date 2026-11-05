'use client'

import { useRouter } from 'next/navigation'
import type { FormEvent, ReactNode } from 'react'
import { catalogHref, parseCatalogParams, type CatalogFilters } from '@/lib/catalog-params'

/**
 * Formulário GET dos filtros. Sem JavaScript, o navegador envia a URL normalmente.
 * Com JavaScript: monta uma URL limpa (sem campos vazios), navega sem recarregar e mantém
 * voltar/avançar do navegador. `autoSubmit` aplica cores, ordem e disponibilidade na hora.
 */
export function FilterForm({
  basePath,
  scope,
  fixed,
  autoSubmit = false,
  className,
  children,
}: {
  basePath: string
  scope: 'catalog' | 'collection'
  /** Filtros que o formulário não controla (ex.: busca vinda do cabeçalho). */
  fixed?: Partial<CatalogFilters>
  autoSubmit?: boolean
  className?: string
  children: ReactNode
}) {
  const router = useRouter()

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const raw: Record<string, string> = {}
    for (const [k, v] of new FormData(e.currentTarget)) if (typeof v === 'string') raw[k] = v
    const filters = { ...parseCatalogParams(raw, scope), ...fixed, pagina: 1 }
    router.push(catalogHref(basePath, filters, {}, scope), { scroll: false })
  }

  return (
    <form
      action={basePath}
      method="get"
      onSubmit={onSubmit}
      onChange={(e) => {
        const t = e.target as unknown as HTMLInputElement
        if (autoSubmit && (t.type === 'radio' || t.type === 'checkbox' || t.tagName === 'SELECT'))
          e.currentTarget.requestSubmit()
      }}
      className={className}
    >
      {children}
    </form>
  )
}
