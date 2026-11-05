import {
  adminCampaignCreateSchema,
  adminCampaignUpdateSchema,
  slugify,
  type AdminCampaign,
} from '@dona-linna/shared'
import { useState } from 'react'
import { useAuth } from '../../auth/context'
import { Modal } from '../../components/overlay'
import { useConfirm, useNotice } from '../../components/overlay-hooks'
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Spinner,
  Textarea,
} from '../../components/ui'
import { request } from '../../lib/api'
import {
  BANNER_STATUS_LABEL,
  CAMPAIGN_STATUS_LABEL,
  PHASE_LABEL,
  STOREFRONT_URL,
  TZ_HINT,
  isoToLocal,
  localToIso,
  periodLabel,
  periodPhase,
} from '../../lib/commercial'
import { dateTime } from '../../lib/format'
import { fieldErrors } from '../../lib/forms'
import { errorMessage, useLoad } from '../../lib/useLoad'
import { CollectionPicker, ProductPicker } from './pickers'

const StatusBadge = ({ status }: { status: string }) => {
  const s = CAMPAIGN_STATUS_LABEL[status]!
  return <Badge tone={s.tone}>{s.label}</Badge>
}

function PhaseBadge({ c }: { c: AdminCampaign }) {
  if (c.live) return <Badge tone="success">Na loja agora</Badge>
  if (c.status !== 'active') return null
  const p = PHASE_LABEL[periodPhase(c.startsAt, c.endsAt)]
  return <Badge tone={p.tone}>{p.label}</Badge>
}

export function CampaignsPage({ onOpen }: { onOpen: (id: string) => void }) {
  const { can } = useAuth()
  const canWrite = can('marketing:write')
  const { state } = useLoad<AdminCampaign[]>('/v1/admin/campaigns')
  const [creating, setCreating] = useState(false)
  const [q, setQ] = useState('')
  const term = q.trim().toLowerCase()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Campanhas"
        description="Agrupam bolsas, coleções e banners por um período. Não alteram preços nem criam descontos."
        actions={
          canWrite ? (
            <Button onClick={() => setCreating(true)}>Nova campanha</Button>
          ) : (
            <Badge>Somente leitura</Badge>
          )
        }
      />
      <div className="max-w-sm">
        <Field id="cf-q" label="Buscar">
          <Input
            id="cf-q"
            type="search"
            value={q}
            placeholder="Nome ou endereço"
            onChange={(e) => setQ(e.target.value)}
          />
        </Field>
      </div>
      {state.status === 'loading' && <Spinner label="Carregando campanhas…" />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <DataTable<AdminCampaign>
          rows={state.data.filter(
            (c) => !term || c.name.toLowerCase().includes(term) || c.slug.includes(term),
          )}
          rowKey={(c) => c.id}
          empty={
            <EmptyState
              title="Nenhuma campanha"
              description="Campanhas são opcionais. Nada é mostrado na loja sem uma campanha ativa."
              {...(canWrite
                ? { action: <Button onClick={() => setCreating(true)}>Criar campanha</Button> }
                : {})}
            />
          }
          columns={[
            {
              key: 'name',
              header: 'Campanha',
              render: (c) => (
                <button
                  type="button"
                  className="text-left font-medium text-ink hover:underline"
                  onClick={() => onOpen(c.id)}
                >
                  {c.name}
                  <span className="block text-xs font-normal text-muted">/campanhas/{c.slug}</span>
                </button>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (c) => (
                <span className="flex flex-wrap gap-1">
                  <StatusBadge status={c.status} />
                  <PhaseBadge c={c} />
                </span>
              ),
            },
            {
              key: 'period',
              header: 'Período',
              render: (c) => (
                <span className="text-xs text-muted">{periodLabel(c.startsAt, c.endsAt)}</span>
              ),
            },
            {
              key: 'items',
              header: 'Itens',
              render: (c) => (
                <span className="text-xs text-muted">
                  {c.products.length} bolsa(s) · {c.collections.length} coleção(ões) ·{' '}
                  {c.banners.length} banner(s)
                </span>
              ),
            },
          ]}
        />
      )}
      {creating && (
        <CreateCampaignModal onClose={() => setCreating(false)} onCreated={(c) => onOpen(c.id)} />
      )}
    </div>
  )
}

