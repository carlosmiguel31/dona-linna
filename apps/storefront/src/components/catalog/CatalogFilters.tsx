import Link from 'next/link'
import type { PublicCollection } from '@dona-linna/shared'
import {
  SORT_OPTIONS,
  hasActiveFilters,
  type CatalogFilters as Filters,
} from '@/lib/catalog-params'
import { Button } from '../ui/Button'
import { Checkbox, Field, Input, Select } from '../ui/Field'

/**
 * Filtros como formulário GET: funcionam sem JavaScript e geram URLs
 * compartilháveis. No celular ficam recolhidos em <details>.
 */
export function CatalogFilters({
  filters,
  collections,
  basePath = '/bolsas',
  showCollection = true,
}: {
  filters: Filters
  collections: PublicCollection[]
  basePath?: string
  showCollection?: boolean
}) {
  const active = hasActiveFilters(filters)
  return (
    <details
      className="group rounded-card border border-line bg-white/70 lg:open:bg-transparent"
      open={active}
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-5 text-[0.8rem] font-medium uppercase tracking-[0.18em] text-cocoa [&::-webkit-details-marker]:hidden">
        Filtrar e ordenar
        <span aria-hidden="true" className="transition-transform group-open:rotate-180">
          ▾
        </span>
      </summary>
      <form
        action={basePath}
        method="get"
        className="grid gap-5 px-5 pb-5 pt-2 sm:grid-cols-2 lg:grid-cols-6 lg:items-end"
      >
        <div className="sm:col-span-2 lg:col-span-2">
          <Field id="f-q" label="Buscar">
            <Input
              id="f-q"
              name="q"
              type="search"
              defaultValue={filters.q}
              maxLength={80}
              placeholder="Nome ou material"
            />
          </Field>
        </div>
        {showCollection && (
          <Field id="f-colecao" label="Coleção">
            <Select id="f-colecao" name="colecao" defaultValue={filters.colecao ?? ''}>
              <option value="">Todas</option>
              {collections.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field id="f-min" label="Preço mín. (R$)">
          <Input
            id="f-min"
            name="min"
            inputMode="decimal"
            defaultValue={filters.min}
            placeholder="0"
          />
        </Field>
        <Field id="f-max" label="Preço máx. (R$)">
          <Input
            id="f-max"
            name="max"
            inputMode="decimal"
            defaultValue={filters.max}
            placeholder="Sem limite"
          />
        </Field>
        <Field id="f-ordem" label="Ordenar por">
          <Select id="f-ordem" name="ordem" defaultValue={filters.ordem}>
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2 lg:col-span-6">
          <Checkbox
            name="disponivel"
            value="1"
            defaultChecked={filters.disponivel}
            label="Somente disponíveis"
          />
          <div className="flex items-center gap-3">
            {active && (
              <Link
                href={basePath}
                className="text-sm text-cocoa underline-offset-4 hover:underline"
              >
                Limpar filtros
              </Link>
            )}
            <Button type="submit">Aplicar</Button>
          </div>
        </div>
      </form>
    </details>
  )
}
