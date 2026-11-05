import {
  adminProductCreateSchema,
  adminProductUpdateSchema,
  slugify,
  type AdminCollection,
  type AdminProductDetail,
} from '@dona-linna/shared'
import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/context'
import { useConfirm, useNotice } from '../../components/overlay-hooks'
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Field,
  Input,
  PageHeader,
  Spinner,
  Textarea,
} from '../../components/ui'
import { request } from '../../lib/api'
import { PRODUCT_STATUS, dateTime, moneyInput, parseMoney } from '../../lib/format'
import { fieldErrors, intOrUndefined } from '../../lib/forms'
import { errorMessage, useLoad } from '../../lib/useLoad'
import { ImagesManager } from './ImagesManager'
import { emptyVariant, variantPayload, type VariantForm } from '../../lib/variant-form'
import { VariantFields, VariantsSection } from './VariantsSection'

type ProductForm = {
  name: string
  slug: string
  description: string
  shortDescription: string
  material: string
  price: string
  compareAt: string
  referenceCode: string
  isFeatured: boolean
  seoTitle: string
  seoDescription: string
  collectionIds: string[]
}

const emptyForm: ProductForm = {
  name: '',
  slug: '',
  description: '',
  shortDescription: '',
  material: '',
  price: '',
  compareAt: '',
  referenceCode: '',
  isFeatured: false,
  seoTitle: '',
  seoDescription: '',
  collectionIds: [],
}

function fromDetail(p: AdminProductDetail): ProductForm {
  return {
    name: p.name,
    slug: p.slug,
    description: p.description,
    shortDescription: p.shortDescription ?? '',
    material: p.material ?? '',
    price: moneyInput(p.priceCents),
    compareAt: moneyInput(p.compareAtPriceCents),
    referenceCode: p.referenceCode ?? '',
    isFeatured: p.isFeatured,
    seoTitle: p.seoTitle ?? '',
    seoDescription: p.seoDescription ?? '',
    collectionIds: p.collections.map((c) => c.id),
  }
}

/** Aviso mostrado na tela da bolsa recém-criada (a navegação troca de tela). */
let justCreated = false

/** Preço digitado: inválido vira NaN para o schema recusar com a mensagem certa. */
const priceValue = (text: string) => {
  const v = parseMoney(text)
  return v === undefined ? Number.NaN : v
}

export function ProductEditor({
  id,
  onDone,
  onCreated,
}: {
  id: string
  onDone: () => void
  onCreated: (id: string) => void
}) {
  const isNew = id === 'novo'
  const detail = useLoad<AdminProductDetail>(isNew ? null : `/v1/admin/products/${id}`)
  if (isNew) return <ProductForm product={null} onDone={onDone} onSaved={(p) => onCreated(p.id)} />
  if (detail.state.status === 'loading') return <Spinner label="Carregando bolsa…" />
  if (detail.state.status === 'error')
    return (
      <div className="flex flex-col items-start gap-4">
        <Alert tone="danger" title={detail.state.message} />
        <Button variant="secondary" onClick={onDone}>
          Voltar para a lista
        </Button>
      </div>
    )
  return <ProductForm product={detail.state.data} onDone={onDone} onSaved={() => undefined} />
}

