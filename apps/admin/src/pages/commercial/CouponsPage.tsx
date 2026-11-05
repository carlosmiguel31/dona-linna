import {
  COUPON_MAX_PERCENT,
  adminCouponCreateSchema,
  adminCouponUpdateSchema,
  normalizeCouponCode,
  type AdminCoupon,
  type CouponType,
} from '@dona-linna/shared'
import { useState } from 'react'
import { useAuth } from '../../auth/context'
import { useConfirm, useNotice } from '../../components/overlay-hooks'
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  DataTable,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
} from '../../components/ui'
import { request } from '../../lib/api'
import {
  COUPON_STATUS_LABEL,
  PHASE_LABEL,
  TZ_HINT,
  intOrNull,
  isoToLocal,
  localToIso,
  periodLabel,
  periodPhase,
} from '../../lib/commercial'
import { dateTime, money, moneyInput, parseMoney } from '../../lib/format'
import { fieldErrors } from '../../lib/forms'
import { errorMessage, useLoad } from '../../lib/useLoad'
import { CollectionPicker, ProductPicker } from './pickers'

/** Aviso fixo: sem checkout, nenhum cupom é aplicado em compras. */
export function NoCheckoutNotice() {
  return (
    <Alert tone="warning" title="Cadastro de regras apenas: a loja ainda não tem checkout.">
      Nenhum cupom é aplicado, resgatado ou contabilizado nesta fase. Os limites de uso serão
      garantidos só quando o checkout validar cada pedido no servidor.
    </Alert>
  )
}

const StatusBadge = ({ status }: { status: string }) => {
  const s = COUPON_STATUS_LABEL[status]!
  return <Badge tone={s.tone}>{s.label}</Badge>
}

function PeriodBadge({ c }: { c: AdminCoupon }) {
  if (c.status !== 'active') return null
  const p = PHASE_LABEL[periodPhase(c.startsAt, c.endsAt)]
  return <Badge tone={p.tone}>{c.live ? 'Válido agora' : p.label}</Badge>
}

const valueLabel = (c: Pick<AdminCoupon, 'type' | 'percentOff' | 'amountOffCents'>) =>
  c.type === 'percent' ? `${c.percentOff}%` : money(c.amountOffCents ?? 0)

export function CouponsPage({
  onOpen,
  onCreate,
}: {
  onOpen: (id: string) => void
  onCreate: () => void
}) {
  const { can } = useAuth()
  const canWrite = can('marketing:write')
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const params = new URLSearchParams({
    ...(status ? { status } : {}),
    ...(q.trim() ? { q: q.trim() } : {}),
  })
  const { state } = useLoad<AdminCoupon[]>(`/v1/admin/coupons?${params}`)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Cupons"
        description="Regras de desconto preparadas para o futuro checkout."
        actions={
          canWrite ? <Button onClick={onCreate}>Novo cupom</Button> : <Badge>Somente leitura</Badge>
        }
      />
      <NoCheckoutNotice />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="kf-q" label="Buscar código">
          <Input id="kf-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </Field>
        <Field id="kf-status" label="Status">
          <Select id="kf-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Ativos e inativos</option>
            <option value="active">Ativo</option>
            <option value="inactive">Inativo</option>
            <option value="archived">Arquivado</option>
          </Select>
        </Field>
      </div>
      {state.status === 'loading' && <Spinner label="Carregando cupons…" />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <DataTable<AdminCoupon>
          rows={state.data}
          rowKey={(c) => c.id}
          empty={
            <EmptyState
              title="Nenhum cupom"
              description="Cupons são opcionais e nascem inativos."
              {...(canWrite ? { action: <Button onClick={onCreate}>Criar cupom</Button> } : {})}
            />
          }
          columns={[
            {
              key: 'code',
              header: 'Código',
              render: (c) => (
                <button
                  type="button"
                  className="text-left font-mono font-medium text-ink hover:underline"
                  onClick={() => onOpen(c.id)}
                >
                  {c.code}
                  {c.description && (
                    <span className="block font-sans text-xs font-normal text-muted">
                      {c.description}
                    </span>
                  )}
                </button>
              ),
            },
            { key: 'value', header: 'Desconto', render: valueLabel },
            {
              key: 'status',
              header: 'Status',
              render: (c) => (
                <span className="flex flex-wrap gap-1">
                  <StatusBadge status={c.status} />
                  <PeriodBadge c={c} />
                </span>
              ),
            },
            {
              key: 'period',
              header: 'Validade',
              render: (c) => (
                <span className="text-xs text-muted">{periodLabel(c.startsAt, c.endsAt)}</span>
              ),
            },
            {
              key: 'scope',
              header: 'Vale para',
              render: (c) => (
                <span className="text-xs text-muted">
                  {c.products.length + c.collections.length === 0
                    ? 'Toda a loja'
                    : `${c.products.length} bolsa(s), ${c.collections.length} coleção(ões)`}
                </span>
              ),
            },
          ]}
        />
      )}
    </div>
  )
}

