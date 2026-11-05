import {
  IDEMPOTENCY_HEADER,
  adminMovementSchema,
  type AdminInventoryRow,
  type AdminMovement,
  type AdminStock,
} from '@dona-linna/shared'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../auth/context'
import { Modal } from '../../components/overlay'
import { useNotice } from '../../components/overlay-hooks'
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
import { isUnavailable, newIdempotencyKey, request } from '../../lib/api'
import { MOVEMENT_LABEL, dateTime } from '../../lib/format'
import { fieldErrors } from '../../lib/forms'
import { errorMessage, useLoad } from '../../lib/useLoad'

type Paged<T> = {
  data: T[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}

const variantLabel = (r: { color: string; model: string | null; sku: string }) =>
  `${r.color}${r.model ? ` · ${r.model}` : ''} (${r.sku})`

/** Valor com espera (busca sem consultar a cada tecla); avisa quando muda. */
function useDebounced(value: string, onChange: () => void, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => {
      setV((prev) => {
        if (prev !== value.trim()) onChange()
        return value.trim()
      })
    }, ms)
    return () => clearTimeout(t)
  }, [value, ms, onChange])
  return v
}

export function InventoryPage({
  query,
  onNavigate,
}: {
  query: URLSearchParams
  onNavigate: (route: string) => void
}) {
  const tab = query.get('aba') === 'historico' ? 'historico' : 'saldo'
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Estoque"
        description="Físico = peças na loja. Reservado = separado para pedidos em andamento. Disponível = físico − reservado."
      />
      <div role="tablist" aria-label="Estoque" className="flex gap-2 border-b border-line">
        {[
          ['saldo', 'Saldo por cor'],
          ['historico', 'Histórico de movimentações'],
        ].map(([id, label]) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            onClick={() => onNavigate(id === 'saldo' ? 'estoque' : 'estoque?aba=historico')}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === id ? 'border-cocoa font-medium text-ink' : 'border-transparent text-muted hover:text-ink'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'saldo' ? (
        <StockTable
          onHistory={(variantId) => onNavigate(`estoque?aba=historico&variantId=${variantId}`)}
        />
      ) : (
        <History
          key={query.get('variantId') ?? 'todas'}
          variantId={query.get('variantId')}
          onClear={() => onNavigate('estoque?aba=historico')}
        />
      )}
    </div>
  )
}