function ProductForm({
  product,
  onDone,
  onSaved,
}: {
  product: AdminProductDetail | null
  onDone: () => void
  onSaved: (p: AdminProductDetail) => void
}) {
  const { can } = useAuth()
  const canWrite = can('catalog:write')
  const [form, setForm] = useState<ProductForm>(product ? fromDetail(product) : emptyForm)
  const [variant, setVariant] = useState<VariantForm>(emptyVariant)
  const [initialStock, setInitialStock] = useState('0')
  const [slugTouched, setSlugTouched] = useState(Boolean(product))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const notice = useNotice()
  const { confirm, element: confirmEl } = useConfirm()
  const collections = useLoad<AdminCollection[]>('/v1/admin/collections')
  const [current, setCurrent] = useState(product)

  const showNotice = notice.show
  useEffect(() => {
    if (product && justCreated) {
      justCreated = false
      showNotice(
        'success',
        'Bolsa cadastrada como rascunho. Agora adicione as fotos e publique quando estiver pronta.',
      )
    }
  }, [product, showNotice])

  const set = <K extends keyof ProductForm>(k: K, v: ProductForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }))

  function payload() {
    const base = {
      name: form.name,
      slug: form.slug,
      description: form.description,
      priceCents: priceValue(form.price),
      isFeatured: form.isFeatured,
      collectionIds: form.collectionIds,
    }
    const compare = parseMoney(form.compareAt)
    if (!product) {
      return adminProductCreateSchema.safeParse({
        ...base,
        ...(form.shortDescription.trim() ? { shortDescription: form.shortDescription } : {}),
        ...(form.material.trim() ? { material: form.material } : {}),
        ...(compare !== null ? { compareAtPriceCents: compare ?? Number.NaN } : {}),
        ...(form.referenceCode.trim() ? { referenceCode: form.referenceCode } : {}),
        ...(form.seoTitle.trim() ? { seoTitle: form.seoTitle } : {}),
        ...(form.seoDescription.trim() ? { seoDescription: form.seoDescription } : {}),
        firstVariant: variantPayload(variant),
        initialStock: intOrUndefined(initialStock) ?? 0,
      })
    }
    const nullable = (v: string) => (v.trim() ? v : null)
    return adminProductUpdateSchema.safeParse({
      ...base,
      shortDescription: nullable(form.shortDescription),
      material: nullable(form.material),
      compareAtPriceCents: compare === undefined ? Number.NaN : compare,
      referenceCode: nullable(form.referenceCode),
      seoTitle: nullable(form.seoTitle),
      seoDescription: nullable(form.seoDescription),
    })
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const parsed = payload()
    const errs = parsed.success ? {} : fieldErrors(parsed.error)
    // Regra combinada (preço "de" > preço de venda), também conferida pela API.
    const price = parseMoney(form.price)
    const compare = parseMoney(form.compareAt)
    if (typeof price === 'number' && typeof compare === 'number' && compare <= price) {
      errs.compareAtPriceCents ??= 'O preço “de” precisa ser maior que o preço de venda.'
    }
    if (!parsed.success || Object.keys(errs).length > 0) {
      setErrors(errs)
      notice.show('danger', 'Revise os campos destacados.')
      return
    }
    setErrors({})
    setSaving(true)
    try {
      const res = product
        ? await request<{ data: AdminProductDetail }>(
            'PATCH',
            `/v1/admin/products/${product.id}`,
            parsed.data,
          )
        : await request<{ data: AdminProductDetail }>('POST', '/v1/admin/products', parsed.data)
      if (product) {
        setCurrent(res.data)
        setForm(fromDetail(res.data))
        notice.show('success', 'Alterações salvas.')
      } else {
        justCreated = true
        onSaved(res.data) // abre a bolsa criada para fotos e outras cores
      }
    } catch (err) {
      notice.show('danger', errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  function statusAction(action: 'publish' | 'unpublish' | 'deactivate') {
    if (!current) return
    const texts = {
      publish: [
        'Publicar bolsa',
        'A bolsa passará a aparecer na loja para todas as clientes.',
        'Publicar',
      ],
      unpublish: [
        'Retirar da loja',
        'A bolsa volta a ser rascunho e deixa de aparecer na loja.',
        'Retirar da loja',
      ],
      deactivate: [
        'Desativar bolsa',
        'A bolsa sai da loja e fica inativa. Nada é apagado: histórico de estoque e fotos são preservados.',
        'Desativar',
      ],
    }[action]
    confirm({
      title: texts[0]!,
      message: (
        <p>
          <strong>{current.name}</strong> — {texts[1]}
        </p>
      ),
      confirmLabel: texts[2]!,
      tone: action === 'publish' ? 'primary' : 'danger',
      action: async () => {
        const r = await request<{ data: AdminProductDetail }>(
          'POST',
          `/v1/admin/products/${current.id}/${action}`,
        )
        setCurrent(r.data)
        notice.show(
          'success',
          action === 'publish' ? 'Bolsa publicada na loja.' : 'Status atualizado.',
        )
      },
    })
  }

  const err = (k: string) => errors[k]
  const status = current ? PRODUCT_STATUS[current.status]! : null
  const disabled = !canWrite || saving

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={product ? product.name : 'Nova bolsa'}
        description={
          product
            ? `Criada em ${dateTime(product.createdAt)} · atualizada em ${dateTime(current?.updatedAt ?? product.updatedAt)}`
            : 'Ela será salva como rascunho. Publique quando fotos e estoque estiverem prontos.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {status && <Badge tone={status.tone}>{status.label}</Badge>}
            <Button variant="secondary" onClick={onDone}>
              Voltar para a lista
            </Button>
          </div>
        }
      />
      {notice.element}
      {confirmEl}
      {!canWrite && (
        <Alert title="Somente leitura">Seu papel permite consultar, mas não alterar bolsas.</Alert>
      )}

      {current && canWrite && (
        <Card title="Publicação">
          <div className="flex flex-wrap items-center gap-3">
            {current.status !== 'active' ? (
              <Button onClick={() => statusAction('publish')}>Publicar na loja</Button>
            ) : (
              <Button variant="secondary" onClick={() => statusAction('unpublish')}>
                Retirar da loja
              </Button>
            )}
            {current.status !== 'inactive' && (
              <Button variant="ghost" onClick={() => statusAction('deactivate')}>
                Desativar
              </Button>
            )}
            {current.status === 'active' && (
              <a
                className="text-sm text-cocoa underline"
                href={`${import.meta.env.VITE_STOREFRONT_URL ?? 'http://localhost:3000'}/bolsas/${current.slug}`}
                target="_blank"
                rel="noreferrer"
              >
                Ver na loja
              </a>
            )}
            {current.images.length === 0 && (
              <span className="text-xs text-warning">
                Dica: adicione ao menos uma foto antes de publicar.
              </span>
            )}
          </div>
        </Card>
      )}

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
        <Card title="Dados da bolsa">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="p-name" label="Nome *" {...(err('name') ? { error: err('name') } : {})}>
              <Input
                id="p-name"
                value={form.name}
                disabled={disabled}
                aria-invalid={Boolean(err('name'))}
                onChange={(e) => {
                  set('name', e.target.value)
                  if (!slugTouched) set('slug', slugify(e.target.value))
                }}
              />
            </Field>
            <Field
              id="p-slug"
              label="Endereço na loja (slug) *"
              hint={`/bolsas/${form.slug || '…'}`}
              {...(err('slug') ? { error: err('slug') } : {})}
            >
              <Input
                id="p-slug"
                value={form.slug}
                disabled={disabled}
                aria-invalid={Boolean(err('slug'))}
                onChange={(e) => {
                  setSlugTouched(true)
                  set('slug', e.target.value)
                }}
              />
            </Field>
            <Field
              id="p-price"
              label="Preço de venda (R$) *"
              hint="Ex.: 259,90"
              {...(err('priceCents') ? { error: err('priceCents') } : {})}
            >
              <Input
                id="p-price"
                inputMode="decimal"
                value={form.price}
                disabled={disabled}
                aria-invalid={Boolean(err('priceCents'))}
                onChange={(e) => set('price', e.target.value)}
              />
            </Field>
            <Field
              id="p-compare"
              label="Preço “de” (opcional, riscado)"
              hint="Precisa ser maior que o preço de venda."
              {...(err('compareAtPriceCents') ? { error: err('compareAtPriceCents') } : {})}
            >
              <Input
                id="p-compare"
                inputMode="decimal"
                value={form.compareAt}
                disabled={disabled}
                aria-invalid={Boolean(err('compareAtPriceCents'))}
                onChange={(e) => set('compareAt', e.target.value)}
              />
            </Field>
            <Field
              id="p-short"
              label="Descrição curta"
              hint="Até 300 caracteres."
              {...(err('shortDescription') ? { error: err('shortDescription') } : {})}
            >
              <Input
                id="p-short"
                value={form.shortDescription}
                disabled={disabled}
                maxLength={300}
                onChange={(e) => set('shortDescription', e.target.value)}
              />
            </Field>
            <Field
              id="p-material"
              label="Material"
              {...(err('material') ? { error: err('material') } : {})}
            >
              <Input
                id="p-material"
                value={form.material}
                disabled={disabled}
                onChange={(e) => set('material', e.target.value)}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field
                id="p-desc"
                label="Descrição completa *"
                {...(err('description') ? { error: err('description') } : {})}
              >
                <Textarea
                  id="p-desc"
                  rows={6}
                  value={form.description}
                  disabled={disabled}
                  aria-invalid={Boolean(err('description'))}
                  onChange={(e) => set('description', e.target.value)}
                />
              </Field>
            </div>
            <Field
              id="p-ref"
              label="Código de referência"
              hint="Opcional. Letras, números e hífen."
              {...(err('referenceCode') ? { error: err('referenceCode') } : {})}
            >
              <Input
                id="p-ref"
                value={form.referenceCode}
                disabled={disabled}
                onChange={(e) => set('referenceCode', e.target.value)}
              />
            </Field>
            <div className="flex items-end">
              <Checkbox
                label="Destacar na página inicial"
                checked={form.isFeatured}
                disabled={disabled}
                onChange={(e) => set('isFeatured', e.target.checked)}
              />
            </div>
          </div>
        </Card>

        <Card title="Coleções">
          {collections.state.status === 'loading' && <Spinner />}
          {collections.state.status === 'error' && (
            <Alert tone="danger" title={collections.state.message} />
          )}
          {collections.state.status === 'ok' &&
            (collections.state.data.length === 0 ? (
              <p className="text-sm text-muted">Nenhuma coleção cadastrada ainda.</p>
            ) : (
              <div className="flex flex-wrap gap-x-6">
                {collections.state.data.map((c) => (
                  <Checkbox
                    key={c.id}
                    label={c.status === 'published' ? c.name : `${c.name} (não publicada)`}
                    checked={form.collectionIds.includes(c.id)}
                    disabled={disabled}
                    onChange={(e) =>
                      set(
                        'collectionIds',
                        e.target.checked
                          ? [...form.collectionIds, c.id]
                          : form.collectionIds.filter((x) => x !== c.id),
                      )
                    }
                  />
                ))}
              </div>
            ))}
        </Card>

        <Card title="SEO (opcional)">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="p-seo-t"
              label="Título para buscadores"
              hint="Até 70 caracteres."
              {...(err('seoTitle') ? { error: err('seoTitle') } : {})}
            >
              <Input
                id="p-seo-t"
                value={form.seoTitle}
                maxLength={70}
                disabled={disabled}
                onChange={(e) => set('seoTitle', e.target.value)}
              />
            </Field>
            <Field
              id="p-seo-d"
              label="Descrição para buscadores"
              hint="Até 170 caracteres."
              {...(err('seoDescription') ? { error: err('seoDescription') } : {})}
            >
              <Input
                id="p-seo-d"
                value={form.seoDescription}
                maxLength={170}
                disabled={disabled}
                onChange={(e) => set('seoDescription', e.target.value)}
              />
            </Field>
          </div>
        </Card>

        {!product && (
          <Card title="Primeira cor (variação)">
            <p className="mb-4 text-sm text-muted">
              Cada cor tem SKU, peso, medidas da embalagem e estoque próprios. Outras cores podem
              ser adicionadas depois de salvar.
            </p>
            <VariantFields
              value={variant}
              onChange={setVariant}
              errors={errors}
              prefix="firstVariant."
              disabled={disabled}
            />
            <div className="mt-4 max-w-xs">
              <Field
                id="p-stock"
                label="Estoque inicial desta cor"
                hint="Gera uma entrada no histórico de estoque."
                {...(err('initialStock') ? { error: err('initialStock') } : {})}
              >
                <Input
                  id="p-stock"
                  inputMode="numeric"
                  value={initialStock}
                  disabled={disabled}
                  onChange={(e) => setInitialStock(e.target.value)}
                />
              </Field>
            </div>
          </Card>
        )}

        {canWrite && (
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando…' : product ? 'Salvar alterações' : 'Cadastrar bolsa'}
            </Button>
            <Button variant="secondary" onClick={onDone} disabled={saving}>
              Cancelar
            </Button>
          </div>
        )}
      </form>

      {current && (
        <>
          <VariantsSection product={current} onChange={setCurrent} canWrite={canWrite} />
          <ImagesManager product={current} onChange={setCurrent} canWrite={canWrite} />
        </>
      )}
    </div>
  )
}
