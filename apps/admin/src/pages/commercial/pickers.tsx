import type { AdminCollection, AdminProductListItem } from '@dona-linna/shared'
import { useId, useState } from 'react'
import { Badge, Button, Checkbox, Input, Spinner } from '../../components/ui'
import { PRODUCT_STATUS, COLLECTION_STATUS } from '../../lib/format'
import { useLoad } from '../../lib/useLoad'

type Item = { id: string; name: string; status: string }

/**
 * Seleção de bolsas ou coleções (busca local). Mostra o status real de cada item: um item
 * não publicado continua associado, mas não aparece na loja.
 */
function Picker({
  label,
  items,
  loading,
  selected,
  onChange,
  disabled,
  statusLabel,
}: {
  label: string
  items: Item[]
  loading: boolean
  selected: Item[]
  onChange: (ids: string[]) => void
  disabled: boolean
  statusLabel: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' }>
}) {
  const [q, setQ] = useState('')
  const searchId = useId()
  const ids = selected.map((s) => s.id)
  const term = q.trim().toLowerCase()
  const available = items.filter(
    (i) => !ids.includes(i.id) && (!term || i.name.toLowerCase().includes(term)),
  )
  const badge = (status: string) => {
    const s = statusLabel[status]
    return s ? <Badge tone={s.tone}>{s.label}</Badge> : null
  }
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-xs font-medium text-ink">
        {label} ({selected.length})
      </legend>
      {selected.length === 0 ? (
        <p className="text-sm text-muted">Nenhum item selecionado.</p>
      ) : (
        <ul className="divide-y divide-line rounded-card border border-line">
          {selected.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
            >
              <span className="flex items-center gap-2">
                {s.name} {badge(s.status)}
              </span>
              {!disabled && (
                <Button
                  variant="ghost"
                  aria-label={`Tirar ${s.name}`}
                  onClick={() => onChange(ids.filter((x) => x !== s.id))}
                >
                  Tirar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled && (
        <details>
          <summary className="cursor-pointer text-sm text-cocoa">Adicionar</summary>
          <div className="mt-2 flex flex-col gap-2">
            <label htmlFor={searchId} className="sr-only">
              Buscar {label.toLowerCase()}
            </label>
            <Input
              id={searchId}
              type="search"
              placeholder="Buscar pelo nome"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {loading ? (
              <Spinner />
            ) : available.length === 0 ? (
              <p className="text-sm text-muted">Nada encontrado.</p>
            ) : (
              <div className="flex max-h-60 flex-col overflow-y-auto">
                {available.slice(0, 100).map((i) => (
                  <Checkbox
                    key={i.id}
                    label={i.name}
                    checked={false}
                    onChange={() => onChange([...ids, i.id])}
                  />
                ))}
              </div>
            )}
          </div>
        </details>
      )}
    </fieldset>
  )
}

export function ProductPicker(props: {
  selected: Item[]
  onChange: (ids: string[], items: Item[]) => void
  disabled: boolean
}) {
  const all = useLoad<AdminProductListItem[]>('/v1/admin/products?pageSize=100')
  const items = all.state.status === 'ok' ? all.state.data : []
  return (
    <Picker
      label="Bolsas"
      items={items}
      loading={all.state.status === 'loading'}
      selected={props.selected}
      disabled={props.disabled}
      statusLabel={PRODUCT_STATUS}
      onChange={(ids) => props.onChange(ids, resolve(ids, props.selected, items))}
    />
  )
}

export function CollectionPicker(props: {
  selected: Item[]
  onChange: (ids: string[], items: Item[]) => void
  disabled: boolean
}) {
  const all = useLoad<AdminCollection[]>('/v1/admin/collections')
  const items = all.state.status === 'ok' ? all.state.data : []
  return (
    <Picker
      label="Coleções"
      items={items}
      loading={all.state.status === 'loading'}
      selected={props.selected}
      disabled={props.disabled}
      statusLabel={COLLECTION_STATUS}
      onChange={(ids) => props.onChange(ids, resolve(ids, props.selected, items))}
    />
  )
}

function resolve(ids: string[], selected: Item[], items: Item[]): Item[] {
  const byId = new Map<string, Item>()
  for (const i of items) byId.set(i.id, i)
  for (const s of selected) byId.set(s.id, s)
  return ids.map((id) => byId.get(id)!).filter(Boolean)
}
