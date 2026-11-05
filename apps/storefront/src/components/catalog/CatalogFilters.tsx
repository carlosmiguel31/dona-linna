import Link from 'next/link'
import type { PublicCatalogFacets, PublicCollection } from '@dona-linna/shared'
import { formatBRL } from '@dona-linna/shared/format'
import {
  SORT_OPTIONS,
  catalogHref,
  hasActiveFilters,
  type CatalogFilters as Filters,
} from '@/lib/catalog-params'
import { Button } from '../ui/Button'
import { Checkbox, Field, Input, Select } from '../ui/Field'
import { FilterForm } from './FilterForm'

type Props = {
  filters: Filters
  collections: PublicCollection[]
  facets: PublicCatalogFacets | null
  basePath?: string
  scope?: 'catalog' | 'collection'
}

const legend = 'mb-2 text-[0.72rem] font-medium uppercase tracking-[0.18em] text-cocoa'

/** Quantos filtros estão ativos (para o botão do celular). */
export function activeCount(f: Filters): number {
  return [f.q, f.colecao, f.cor, f.min || f.max, f.disponivel].filter(Boolean).length
}

function Fields({
  filters,
  collections,
  facets,
  scope,
  prefix,
}: Omit<Props, 'basePath'> & { prefix: string; scope: 'catalog' | 'collection' }) {
  const id = (k: string) => `${prefix}-${k}`
  const sorts = SORT_OPTIONS.filter((o) => o.value !== 'colecao' || scope === 'collection')
  const colorChecked = (name: string) =>
    filters.cor?.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR')
  return (
    <div className="flex flex-col gap-6">
      <Field id={id('q')} label="Buscar">
        <Input
          id={id('q')}
          name="q"
          type="search"
          defaultValue={filters.q}
          maxLength={80}
          placeholder="Nome, cor ou material"
        />
      </Field>

      <Field id={id('ordem')} label="Ordenar por">
        <Select id={id('ordem')} name="ordem" defaultValue={filters.ordem}>
          {sorts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </Field>

      {scope === 'catalog' && collections.length > 0 && (
        <Field id={id('colecao')} label="Coleção">
          <Select id={id('colecao')} name="colecao" defaultValue={filters.colecao ?? ''}>
            <option value="">Todas</option>
            {collections.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {facets && facets.colors.length > 0 && (
        <fieldset>
          <legend className={legend}>Cor</legend>
          <div className="flex flex-wrap gap-2">
            {[{ name: '', hex: null, count: facets.total }, ...facets.colors].map((c) => (
              <label
                key={c.name || 'todas'}
                className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-line bg-white px-3 text-[0.82rem] text-ink transition-colors has-[:checked]:border-cocoa has-[:checked]:bg-cocoa has-[:checked]:text-white has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cocoa"
              >
                <input
                  type="radio"
                  name="cor"
                  value={c.name}
                  defaultChecked={c.name ? colorChecked(c.name) : !filters.cor}
                  className="sr-only"
                />
                {c.name ? (
                  <span
                    className="size-3.5 rounded-full ring-1 ring-black/10"
                    style={{ background: c.hex ?? 'var(--color-rose-light)' }}
                    aria-hidden="true"
                  />
                ) : null}
                {c.name || 'Todas'}
                {c.name && <span className="opacity-70">{` (${c.count})`}</span>}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset>
        <legend className={legend}>Preço (R$)</legend>
        <div className="grid grid-cols-2 gap-3">
          <Field id={id('min')} label="Mínimo">
            <Input
              id={id('min')}
              name="min"
              inputMode="decimal"
              defaultValue={filters.min}
              placeholder={
                facets?.price ? formatBRL(facets.price.minCents).replace('R$', '').trim() : '0'
              }
            />
          </Field>
          <Field id={id('max')} label="Máximo">
            <Input
              id={id('max')}
              name="max"
              inputMode="decimal"
              defaultValue={filters.max}
              placeholder={
                facets?.price
                  ? formatBRL(facets.price.maxCents).replace('R$', '').trim()
                  : 'Sem limite'
              }
            />
          </Field>
        </div>
      </fieldset>

      <Checkbox
        name="disponivel"
        value="1"
        defaultChecked={filters.disponivel}
        label="Somente disponíveis"
      />
    </div>
  )
}

/**
 * Filtros: barra lateral no computador (cores, ordem e disponibilidade aplicam na hora) e
 * painel recolhível no celular (aplica ao tocar em "Ver resultados"). Funcionam sem JavaScript.
 */
export function CatalogFilters({
  filters,
  collections,
  facets,
  basePath = '/bolsas',
  scope = 'catalog',
}: Props) {
  const active = hasActiveFilters(filters)
  const count = activeCount(filters)
  const actions = (submitLabel: string) => (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit">{submitLabel}</Button>
      {active && (
        <Link
          href={basePath}
          className="inline-flex min-h-11 items-center text-sm text-cocoa underline-offset-4 hover:underline"
        >
          Limpar filtros
        </Link>
      )}
    </div>
  )

  return (
    <>
      <aside aria-label="Filtros" className="hidden lg:block">
        <FilterForm
          basePath={basePath}
          scope={scope}
          autoSubmit
          className="sticky top-28 flex flex-col gap-6"
        >
          <h2 className="text-[0.8rem] font-medium uppercase tracking-[0.2em] text-ink">
            Filtrar e ordenar
          </h2>
          <Fields
            filters={filters}
            collections={collections}
            facets={facets}
            scope={scope}
            prefix="fd"
          />
          {actions('Aplicar')}
        </FilterForm>
      </aside>

      {/* key: fecha o painel depois de aplicar (nova URL = novo elemento) */}
      <details
        key={catalogHref(basePath, filters, { pagina: filters.pagina }, scope)}
        className="group rounded-card border border-line bg-white/80 lg:hidden"
      >
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-5 text-[0.8rem] font-medium uppercase tracking-[0.18em] text-cocoa [&::-webkit-details-marker]:hidden">
          <span>
            Filtrar e ordenar
            {count > 0 && (
              <span className="ml-2 inline-flex size-6 items-center justify-center rounded-full bg-cocoa text-[0.7rem] tracking-normal text-white">
                {count}
                <span className="sr-only"> filtro(s) ativo(s)</span>
              </span>
            )}
          </span>
          <span aria-hidden="true" className="transition-transform group-open:rotate-180">
            ▾
          </span>
        </summary>
        <FilterForm
          basePath={basePath}
          scope={scope}
          className="flex flex-col gap-6 px-5 pb-5 pt-2"
        >
          <Fields
            filters={filters}
            collections={collections}
            facets={facets}
            scope={scope}
            prefix="fm"
          />
          {actions('Ver resultados')}
        </FilterForm>
      </details>
    </>
  )
}
