import {
  adminCollectionCreateSchema,
  adminCollectionUpdateSchema,
  slugify,
  type AdminCollection,
  type AdminCollectionDetail,
  type AdminProductListItem,
} from '@dona-linna/shared'
import { useId, useState } from 'react'
import { useAuth } from '../../auth/context'
import { Modal } from '../../components/overlay'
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
  Spinner,
  Textarea,
} from '../../components/ui'
import { request } from '../../lib/api'
import { COLLECTION_STATUS, PRODUCT_STATUS, dateTime } from '../../lib/format'
import { fieldErrors } from '../../lib/forms'
import { errorMessage, useLoad } from '../../lib/useLoad'
import { UPLOAD_RULES, precheck } from '../../lib/upload'

const StatusBadge = ({ status }: { status: string }) => {
  const s = COLLECTION_STATUS[status]!
  return <Badge tone={s.tone}>{s.label}</Badge>
}

export function CollectionsPage({ onOpen }: { onOpen: (id: string) => void }) {
  const { can } = useAuth()
  const canWrite = can('catalog:write')
  const { state, reload } = useLoad<AdminCollection[]>('/v1/admin/collections')
  const [creating, setCreating] = useState(false)
  const notice = useNotice()

  async function move(list: AdminCollection[], index: number, delta: number) {
    const ids = list.map((c) => c.id)
    const [item] = ids.splice(index, 1)
    ids.splice(index + delta, 0, item!)
    try {
      await request('PUT', '/v1/admin/collections/order', { collectionIds: ids })
      reload()
    } catch (err) {
      notice.show('danger', errorMessage(err))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Coleções"
        description="Agrupe bolsas por tema. Só coleções publicadas aparecem na loja."
        actions={
          canWrite ? (
            <Button onClick={() => setCreating(true)}>Nova coleção</Button>
          ) : (
            <Badge>Somente leitura</Badge>
          )
        }
      />
      {notice.element}
      {state.status === 'loading' && <Spinner label="Carregando coleções…" />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <DataTable<AdminCollection>
          rows={state.data}
          rowKey={(c) => c.id}
          empty={
            <EmptyState
              title="Nenhuma coleção"
              description="Crie coleções como “Inverno” ou “Festa” para organizar a vitrine."
              {...(canWrite
                ? { action: <Button onClick={() => setCreating(true)}>Criar coleção</Button> }
                : {})}
            />
          }
          columns={[
            {
              key: 'name',
              header: 'Coleção',
              render: (c) => (
                <button
                  type="button"
                  className="text-left font-medium text-ink hover:underline"
                  onClick={() => onOpen(c.id)}
                >
                  {c.name}
                  <span className="block text-xs font-normal text-muted">/colecoes/{c.slug}</span>
                </button>
              ),
            },
            { key: 'count', header: 'Bolsas', align: 'right', render: (c) => c.productCount },
            { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
            { key: 'updated', header: 'Atualizada', render: (c) => dateTime(c.updatedAt) },
            ...(canWrite
              ? [
                  {
                    key: 'order',
                    header: 'Ordem',
                    render: (c: AdminCollection) => {
                      const i = state.data.indexOf(c)
                      return (
                        <span className="flex gap-1">
                          <Button
                            variant="ghost"
                            disabled={i === 0}
                            aria-label={`Subir ${c.name}`}
                            onClick={() => move(state.data, i, -1)}
                          >
                            ↑
                          </Button>
                          <Button
                            variant="ghost"
                            disabled={i === state.data.length - 1}
                            aria-label={`Descer ${c.name}`}
                            onClick={() => move(state.data, i, 1)}
                          >
                            ↓
                          </Button>
                        </span>
                      )
                    },
                  },
                ]
              : []),
          ]}
        />
      )}
      {creating && (
        <CreateCollectionModal onClose={() => setCreating(false)} onCreated={(c) => onOpen(c.id)} />
      )}
    </div>
  )
}

function CreateCollectionModal({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (c: AdminCollectionDetail) => void
}) {
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [touched, setTouched] = useState(false)
  const [description, setDescription] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function save() {
    const parsed = adminCollectionCreateSchema.safeParse({
      name,
      slug,
      ...(description.trim() ? { description } : {}),
    })
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    setSaving(true)
    try {
      const r = await request<{ data: AdminCollectionDetail }>(
        'POST',
        '/v1/admin/collections',
        parsed.data,
      )
      onCreated(r.data)
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return (
    <Modal
      title="Nova coleção"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? 'Criando…' : 'Criar como rascunho'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger" title={error} />}
        <Field id="c-name" label="Nome *" {...(errors.name ? { error: errors.name } : {})}>
          <Input
            id="c-name"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (!touched) setSlug(slugify(e.target.value))
            }}
          />
        </Field>
        <Field
          id="c-slug"
          label="Endereço (slug) *"
          hint={`/colecoes/${slug || '…'}`}
          {...(errors.slug ? { error: errors.slug } : {})}
        >
          <Input
            id="c-slug"
            value={slug}
            onChange={(e) => {
              setTouched(true)
              setSlug(e.target.value)
            }}
          />
        </Field>
        <Field id="c-desc" label="Descrição">
          <Textarea
            id="c-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  )
}

export function CollectionEditor({ id, onDone }: { id: string; onDone: () => void }) {
  const { state } = useLoad<AdminCollectionDetail>(`/v1/admin/collections/${id}`)
  if (state.status === 'loading') return <Spinner label="Carregando coleção…" />
  if (state.status === 'error')
    return (
      <div className="flex flex-col items-start gap-4">
        <Alert tone="danger" title={state.message} />
        <Button variant="secondary" onClick={onDone}>
          Voltar
        </Button>
      </div>
    )
  return <CollectionForm initial={state.data} onDone={onDone} />
}

function CollectionForm({
  initial,
  onDone,
}: {
  initial: AdminCollectionDetail
  onDone: () => void
}) {
  const { can } = useAuth()
  const canWrite = can('catalog:write')
  const [c, setC] = useState(initial)
  const [form, setForm] = useState({
    name: initial.name,
    slug: initial.slug,
    description: initial.description ?? '',
    seoTitle: initial.seoTitle ?? '',
    seoDescription: initial.seoDescription ?? '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const notice = useNotice()
  const { confirm, element: confirmEl } = useConfirm()
  const disabled = !canWrite || saving

  async function save() {
    const nullable = (v: string) => (v.trim() ? v : null)
    const parsed = adminCollectionUpdateSchema.safeParse({
      name: form.name,
      slug: form.slug,
      description: nullable(form.description),
      seoTitle: nullable(form.seoTitle),
      seoDescription: nullable(form.seoDescription),
    })
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    setSaving(true)
    try {
      const r = await request<{ data: AdminCollectionDetail }>(
        'PATCH',
        `/v1/admin/collections/${c.id}`,
        parsed.data,
      )
      setC(r.data)
      notice.show('success', 'Coleção salva.')
    } catch (err) {
      notice.show('danger', errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  function status(action: 'publish' | 'unpublish' | 'archive') {
    const t = {
      publish: [
        'Publicar coleção',
        'A coleção passa a aparecer na loja com as bolsas publicadas dela.',
        'Publicar',
      ],
      unpublish: [
        'Retirar da loja',
        'A coleção volta a ser rascunho e some da loja. As bolsas continuam publicadas.',
        'Retirar',
      ],
      archive: [
        'Arquivar coleção',
        'A coleção sai da loja e fica guardada. Nada é apagado.',
        'Arquivar',
      ],
    }[action]
    confirm({
      title: t[0]!,
      message: <p>{t[1]}</p>,
      confirmLabel: t[2]!,
      tone: action === 'publish' ? 'primary' : 'danger',
      action: async () => {
        const r = await request<{ data: AdminCollectionDetail }>(
          'POST',
          `/v1/admin/collections/${c.id}/${action}`,
        )
        setC(r.data)
        notice.show('success', 'Status atualizado.')
      },
    })
  }

  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }))
  const e = (k: string) => (errors[k] ? { error: errors[k]! } : {})

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={c.name}
        description={`Criada em ${dateTime(c.createdAt)} · atualizada em ${dateTime(c.updatedAt)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={c.status} />
            <Button variant="secondary" onClick={onDone}>
              Voltar para coleções
            </Button>
          </div>
        }
      />
      {notice.element}
      {confirmEl}
      {canWrite && (
        <Card title="Publicação">
          <div className="flex flex-wrap gap-3">
            {c.status !== 'published' ? (
              <Button onClick={() => status('publish')}>Publicar na loja</Button>
            ) : (
              <Button variant="secondary" onClick={() => status('unpublish')}>
                Retirar da loja
              </Button>
            )}
            {c.status !== 'archived' && (
              <Button variant="ghost" onClick={() => status('archive')}>
                Arquivar
              </Button>
            )}
          </div>
        </Card>
      )}
      <Card title="Dados">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="ce-name" label="Nome *" {...e('name')}>
            <Input
              id="ce-name"
              value={form.name}
              disabled={disabled}
              onChange={(ev) => set('name', ev.target.value)}
            />
          </Field>
          <Field
            id="ce-slug"
            label="Endereço (slug) *"
            hint={`/colecoes/${form.slug}`}
            {...e('slug')}
          >
            <Input
              id="ce-slug"
              value={form.slug}
              disabled={disabled}
              onChange={(ev) => set('slug', ev.target.value)}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field id="ce-desc" label="Descrição" {...e('description')}>
              <Textarea
                id="ce-desc"
                value={form.description}
                disabled={disabled}
                onChange={(ev) => set('description', ev.target.value)}
              />
            </Field>
          </div>
          <Field id="ce-seo-t" label="Título para buscadores" {...e('seoTitle')}>
            <Input
              id="ce-seo-t"
              value={form.seoTitle}
              maxLength={70}
              disabled={disabled}
              onChange={(ev) => set('seoTitle', ev.target.value)}
            />
          </Field>
          <Field id="ce-seo-d" label="Descrição para buscadores" {...e('seoDescription')}>
            <Input
              id="ce-seo-d"
              value={form.seoDescription}
              maxLength={170}
              disabled={disabled}
              onChange={(ev) => set('seoDescription', ev.target.value)}
            />
          </Field>
        </div>
        {canWrite && (
          <div className="mt-4">
            <Button onClick={save} disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar alterações'}
            </Button>
          </div>
        )}
      </Card>
      <CoverCard collection={c} canWrite={canWrite} onChange={setC} />
      <CollectionProducts collection={c} canWrite={canWrite} onChange={setC} />
    </div>
  )
}

function CoverCard({
  collection,
  canWrite,
  onChange,
}: {
  collection: AdminCollectionDetail
  canWrite: boolean
  onChange: (c: AdminCollectionDetail) => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [alt, setAlt] = useState(collection.cover?.alt ?? `Coleção ${collection.name}`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputId = useId()
  const { confirm, element } = useConfirm()

  function pick(f: File | undefined) {
    if (preview) URL.revokeObjectURL(preview)
    setError(f ? precheck(f) : null)
    setFile(f ?? null)
    setPreview(f ? URL.createObjectURL(f) : null)
  }

  async function upload() {
    if (!file || !alt.trim()) return setError('Escolha a imagem e descreva-a antes de enviar.')
    setBusy(true)
    setError(null)
    const form = new FormData()
    form.append('alt', alt.trim())
    form.append('file', file, file.name)
    try {
      const r = await request<{ data: AdminCollectionDetail }>(
        'POST',
        `/v1/admin/collections/${collection.id}/cover`,
        form,
      )
      onChange(r.data)
      pick(undefined)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Imagem de capa (opcional)">
      {element}
      <div className="flex flex-col gap-4 sm:flex-row">
        {collection.cover?.url ? (
          <img
            src={collection.cover.url}
            alt={collection.cover.alt}
            className="aspect-video w-full max-w-sm rounded-control object-cover"
          />
        ) : (
          <p className="text-sm text-muted">Sem capa: a loja usa o fundo padrão da marca.</p>
        )}
        {canWrite && (
          <div className="flex flex-1 flex-col gap-3">
            <label htmlFor={inputId} className="text-xs font-medium text-ink">
              {collection.cover ? 'Trocar capa' : 'Enviar capa'}
            </label>
            <input
              id={inputId}
              type="file"
              accept={UPLOAD_RULES.accept}
              onChange={(e) => pick(e.target.files?.[0])}
              className="text-sm"
            />
            {preview && (
              <img
                src={preview}
                alt="Pré-visualização da capa"
                className="aspect-video w-48 rounded-control object-cover"
              />
            )}
            <Field id={`${inputId}-alt`} label="Descrição da imagem *">
              <Input
                id={`${inputId}-alt`}
                value={alt}
                maxLength={250}
                onChange={(e) => setAlt(e.target.value)}
              />
            </Field>
            {error && <Alert tone="danger" title={error} />}
            <div className="flex gap-2">
              <Button onClick={upload} disabled={busy || !file}>
                {busy ? 'Enviando…' : 'Enviar capa'}
              </Button>
              {collection.cover && (
                <Button
                  variant="ghost"
                  onClick={() =>
                    confirm({
                      title: 'Remover capa',
                      message: <p>A coleção ficará sem imagem de capa.</p>,
                      confirmLabel: 'Remover',
                      tone: 'danger',
                      action: async () => {
                        const r = await request<{ data: AdminCollectionDetail }>(
                          'DELETE',
                          `/v1/admin/collections/${collection.id}/cover`,
                        )
                        onChange(r.data)
                      },
                    })
                  }
                >
                  Remover capa
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </Card>
  )
}

function CollectionProducts({
  collection,
  canWrite,
  onChange,
}: {
  collection: AdminCollectionDetail
  canWrite: boolean
  onChange: (c: AdminCollectionDetail) => void
}) {
  const [ids, setIds] = useState(collection.products.map((p) => p.id))
  const [busy, setBusy] = useState(false)
  const notice = useNotice()
  const all = useLoad<AdminProductListItem[], { data: AdminProductListItem[] }>(
    '/v1/admin/products?pageSize=100',
    (r) => r.data,
  )
  const byId = new Map<string, { name: string; status: string }>(
    collection.products.map((p) => [p.id, p]),
  )
  if (all.state.status === 'ok') for (const p of all.state.data) byId.set(p.id, p)
  const dirty = ids.join() !== collection.products.map((p) => p.id).join()

  const move = (i: number, d: number) =>
    setIds((list) => {
      const next = [...list]
      const [x] = next.splice(i, 1)
      next.splice(i + d, 0, x!)
      return next
    })

  async function save() {
    setBusy(true)
    try {
      const r = await request<{ data: AdminCollectionDetail }>(
        'PUT',
        `/v1/admin/collections/${collection.id}/products`,
        { productIds: ids },
      )
      onChange(r.data)
      notice.show('success', 'Bolsas da coleção atualizadas.')
    } catch (err) {
      notice.show('danger', errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title={`Bolsas da coleção (${ids.length})`}>
      <div className="flex flex-col gap-4">
        {notice.element}
        {ids.length === 0 ? (
          <p className="text-sm text-muted">Nenhuma bolsa nesta coleção.</p>
        ) : (
          <ol className="divide-y divide-line rounded-card border border-line">
            {ids.map((pid, i) => {
              const p = byId.get(pid)
              const st = p ? PRODUCT_STATUS[p.status] : null
              return (
                <li
                  key={pid}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                >
                  <span className="flex items-center gap-2">
                    <span className="w-6 text-right text-muted">{i + 1}.</span>
                    {p?.name ?? '…'}
                    {st && <Badge tone={st.tone}>{st.label}</Badge>}
                  </span>
                  {canWrite && (
                    <span className="flex gap-1">
                      <Button
                        variant="ghost"
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                        aria-label="Subir"
                      >
                        ↑
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={i === ids.length - 1}
                        onClick={() => move(i, 1)}
                        aria-label="Descer"
                      >
                        ↓
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => setIds((l) => l.filter((x) => x !== pid))}
                      >
                        Tirar
                      </Button>
                    </span>
                  )}
                </li>
              )
            })}
          </ol>
        )}
        {canWrite && all.state.status === 'ok' && (
          <details>
            <summary className="cursor-pointer text-sm text-cocoa">Adicionar bolsas</summary>
            <div className="mt-2 flex flex-wrap gap-x-6">
              {all.state.data
                .filter((p) => !ids.includes(p.id))
                .map((p) => (
                  <Checkbox
                    key={p.id}
                    label={p.name}
                    checked={false}
                    onChange={() => setIds((l) => [...l, p.id])}
                  />
                ))}
            </div>
          </details>
        )}
        {canWrite && (
          <div>
            <Button onClick={save} disabled={busy || !dirty}>
              {busy ? 'Salvando…' : 'Salvar bolsas da coleção'}
            </Button>
          </div>
        )}
      </div>
    </Card>
  )
}
