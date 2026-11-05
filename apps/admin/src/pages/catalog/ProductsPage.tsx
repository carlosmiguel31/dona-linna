import type { AdminCollection, AdminProductListItem } from '@dona-linna/shared'
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/context'
import {
  Alert,
  Badge,
  Button,
  DataTable,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Pagination,
  Select,
  Spinner,
} from '../../components/ui'
import { PRODUCT_STATUS, dateTime, money } from '../../lib/format'
import { useLoad } from '../../lib/useLoad'

type ListResponse = {
  data: AdminProductListItem[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}

export function Thumb({ url, alt }: { url: string | null | undefined; alt: string }) {
  return url ? (
    <img
      src={url}
      alt={alt}
      className="size-12 shrink-0 rounded-control bg-rose-mist object-cover"
    />
  ) : (
    <span
      className="flex size-12 shrink-0 items-center justify-center rounded-control bg-rose-mist text-[0.6rem] uppercase tracking-wider text-muted"
      aria-label="Sem foto"
    >
      sem foto
    </span>
  )
}

/** Lista de bolsas com busca (nome, SKU, código), filtros e paginação. */
export function ProductsPage({ onOpen }: { onOpen: (id: string) => void }) {
  const { can } = useAuth()
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [collectionId, setCollectionId] = useState('')
  const [page, setPage] = useState(1)

  // Busca com pequena espera para não consultar a cada tecla.
  useEffect(() => {
    const t = setTimeout(() => {
      if (q.trim() !== search) {
        setSearch(q.trim())
        setPage(1)
      }
    }, 300)
    return () => clearTimeout(t)
  }, [q, search])

  const params = new URLSearchParams({ page: String(page), pageSize: '20' })
  if (search) params.set('q', search)
  if (status) params.set('status', status)
  if (collectionId) params.set('collectionId', collectionId)
  const { state } = useLoad<ListResponse, ListResponse>(`/v1/admin/products?${params}`, (r) => r)
  const collections = useLoad<AdminCollection[]>('/v1/admin/collections')

  const filtered = Boolean(search || status || collectionId)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Bolsas"
        description="Cadastre, edite e publique as bolsas da loja."
        actions={
          can('catalog:write') ? (
            <Button onClick={() => onOpen('novo')}>Nova bolsa</Button>
          ) : (
            <Badge>Somente leitura</Badge>
          )
        }
      />

      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <Field id="busca" label="Buscar">
          <Input
            id="busca"
            type="search"
            placeholder="Nome, SKU ou código de referência"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </Field>
        <Field id="filtro-status" label="Status">
          <Select
            id="filtro-status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value)
              setPage(1)
            }}
          >
            <option value="">Todos</option>
            <option value="active">Publicadas</option>
            <option value="draft">Rascunhos</option>
            <option value="inactive">Inativas</option>
          </Select>
        </Field>
        <Field id="filtro-colecao" label="Coleção">
          <Select
            id="filtro-colecao"
            value={collectionId}
            onChange={(e) => {
              setCollectionId(e.target.value)
              setPage(1)
            }}
          >
            <option value="">Todas</option>
            {collections.state.status === 'ok' &&
              collections.state.data.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </Select>
        </Field>
      </div>

      {state.status === 'loading' && <Spinner label="Carregando bolsas…" />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <>
          <DataTable<AdminProductListItem>
            rows={state.data.data}
            rowKey={(r) => r.id}
            empty={
              filtered ? (
                <EmptyState
                  title="Nenhuma bolsa encontrada"
                  description="Ajuste a busca ou os filtros."
                />
              ) : (
                <EmptyState
                  title="Nenhuma bolsa cadastrada"
                  description="As bolsas cadastradas aqui aparecem na loja depois de publicadas."
                  {...(can('catalog:write')
                    ? {
                        action: (
                          <Button onClick={() => onOpen('novo')}>Cadastrar a primeira bolsa</Button>
                        ),
                      }
                    : {})}
                />
              )
            }
            columns={[
              {
                key: 'name',
                header: 'Bolsa',
                render: (r) => (
                  <button
                    type="button"
                    onClick={() => onOpen(r.id)}
                    className="flex items-center gap-3 text-left hover:underline"
                  >
                    <Thumb url={r.primaryImage?.url} alt={r.primaryImage?.alt ?? ''} />
                    <span className="flex flex-col">
                      <span className="font-medium text-ink">{r.name}</span>
                      <span className="text-xs text-muted">
                        {r.skus.slice(0, 3).join(', ')}
                        {r.skus.length > 3 ? ` +${r.skus.length - 3}` : ''}
                      </span>
                    </span>
                  </button>
                ),
              },
              { key: 'price', header: 'Preço', align: 'right', render: (r) => money(r.priceCents) },
              {
                key: 'stock',
                header: 'Disponível',
                align: 'right',
                render: (r) =>
                  r.available > 0 ? r.available : <Badge tone="danger">Sem estoque</Badge>,
              },
              {
                key: 'variants',
                header: 'Cores',
                align: 'right',
                render: (r) => `${r.activeVariantCount}/${r.variantCount}`,
              },
              {
                key: 'status',
                header: 'Status',
                render: (r) => {
                  const s = PRODUCT_STATUS[r.status]!
                  return <Badge tone={s.tone}>{s.label}</Badge>
                },
              },
              { key: 'updated', header: 'Atualizada', render: (r) => dateTime(r.updatedAt) },
            ]}
          />
          <Pagination
            page={state.data.pagination.page}
            totalPages={state.data.pagination.totalPages}
            total={state.data.pagination.total}
            onPage={setPage}
          />
        </>
      )}
    </div>
  )
}