type Form = {
  code: string
  description: string
  type: CouponType
  percentOff: string
  amountOff: string
  minOrder: string
  maxUses: string
  maxUsesPerCustomer: string
  combinable: boolean
  startsAt: string
  endsAt: string
  products: { id: string; name: string; status: string }[]
  collections: { id: string; name: string; status: string }[]
}

const emptyForm: Form = {
  code: '',
  description: '',
  type: 'percent',
  percentOff: '',
  amountOff: '',
  minOrder: '',
  maxUses: '',
  maxUsesPerCustomer: '',
  combinable: false,
  startsAt: '',
  endsAt: '',
  products: [],
  collections: [],
}

const formOf = (c: AdminCoupon): Form => ({
  code: c.code,
  description: c.description ?? '',
  type: c.type,
  percentOff: c.percentOff === null ? '' : String(c.percentOff),
  amountOff: moneyInput(c.amountOffCents),
  minOrder: moneyInput(c.minOrderCents),
  maxUses: c.maxUses === null ? '' : String(c.maxUses),
  maxUsesPerCustomer: c.maxUsesPerCustomer === null ? '' : String(c.maxUsesPerCustomer),
  combinable: c.combinable,
  startsAt: isoToLocal(c.startsAt),
  endsAt: isoToLocal(c.endsAt),
  // Itens do cupom não trazem status; mostrados sem selo.
  products: c.products.map((p) => ({ ...p, status: '' })),
  collections: c.collections.map((p) => ({ ...p, status: '' })),
})

/** Monta o corpo; dinheiro inválido vira NaN para o schema recusar com mensagem clara. */
function toBody(f: Form) {
  const cents = (v: string) => {
    const r = parseMoney(v)
    return r === undefined ? Number.NaN : r
  }
  return {
    description: f.description.trim() ? f.description : null,
    percentOff: f.type === 'percent' ? intOrNull(f.percentOff) : null,
    amountOffCents: f.type === 'fixed' ? cents(f.amountOff) : null,
    minOrderCents: cents(f.minOrder),
    maxUses: intOrNull(f.maxUses),
    maxUsesPerCustomer: intOrNull(f.maxUsesPerCustomer),
    combinable: f.combinable,
    startsAt: localToIso(f.startsAt),
    endsAt: localToIso(f.endsAt),
    productIds: f.products.map((p) => p.id),
    collectionIds: f.collections.map((p) => p.id),
  }
}

export function CouponEditor({
  id,
  onDone,
  onCreated,
}: {
  id: string
  onDone: () => void
  onCreated: (id: string) => void
}) {
  const { can } = useAuth()
  const { state } = useLoad<AdminCoupon>(id === 'novo' ? null : `/v1/admin/coupons/${id}`)
  if (id === 'novo')
    return can('marketing:write') ? (
      <CouponForm initial={null} onDone={onDone} onCreated={onCreated} />
    ) : null
  if (state.status === 'loading') return <Spinner label="Carregando cupom…" />
  if (state.status === 'error')
    return (
      <div className="flex flex-col items-start gap-4">
        <Alert tone="danger" title={state.message} />
        <Button variant="secondary" onClick={onDone}>
          Voltar
        </Button>
      </div>
    )
  return <CouponForm initial={state.data} onDone={onDone} onCreated={onCreated} />
}

