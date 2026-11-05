import {
  adminVariantCreateSchema,
  adminVariantUpdateSchema,
  type AdminProductDetail,
  type AdminVariant,
} from '@dona-linna/shared'
import { useState } from 'react'
import { Modal } from '../../components/overlay'
import { useConfirm } from '../../components/overlay-hooks'
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  Field,
  Input,
  Select,
} from '../../components/ui'
import { request } from '../../lib/api'
import { money, parseMoney } from '../../lib/format'
import { fieldErrors, intOrUndefined } from '../../lib/forms'
import { emptyVariant, fromVariant, variantPayload, type VariantForm } from '../../lib/variant-form'
import { errorMessage } from '../../lib/useLoad'

export function VariantFields({
  value,
  onChange,
  errors,
  prefix = '',
  disabled,
}: {
  value: VariantForm
  onChange: (v: VariantForm) => void
  errors: Record<string, string>
  prefix?: string
  disabled?: boolean
}) {
  const set = (k: keyof VariantForm, v: string) => onChange({ ...value, [k]: v })
  const e = (k: string) => (errors[prefix + k] ? { error: errors[prefix + k]! } : {})
  const id = (k: string) => `v-${prefix.replace('.', '')}${k}`
  const text = (
    k: keyof VariantForm,
    label: string,
    hint?: string,
    inputMode?: 'numeric' | 'decimal',
  ) => (
    <Field id={id(k)} label={label} {...(hint ? { hint } : {})} {...e(k)}>
      <Input
        id={id(k)}
        value={value[k]}
        disabled={disabled}
        aria-invalid={Boolean(errors[prefix + k])}
        {...(inputMode ? { inputMode } : {})}
        onChange={(ev) => set(k, ev.target.value)}
      />
    </Field>
  )
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {text('color', 'Cor *', 'Ex.: Caramelo')}
      {text('sku', 'SKU *', 'Código único desta cor. Ex.: DL-GISA-CAR')}
      {text('model', 'Modelo (opcional)', 'Ex.: Média')}
      {text('colorHex', 'Cor em hexadecimal', 'Opcional. Ex.: #8B5A2B')}
      <Field
        id={id('price')}
        label="Preço próprio (R$)"
        hint="Vazio = usa o preço da bolsa."
        {...e('priceCents')}
      >
        <Input
          id={id('price')}
          inputMode="decimal"
          value={value.price}
          disabled={disabled}
          onChange={(ev) => set('price', ev.target.value)}
        />
      </Field>
      <Field id={id('status')} label="Situação">
        <Select
          id={id('status')}
          value={value.status}
          disabled={disabled}
          onChange={(ev) => set('status', ev.target.value)}
        >
          <option value="active">Ativa (vendável)</option>
          <option value="inactive">Inativa</option>
        </Select>
      </Field>
      {text('weightG', 'Peso embalada (g) *', 'Gramas inteiros. Ex.: 650', 'numeric')}
      {text('heightMm', 'Altura da embalagem (mm) *', undefined, 'numeric')}
      {text('widthMm', 'Largura da embalagem (mm) *', undefined, 'numeric')}
      {text('lengthMm', 'Comprimento da embalagem (mm) *', undefined, 'numeric')}
    </div>
  )
}