function CreateCampaignModal({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (c: AdminCampaign) => void
}) {
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [touched, setTouched] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function save() {
    const parsed = adminCampaignCreateSchema.safeParse({ name, slug, title: name })
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setSaving(true)
    try {
      const r = await request<{ data: AdminCampaign }>('POST', '/v1/admin/campaigns', parsed.data)
      onCreated(r.data)
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return (
    <Modal
      title="Nova campanha"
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
        <Field id="nc-name" label="Nome *" {...(errors.name ? { error: errors.name } : {})}>
          <Input
            id="nc-name"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (!touched) setSlug(slugify(e.target.value))
            }}
          />
        </Field>
        <Field
          id="nc-slug"
          label="Endereço (slug) *"
          hint={`/campanhas/${slug || '…'}`}
          {...(errors.slug ? { error: errors.slug } : {})}
        >
          <Input
            id="nc-slug"
            value={slug}
            onChange={(e) => {
              setTouched(true)
              setSlug(e.target.value)
            }}
          />
        </Field>
      </div>
    </Modal>
  )
}

export function CampaignEditor({ id, onDone }: { id: string; onDone: () => void }) {
  const { state } = useLoad<AdminCampaign>(`/v1/admin/campaigns/${id}`)
  if (state.status === 'loading') return <Spinner label="Carregando campanha…" />
  if (state.status === 'error')
    return (
      <div className="flex flex-col items-start gap-4">
        <Alert tone="danger" title={state.message} />
        <Button variant="secondary" onClick={onDone}>
          Voltar
        </Button>
      </div>
    )
  return <CampaignForm initial={state.data} onDone={onDone} />
}

const formOf = (c: AdminCampaign) => ({
  name: c.name,
  slug: c.slug,
  title: c.title,
  description: c.description ?? '',
  startsAt: isoToLocal(c.startsAt),
  endsAt: isoToLocal(c.endsAt),
  products: c.products,
  collections: c.collections,
})