function StockTable({ onHistory }: { onHistory: (variantId: string) => void }) {
  const { can } = useAuth()
  const canWrite = can('inventory:write')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const resetPage = useCallback(() => setPage(1), [])
  const search = useDebounced(q, resetPage)
  const [low, setLow] = useState(false)
  const [moving, setMoving] = useState<AdminInventoryRow | null>(null)
  const notice = useNotice()

  const params = new URLSearchParams({ page: String(page), pageSize: '25' })
  if (search) params.set('q', search)
  if (low) params.set('onlyAvailableBelow', '1')
  const { state, reload } = useLoad<Paged<AdminInventoryRow>, Paged<AdminInventoryRow>>(
    `/v1/admin/inventory?${params}`,
    (r) => r,
  )

  return (
    <div className="flex flex-col gap-4">
      {notice.element}
      {!canWrite && (
        <Alert title="Somente leitura">
          Seu papel permite consultar o estoque, mas não movimentar.
        </Alert>
      )}
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Field id="est-busca" label="Buscar">
          <Input
            id="est-busca"
            type="search"
            placeholder="Bolsa, cor ou SKU"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </Field>
        <Field id="est-filtro" label="Mostrar">
          <Select
            id="est-filtro"
            value={low ? 'zerado' : ''}
            onChange={(e) => {
              setLow(e.target.value === 'zerado')
              setPage(1)
            }}
          >
            <option value="">Todas as cores</option>
            <option value="zerado">Somente sem disponível</option>
          </Select>
        </Field>
      </div>
      {state.status === 'loading' && <Spinner label="Carregando estoque…" />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <>
          <DataTable<AdminInventoryRow>
            rows={state.data.data}
            rowKey={(r) => r.variantId}
            empty={
              <EmptyState
                title="Nada encontrado"
                description="Cadastre bolsas para controlar o estoque por cor."
              />
            }
            columns={[
              {
                key: 'product',
                header: 'Bolsa',
                render: (r) => (
                  <a
                    href={`#/produtos/${r.product.id}`}
                    className="font-medium text-ink hover:underline"
                  >
                    {r.product.name}
                  </a>
                ),
              },
              { key: 'variant', header: 'Cor (SKU)', render: (r) => variantLabel(r) },
              { key: 'onHand', header: 'Físico', align: 'right', render: (r) => r.stock.onHand },
              {
                key: 'reserved',
                header: 'Reservado',
                align: 'right',
                render: (r) => r.stock.reserved,
              },
              {
                key: 'available',
                header: 'Disponível',
                align: 'right',
                render: (r) =>
                  r.stock.available > 0 ? (
                    <strong>{r.stock.available}</strong>
                  ) : (
                    <Badge tone="danger">0</Badge>
                  ),
              },
              {
                key: 'status',
                header: 'Situação',
                render: (r) =>
                  r.variantStatus === 'active' && r.product.status === 'active' ? (
                    <Badge tone="success">À venda</Badge>
                  ) : (
                    <Badge>Fora da loja</Badge>
                  ),
              },
              {
                key: 'actions',
                header: 'Ações',
                render: (r) => (
                  <span className="flex gap-1">
                    {canWrite && (
                      <Button variant="secondary" onClick={() => setMoving(r)}>
                        Movimentar
                      </Button>
                    )}
                    <Button variant="ghost" onClick={() => onHistory(r.variantId)}>
                      Histórico
                    </Button>
                  </span>
                ),
              },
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
      {moving && (
        <MovementModal
          row={moving}
          onClose={() => setMoving(null)}
          onDone={(stock) => {
            notice.show(
              'success',
              `Estoque de ${moving.product.name} — ${moving.color} atualizado: ${stock.available} disponível(is).`,
            )
            setMoving(null)
            reload()
          }}
        />
      )}
    </div>
  )
}

const TYPES = [
  { value: 'inbound', label: 'Entrada (recebimento)', sign: 1, hint: 'Peças que chegaram.' },
  { value: 'return', label: 'Devolução', sign: 1, hint: 'Peça devolvida em condição de venda.' },
  { value: 'loss', label: 'Perda ou avaria', sign: -1, hint: 'Peças que saem do estoque.' },
  {
    value: 'adjustment',
    label: 'Ajuste de contagem',
    sign: 0,
    hint: 'Use + para somar ou − para tirar (ex.: -2).',
  },
] as const

export function MovementModal({
  row,
  onClose,
  onDone,
}: {
  row: Pick<AdminInventoryRow, 'variantId' | 'sku' | 'color' | 'model' | 'stock'> & {
    product: { name: string }
  }
  onClose: () => void
  onDone: (stock: AdminStock) => void
}) {
  const [type, setType] = useState<(typeof TYPES)[number]['value']>('inbound')
  const [qty, setQty] = useState('')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Uma chave por movimentação: se a conexão cair e a pessoa clicar de novo,
  // a API reconhece a repetição e não lança a movimentação duas vezes.
  const [key, setKey] = useState(newIdempotencyKey)
  const t = TYPES.find((x) => x.value === type)!

  const raw = Number(qty.replace(',', '.'))
  const delta = t.sign === 0 ? raw : t.sign * Math.abs(raw)
  const after = Number.isFinite(delta) && qty.trim() ? row.stock.onHand + delta : null

  async function submit() {
    const parsed = adminMovementSchema.safeParse({
      variantId: row.variantId,
      type,
      quantityDelta: qty.trim() ? delta : Number.NaN,
      reason,
    })
    if (!parsed.success) {
      const errs = fieldErrors(parsed.error)
      setErrors(errs)
      if (!errs.quantityDelta && !errs.reason) setError('Dados inválidos para esta movimentação.')
      return
    }
    setErrors({})
    setBusy(true)
    setError(null)
    try {
      const r = await request<{ data: { stock: AdminStock } }>(
        'POST',
        '/v1/admin/inventory/movements',
        parsed.data,
        {
          headers: { [IDEMPOTENCY_HEADER]: key },
        },
      )
      onDone(r.data.stock)
    } catch (err) {
      setError(errorMessage(err))
      // Falha de conexão: mantém a chave (reenvio seguro, sem duplicar).
      // Recusa da API (regra de negócio): a próxima tentativa é OUTRA movimentação.
      if (!isUnavailable(err)) setKey(newIdempotencyKey())
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Movimentar estoque"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? 'Registrando…' : 'Registrar movimentação'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="rounded-control bg-cream p-3 text-sm">
          <p className="font-medium text-ink">{row.product.name}</p>
          <p className="text-muted">
            Cor: <strong className="text-ink">{variantLabel(row)}</strong>
          </p>
          <p className="mt-1 text-muted">
            Físico {row.stock.onHand} · Reservado {row.stock.reserved} · Disponível{' '}
            {row.stock.available}
          </p>
        </div>
        {error && <Alert tone="danger" title={error} />}
        <Field id="mv-type" label="Tipo *" hint={t.hint}>
          <Select
            id="mv-type"
            value={type}
            onChange={(e) => setType(e.target.value as typeof type)}
          >
            {TYPES.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id="mv-qty"
          label="Quantidade *"
          {...(errors.quantityDelta ? { error: errors.quantityDelta } : {})}
        >
          <Input
            id="mv-qty"
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </Field>
        {after !== null && (
          <p
            className={`text-sm ${after < row.stock.reserved ? 'text-danger' : 'text-muted'}`}
            aria-live="polite"
          >
            Físico após a movimentação: <strong>{after}</strong>
            {after < row.stock.reserved &&
              ` — abaixo do reservado (${row.stock.reserved}); a API vai recusar.`}
          </p>
        )}
        <Field
          id="mv-reason"
          label="Motivo *"
          hint="Ex.: Nota fiscal 123 do fornecedor"
          {...(errors.reason ? { error: errors.reason } : {})}
        >
          <Input
            id="mv-reason"
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  )
}

function History({ variantId, onClear }: { variantId: string | null; onClear: () => void }) {
  const [type, setType] = useState('')
  const [page, setPage] = useState(1)
  const params = new URLSearchParams({ page: String(page), pageSize: '30' })
  if (variantId) params.set('variantId', variantId)
  if (type) params.set('type', type)
  const { state } = useLoad<Paged<AdminMovement>, Paged<AdminMovement>>(
    `/v1/admin/inventory/movements?${params}`,
    (r) => r,
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-56">
          <Field id="h-type" label="Tipo">
            <Select
              id="h-type"
              value={type}
              onChange={(e) => {
                setType(e.target.value)
                setPage(1)
              }}
            >
              <option value="">Todos</option>
              {Object.entries(MOVEMENT_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {variantId && (
          <Button variant="secondary" onClick={onClear}>
            Ver todas as cores
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        O histórico não pode ser editado nem apagado. Correções são feitas com uma nova
        movimentação.
      </p>
      {state.status === 'loading' && <Spinner label="Carregando histórico…" />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <>
          <DataTable<AdminMovement>
            rows={state.data.data}
            rowKey={(m) => m.id}
            empty={<EmptyState title="Nenhuma movimentação" />}
            columns={[
              { key: 'when', header: 'Data e hora', render: (m) => dateTime(m.createdAt) },
              { key: 'product', header: 'Bolsa', render: (m) => m.product.name },
              { key: 'variant', header: 'Cor (SKU)', render: (m) => variantLabel(m.variant) },
              { key: 'type', header: 'Tipo', render: (m) => MOVEMENT_LABEL[m.type] ?? m.type },
              {
                key: 'qty',
                header: 'Quantidade',
                align: 'right',
                render: (m) => (
                  <span className={m.quantityDelta < 0 ? 'text-danger' : 'text-success'}>
                    {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                  </span>
                ),
              },
              { key: 'after', header: 'Físico após', align: 'right', render: (m) => m.onHandAfter },
              { key: 'reason', header: 'Motivo', render: (m) => m.reason },
              {
                key: 'actor',
                header: 'Por',
                render: (m) => m.actor?.name ?? (m.source === 'system' ? 'Sistema' : '—'),
              },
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