/** Cores/modelos da bolsa. O estoque é sempre DE UMA variação específica. */
export function VariantsSection({
  product,
  onChange,
  canWrite,
}: {
  product: AdminProductDetail
  onChange: (p: AdminProductDetail) => void
  canWrite: boolean
}) {
  const [editing, setEditing] = useState<AdminVariant | 'new' | null>(null)
  const { confirm, element: confirmEl } = useConfirm()

  return (
    <Card
      title="Cores e variações"
      actions={
        canWrite ? (
          <Button variant="secondary" onClick={() => setEditing('new')}>
            Adicionar cor
          </Button>
        ) : null
      }
    >
      {confirmEl}
      <p className="mb-3 text-sm text-muted">
        O estoque é controlado <strong>por cor</strong>. Para dar entrada ou ajustar, use a área{' '}
        <a href="#/estoque" className="text-cocoa underline">
          Estoque
        </a>
        .
      </p>
      <DataTable<AdminVariant>
        rows={product.variants}
        rowKey={(v) => v.id}
        empty={<EmptyState title="Nenhuma variação" />}
        columns={[
          {
            key: 'color',
            header: 'Cor',
            render: (v) => (
              <span className="flex items-center gap-2">
                {v.colorHex && (
                  <span
                    className="size-4 rounded-full ring-1 ring-line"
                    style={{ background: v.colorHex }}
                    aria-hidden="true"
                  />
                )}
                {v.color}
                {v.model ? ` · ${v.model}` : ''}
              </span>
            ),
          },
          { key: 'sku', header: 'SKU', render: (v) => <code className="text-xs">{v.sku}</code> },
          {
            key: 'price',
            header: 'Preço',
            align: 'right',
            render: (v) =>
              v.priceCents === null
                ? `${money(v.effectivePriceCents)} (da bolsa)`
                : money(v.priceCents),
          },
          { key: 'onHand', header: 'Físico', align: 'right', render: (v) => v.stock.onHand },
          { key: 'reserved', header: 'Reservado', align: 'right', render: (v) => v.stock.reserved },
          {
            key: 'available',
            header: 'Disponível',
            align: 'right',
            render: (v) =>
              v.stock.available > 0 ? v.stock.available : <Badge tone="danger">0</Badge>,
          },
          {
            key: 'status',
            header: 'Situação',
            render: (v) =>
              v.status === 'active' ? <Badge tone="success">Ativa</Badge> : <Badge>Inativa</Badge>,
          },
          ...(canWrite
            ? [
                {
                  key: 'actions',
                  header: 'Ações',
                  render: (v: AdminVariant) => (
                    <span className="flex gap-1">
                      <Button variant="ghost" onClick={() => setEditing(v)}>
                        Editar
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          confirm({
                            title: v.status === 'active' ? 'Desativar cor' : 'Reativar cor',
                            message: (
                              <p>
                                {v.status === 'active'
                                  ? `A cor ${v.color} (${v.sku}) deixa de ser vendável. O estoque e o histórico são mantidos.`
                                  : `A cor ${v.color} (${v.sku}) volta a ser vendável.`}
                              </p>
                            ),
                            confirmLabel: v.status === 'active' ? 'Desativar' : 'Reativar',
                            tone: v.status === 'active' ? 'danger' : 'primary',
                            action: async () => {
                              const r = await request<{ data: AdminProductDetail }>(
                                'PATCH',
                                `/v1/admin/variants/${v.id}`,
                                {
                                  status: v.status === 'active' ? 'inactive' : 'active',
                                },
                              )
                              onChange(r.data)
                            },
                          })
                        }
                      >
                        {v.status === 'active' ? 'Desativar' : 'Reativar'}
                      </Button>
                    </span>
                  ),
                },
              ]
            : []),
        ]}
      />
      {editing && (
        <VariantModal
          productId={product.id}
          variant={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(p) => {
            onChange(p)
            setEditing(null)
          }}
        />
      )}
    </Card>
  )
}

function VariantModal({
  productId,
  variant,
  onClose,
  onSaved,
}: {
  productId: string
  variant: AdminVariant | null
  onClose: () => void
  onSaved: (p: AdminProductDetail) => void
}) {
  const [form, setForm] = useState<VariantForm>(variant ? fromVariant(variant) : emptyVariant)
  const [stock, setStock] = useState('0')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function save() {
    const base = variantPayload(form)
    const parsed = variant
      ? adminVariantUpdateSchema.safeParse({
          ...base,
          colorHex: form.colorHex.trim() ? form.colorHex : null,
          model: form.model.trim() ? form.model : null,
          priceCents: parseMoney(form.price) === undefined ? Number.NaN : parseMoney(form.price),
        })
      : adminVariantCreateSchema.safeParse({ ...base, initialStock: intOrUndefined(stock) ?? 0 })
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }
    setErrors({})
    setSaving(true)
    setError(null)
    try {
      const r = variant
        ? await request<{ data: AdminProductDetail }>(
            'PATCH',
            `/v1/admin/variants/${variant.id}`,
            parsed.data,
          )
        : await request<{ data: AdminProductDetail }>(
            'POST',
            `/v1/admin/products/${productId}/variants`,
            parsed.data,
          )
      onSaved(r.data)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      wide
      title={variant ? `Editar ${variant.color}` : 'Nova cor'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger" title={error} />}
        <VariantFields value={form} onChange={setForm} errors={errors} />
        {!variant && (
          <div className="max-w-xs">
            <Field
              id="v-initial"
              label="Estoque inicial desta cor"
              {...(errors.initialStock ? { error: errors.initialStock } : {})}
            >
              <Input
                id="v-initial"
                inputMode="numeric"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
              />
            </Field>
          </div>
        )}
      </div>
    </Modal>
  )
}