function CampaignForm({ initial, onDone }: { initial: AdminCampaign; onDone: () => void }) {
  const { can } = useAuth()
  const [c, setC] = useState(initial)
  const archived = c.status === 'archived'
  const canWrite = can('marketing:write') && !archived
  const [form, setForm] = useState(() => formOf(initial))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const notice = useNotice()
  const { confirm, element: confirmEl } = useConfirm()
  const disabled = !canWrite || saving
  const dirty = JSON.stringify(form) !== JSON.stringify(formOf(c))

  async function save() {
    let startsAt: string | null
    let endsAt: string | null
    try {
      startsAt = localToIso(form.startsAt)
      endsAt = localToIso(form.endsAt)
    } catch {
      return setErrors({ startsAt: 'Data/hora inválida' })
    }
    const parsed = adminCampaignUpdateSchema.safeParse({
      name: form.name,
      slug: form.slug,
      title: form.title,
      description: form.description.trim() ? form.description : null,
      startsAt,
      endsAt,
      productIds: form.products.map((p) => p.id),
      collectionIds: form.collections.map((p) => p.id),
    })
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    setSaving(true)
    try {
      const r = await request<{ data: AdminCampaign }>(
        'PATCH',
        `/v1/admin/campaigns/${c.id}`,
        parsed.data,
      )
      setC(r.data)
      setForm(formOf(r.data))
      notice.show('success', 'Campanha salva.')
    } catch (err) {
      notice.show('danger', errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  function status(action: 'activate' | 'deactivate' | 'archive') {
    const t = {
      activate: [
        'Ativar campanha',
        'A página da campanha e os banners vinculados passam a aparecer na loja durante o período.',
        'Ativar',
      ],
      deactivate: [
        'Desativar campanha',
        'A página da campanha e os banners vinculados saem da loja. Nada é apagado.',
        'Desativar',
      ],
      archive: [
        'Arquivar campanha',
        'A campanha sai da loja e fica guardada, sem edição. O histórico é preservado.',
        'Arquivar',
      ],
    }[action]
    confirm({
      title: t[0]!,
      message: <p>{t[1]}</p>,
      confirmLabel: t[2]!,
      tone: action === 'activate' ? 'primary' : 'danger',
      action: async () => {
        const r = await request<{ data: AdminCampaign }>(
          'POST',
          `/v1/admin/campaigns/${c.id}/${action}`,
        )
        setC(r.data)
        setForm(formOf(r.data))
        notice.show('success', 'Status atualizado.')
      },
    })
  }

  const set = (k: 'name' | 'slug' | 'title' | 'description' | 'startsAt' | 'endsAt', v: string) =>
    setForm((f) => ({ ...f, [k]: v }))
  const e = (k: string) => (errors[k] ? { error: errors[k]! } : {})

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={c.name}
        description={`Criada em ${dateTime(c.createdAt)} · atualizada em ${dateTime(c.updatedAt)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={c.status} />
            <PhaseBadge c={c} />
            <Button variant="secondary" onClick={onDone}>
              Voltar para campanhas
            </Button>
          </div>
        }
      />
      {notice.element}
      {confirmEl}
      {archived && <Alert tone="warning" title="Campanha arquivada: somente leitura." />}
      <Card title="Situação">
        <div className="flex flex-col gap-3 text-sm">
          <p>
            Período: <strong>{periodLabel(c.startsAt, c.endsAt)}</strong> ({TZ_HINT})
          </p>
          {c.live ? (
            <p>
              Visível em{' '}
              <a
                className="text-cocoa underline"
                href={`${STOREFRONT_URL}/campanhas/${c.slug}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                /campanhas/{c.slug}
              </a>
              .
            </p>
          ) : (
            <p className="text-muted">
              Fora da loja: a página pública só existe com a campanha ativa e dentro do período.
            </p>
          )}
          {canWrite && (
            <div className="flex flex-wrap gap-3">
              {dirty && (
                <p className="w-full text-muted">Salve as alterações antes de mudar o status.</p>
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
          )}
        </div>
      </Card>
      <Card title="Dados">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="ca-name" label="Nome interno *" {...e('name')}>
            <Input
              id="ca-name"
              value={form.name}
              disabled={disabled}
              onChange={(ev) => set('name', ev.target.value)}
            />
          </Field>
          <Field
            id="ca-slug"
            label="Endereço (slug) *"
            hint={`/campanhas/${form.slug}`}
            {...e('slug')}
          >
            <Input
              id="ca-slug"
              value={form.slug}
              disabled={disabled}
              onChange={(ev) => set('slug', ev.target.value)}
            />
          </Field>
          <Field id="ca-title" label="Título público *" {...e('title')}>
            <Input
              id="ca-title"
              value={form.title}
              maxLength={120}
              disabled={disabled}
              onChange={(ev) => set('title', ev.target.value)}
            />
          </Field>
          <div />
          <Field
            id="ca-start"
            label="Início"
            hint={`${TZ_HINT}. Vazio: ao ativar.`}
            {...e('startsAt')}
          >
            <Input
              id="ca-start"
              type="datetime-local"
              value={form.startsAt}
              disabled={disabled}
              onChange={(ev) => set('startsAt', ev.target.value)}
            />
          </Field>
          <Field
            id="ca-end"
            label="Término"
            hint={`${TZ_HINT}. Vazio: sem prazo.`}
            {...e('endsAt')}
          >
            <Input
              id="ca-end"
              type="datetime-local"
              value={form.endsAt}
              disabled={disabled}
              onChange={(ev) => set('endsAt', ev.target.value)}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field
              id="ca-desc"
              label="Descrição pública"
              hint="Texto simples. Não informe descontos, percentuais ou prazos que não existam."
              {...e('description')}
            >
              <Textarea
                id="ca-desc"
                value={form.description}
                disabled={disabled}
                onChange={(ev) => set('description', ev.target.value)}
              />
            </Field>
          </div>
        </div>
      </Card>
      <Card title="Associações">
        <div className="grid gap-6 lg:grid-cols-2">
          <ProductPicker
            selected={form.products}
            disabled={disabled}
            onChange={(_ids, items) =>
              setForm((f) => ({
                ...f,
                products: items.map((i) => ({
                  id: i.id,
                  name: i.name,
                  status: i.status,
                  slug: (i as { slug?: string }).slug ?? '',
                })),
              }))
            }
          />
          <CollectionPicker
            selected={form.collections}
            disabled={disabled}
            onChange={(_ids, items) =>
              setForm((f) => ({
                ...f,
                collections: items.map((i) => ({
                  id: i.id,
                  name: i.name,
                  status: i.status,
                  slug: (i as { slug?: string }).slug ?? '',
                })),
              }))
            }
          />
        </div>
        <div className="mt-6 flex flex-col gap-2">
          <p className="text-xs font-medium text-ink">Banners vinculados ({c.banners.length})</p>
          {c.banners.length === 0 ? (
            <p className="text-sm text-muted">
              Nenhum. Vincule pelo campo “Campanha” no editor do banner.
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {c.banners.map((b) => (
                <li key={b.id} className="flex items-center gap-2 text-sm">
                  <a className="text-cocoa underline" href={`#/banners/${b.id}`}>
                    {b.internalName}
                  </a>
                  <Badge tone={BANNER_STATUS_LABEL[b.status]!.tone}>
                    {BANNER_STATUS_LABEL[b.status]!.label}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
        {canWrite && (
          <div className="mt-6">
            <Button onClick={save} disabled={saving || !dirty}>
              {saving ? 'Salvando…' : 'Salvar alterações'}
            </Button>
          </div>
        )}
      </Card>
    </div>
  )
}