function CouponForm({
  initial,
  onDone,
  onCreated,
}: {
  initial: AdminCoupon | null
  onDone: () => void
  onCreated: (id: string) => void
}) {
  const { can } = useAuth()
  const [c, setC] = useState(initial)
  const archived = c?.status === 'archived'
  const canWrite = can('marketing:write') && !archived
  const [form, setForm] = useState<Form>(() => (initial ? formOf(initial) : emptyForm))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const notice = useNotice()
  const { confirm, element: confirmEl } = useConfirm()
  const disabled = !canWrite || saving
  const dirty = !c || JSON.stringify(form) !== JSON.stringify(formOf(c))

  async function save() {
    let body
    try {
      body = toBody(form)
    } catch {
      return setErrors({ startsAt: 'Data/hora inválida' })
    }
    const parsed = c
      ? adminCouponUpdateSchema.safeParse(body)
      : adminCouponCreateSchema.safeParse({ ...body, code: form.code, type: form.type })
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    setSaving(true)
    try {
      const r = await request<{ data: AdminCoupon }>(
        c ? 'PATCH' : 'POST',
        c ? `/v1/admin/coupons/${c.id}` : '/v1/admin/coupons',
        parsed.data,
      )
      if (!c) return onCreated(r.data.id)
      setC(r.data)
      setForm(formOf(r.data))
      notice.show('success', 'Cupom salvo.')
    } catch (err) {
      notice.show('danger', errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  function status(action: 'activate' | 'deactivate' | 'archive') {
    if (!c) return
    const t = {
      activate: [
        'Ativar cupom',
        'O cupom fica marcado como ativo. Sem checkout, ele ainda NÃO é aplicado em compras.',
        'Ativar',
      ],
      deactivate: ['Desativar cupom', 'O cupom fica inativo.', 'Desativar'],
      archive: [
        'Arquivar cupom',
        'O cupom fica guardado, sem edição nem reativação. O código continua reservado.',
        'Arquivar',
      ],
    }[action]
    confirm({
      title: t[0]!,
      message: <p>{t[1]}</p>,
      confirmLabel: t[2]!,
      tone: action === 'activate' ? 'primary' : 'danger',
      action: async () => {
        const r = await request<{ data: AdminCoupon }>(
          'POST',
          `/v1/admin/coupons/${c.id}/${action}`,
        )
        setC(r.data)
        setForm(formOf(r.data))
        notice.show('success', 'Status atualizado.')
      },
    })
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))
  const e = (k: string) => (errors[k] ? { error: errors[k]! } : {})

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={c ? c.code : 'Novo cupom'}
        {...(c
          ? {
              description: `Criado em ${dateTime(c.createdAt)} · atualizado em ${dateTime(c.updatedAt)}`,
            }
          : {})}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {c && <StatusBadge status={c.status} />}
            {c && <PeriodBadge c={c} />}
            <Button variant="secondary" onClick={onDone}>
              Voltar para cupons
            </Button>
          </div>
        }
      />
      <NoCheckoutNotice />
      {notice.element}
      {confirmEl}
      {archived && <Alert tone="warning" title="Cupom arquivado: somente leitura." />}
      {c && canWrite && (
        <Card title="Status">
          <div className="flex flex-wrap gap-3">
            {dirty && (
              <p className="w-full text-sm text-muted">
                Salve as alterações antes de mudar o status.
              </p>
            )}
            {c.status !== 'active' ? (
              <Button onClick={() => status('activate')} disabled={dirty}>
                Ativar
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => status('deactivate')} disabled={dirty}>
                Desativar
              </Button>
            )}
            <Button variant="ghost" onClick={() => status('archive')} disabled={dirty}>
              Arquivar
            </Button>
          </div>
        </Card>
      )}
      <Card title="Regra">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="cu-code"
            label="Código *"
            hint={
              c
                ? 'O código não muda depois de criado.'
                : `Será salvo como ${normalizeCouponCode(form.code) || '…'}`
            }
            {...e('code')}
          >
            <Input
              id="cu-code"
              value={form.code}
              maxLength={40}
              disabled={disabled || Boolean(c)}
              className="font-mono uppercase"
              onChange={(ev) => set('code', ev.target.value)}
            />
          </Field>
          <Field
            id="cu-type"
            label="Tipo *"
            {...(c ? { hint: 'O tipo não muda depois de criado.' } : {})}
          >
            <Select
              id="cu-type"
              value={form.type}
              disabled={disabled || Boolean(c)}
              onChange={(ev) => set('type', ev.target.value as CouponType)}
            >
              <option value="percent">Percentual</option>
              <option value="fixed">Valor fixo (R$)</option>
            </Select>
          </Field>
          {form.type === 'percent' ? (
            <Field
              id="cu-pct"
              label="Percentual *"
              hint={`Inteiro de 1 a ${COUPON_MAX_PERCENT}%. Arredondado para baixo, em centavos.`}
              {...e('percentOff')}
            >
              <Input
                id="cu-pct"
                inputMode="numeric"
                value={form.percentOff}
                disabled={disabled}
                onChange={(ev) => set('percentOff', ev.target.value)}
              />
            </Field>
          ) : (
            <Field
              id="cu-amount"
              label="Valor do desconto (R$) *"
              hint="Nunca maior que o total das bolsas elegíveis."
              {...e('amountOffCents')}
            >
              <Input
                id="cu-amount"
                inputMode="decimal"
                placeholder="0,00"
                value={form.amountOff}
                disabled={disabled}
                onChange={(ev) => set('amountOff', ev.target.value)}
              />
            </Field>
          )}
          <Field
            id="cu-min"
            label="Compra mínima (R$)"
            hint="Vazio: sem mínimo."
            {...e('minOrderCents')}
          >
            <Input
              id="cu-min"
              inputMode="decimal"
              placeholder="0,00"
              value={form.minOrder}
              disabled={disabled}
              onChange={(ev) => set('minOrder', ev.target.value)}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field id="cu-desc" label="Descrição interna" {...e('description')}>
              <Input
                id="cu-desc"
                value={form.description}
                maxLength={240}
                disabled={disabled}
                onChange={(ev) => set('description', ev.target.value)}
              />
            </Field>
          </div>
        </div>
      </Card>
      <Card title="Limites e validade">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="cu-max"
            label="Usos no total"
            hint="Vazio: sem limite. Será aplicado pelo checkout futuro."
            {...e('maxUses')}
          >
            <Input
              id="cu-max"
              inputMode="numeric"
              value={form.maxUses}
              disabled={disabled}
              onChange={(ev) => set('maxUses', ev.target.value)}
            />
          </Field>
          <Field
            id="cu-maxc"
            label="Usos por cliente"
            hint="Vazio: sem limite."
            {...e('maxUsesPerCustomer')}
          >
            <Input
              id="cu-maxc"
              inputMode="numeric"
              value={form.maxUsesPerCustomer}
              disabled={disabled}
              onChange={(ev) => set('maxUsesPerCustomer', ev.target.value)}
            />
          </Field>
          <Field
            id="cu-start"
            label="Início"
            hint={`${TZ_HINT}. Vazio: imediato.`}
            {...e('startsAt')}
          >
            <Input
              id="cu-start"
              type="datetime-local"
              value={form.startsAt}
              disabled={disabled}
              onChange={(ev) => set('startsAt', ev.target.value)}
            />
          </Field>
          <Field
            id="cu-end"
            label="Término"
            hint={`${TZ_HINT}. Vazio: sem prazo.`}
            {...e('endsAt')}
          >
            <Input
              id="cu-end"
              type="datetime-local"
              value={form.endsAt}
              disabled={disabled}
              onChange={(ev) => set('endsAt', ev.target.value)}
            />
          </Field>
          <Checkbox
            label="Pode ser combinado com outras promoções"
            checked={form.combinable}
            disabled={disabled}
            onChange={(ev) => set('combinable', ev.target.checked)}
          />
        </div>
      </Card>
      <Card title="Elegibilidade">
        <p className="mb-4 text-sm text-muted">
          Sem bolsas nem coleções selecionadas, a regra vale para toda a loja.
        </p>
        <div className="grid gap-6 lg:grid-cols-2">
          <ProductPicker
            selected={form.products}
            disabled={disabled}
            onChange={(_ids, items) => set('products', items)}
          />
          <CollectionPicker
            selected={form.collections}
            disabled={disabled}
            onChange={(_ids, items) => set('collections', items)}
          />
        </div>
      </Card>
      {canWrite && (
        <div>
          <Button onClick={save} disabled={saving || !dirty}>
            {saving ? 'Salvando…' : c ? 'Salvar alterações' : 'Criar cupom (inativo)'}
          </Button>
        </div>
      )}
    </div>
  )
}
