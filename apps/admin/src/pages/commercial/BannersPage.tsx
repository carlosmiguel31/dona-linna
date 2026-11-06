import {
  BANNER_PLACEMENTS,
  BANNER_PLACEMENT_LABEL,
  adminBannerCreateSchema,
  adminBannerUpdateSchema,
  isSafeHref,
  type AdminBanner,
  type AdminCampaign,
  type BannerImageSlot,
  type BannerPlacement,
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
  Select,
  Spinner,
} from '../../components/ui'
import { request } from '../../lib/api'
import {
  BANNER_STATUS_LABEL,
  PHASE_LABEL,
  TZ_HINT,
  isoToLocal,
  localToIso,
  periodLabel,
  periodPhase,
} from '../../lib/commercial'
import { dateTime } from '../../lib/format'
import { fieldErrors } from '../../lib/forms'
import { ImageFilePicker } from '../../components/ImageFilePicker'
import { releasePicked, type PickedImage } from '../../lib/image-pick'
import { errorMessage, useLoad } from '../../lib/useLoad'

const StatusBadge = ({ status }: { status: string }) => {
  const s = BANNER_STATUS_LABEL[status]!
  return <Badge tone={s.tone}>{s.label}</Badge>
}

/** "Na loja agora" só quando publicado e vigente (mesma regra da API pública). */
function LiveBadge({ banner }: { banner: AdminBanner }) {
  if (banner.status !== 'published') return null
  if (banner.live) return <Badge tone="success">Na loja agora</Badge>
  const phase = periodPhase(banner.startsAt, banner.endsAt)
  return <Badge tone={PHASE_LABEL[phase].tone}>{PHASE_LABEL[phase].label}</Badge>
}

export function BannersPage({ onOpen }: { onOpen: (id: string) => void }) {
  const { can } = useAuth()
  const canWrite = can('marketing:write')
  const [placement, setPlacement] = useState<'' | BannerPlacement>('')
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const notice = useNotice()
  const params = new URLSearchParams({
    ...(placement ? { placement } : {}),
    ...(status ? { status } : {}),
    ...(q.trim() ? { q: q.trim() } : {}),
  })
  const { state, reload } = useLoad<AdminBanner[]>(`/v1/admin/banners?${params}`)

  /** Reordena dentro da mesma posição (a API recusa misturar posições). */
  async function move(list: AdminBanner[], banner: AdminBanner, delta: number) {
    const same = list.filter((b) => b.placement === banner.placement)
    const ids = same.map((b) => b.id)
    const i = ids.indexOf(banner.id)
    const [item] = ids.splice(i, 1)
    ids.splice(i + delta, 0, item!)
    try {
      await request('PUT', '/v1/admin/banners/order', { bannerIds: ids })
      reload()
    } catch (err) {
      notice.show('danger', errorMessage(err))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Banners"
        description="Destaques da home. Só banners publicados, com imagem e dentro do período aparecem na loja."
        actions={
          canWrite ? (
            <Button onClick={() => setCreating(true)}>Novo banner</Button>
          ) : (
            <Badge>Somente leitura</Badge>
          )
        }
      />
      {notice.element}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="bf-q" label="Buscar">
          <Input
            id="bf-q"
            type="search"
            value={q}
            placeholder="Nome interno ou título"
            onChange={(e) => setQ(e.target.value)}
          />
        </Field>
        <Field id="bf-place" label="Posição">
          <Select
            id="bf-place"
            value={placement}
            onChange={(e) => setPlacement(e.target.value as '' | BannerPlacement)}
          >
            <option value="">Todas</option>
            {BANNER_PLACEMENTS.map((p) => (
              <option key={p} value={p}>
                {BANNER_PLACEMENT_LABEL[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="bf-status" label="Status">
          <Select id="bf-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Rascunhos e publicados</option>
            <option value="draft">Rascunho</option>
            <option value="published">Publicado</option>
            <option value="archived">Arquivado</option>
          </Select>
        </Field>
      </div>
      {state.status === 'loading' && <Spinner label="Carregando banners…" />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <DataTable<AdminBanner>
          rows={state.data}
          rowKey={(b) => b.id}
          empty={
            <EmptyState
              title="Nenhum banner"
              description="Sem banners, a home mostra o destaque padrão com as bolsas do catálogo."
              {...(canWrite
                ? { action: <Button onClick={() => setCreating(true)}>Criar banner</Button> }
                : {})}
            />
          }
          columns={[
            {
              key: 'img',
              header: 'Imagem',
              render: (b) =>
                b.desktopImage?.url ? (
                  <img
                    src={b.desktopImage.url}
                    alt=""
                    className="h-10 w-20 rounded-control object-cover"
                  />
                ) : (
                  <span className="text-xs text-muted">Sem imagem</span>
                ),
            },
            {
              key: 'name',
              header: 'Banner',
              render: (b) => (
                <button
                  type="button"
                  className="text-left font-medium text-ink hover:underline"
                  onClick={() => onOpen(b.id)}
                >
                  {b.internalName}
                  <span className="block text-xs font-normal text-muted">
                    {BANNER_PLACEMENT_LABEL[b.placement]}
                  </span>
                </button>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (b) => (
                <span className="flex flex-wrap gap-1">
                  <StatusBadge status={b.status} />
                  <LiveBadge banner={b} />
                </span>
              ),
            },
            {
              key: 'period',
              header: 'Período',
              render: (b) => (
                <span className="text-xs text-muted">{periodLabel(b.startsAt, b.endsAt)}</span>
              ),
            },
            { key: 'prio', header: 'Prioridade', align: 'right', render: (b) => b.priority },
            ...(canWrite
              ? [
                  {
                    key: 'order',
                    header: 'Ordem',
                    render: (b: AdminBanner) => {
                      const same = state.data.filter((x) => x.placement === b.placement)
                      const i = same.indexOf(b)
                      return (
                        <span className="flex gap-1">
                          <Button
                            variant="ghost"
                            disabled={i === 0 || b.status === 'archived'}
                            aria-label={`Subir ${b.internalName}`}
                            onClick={() => move(state.data, b, -1)}
                          >
                            ↑
                          </Button>
                          <Button
                            variant="ghost"
                            disabled={i === same.length - 1 || b.status === 'archived'}
                            aria-label={`Descer ${b.internalName}`}
                            onClick={() => move(state.data, b, 1)}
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
        <CreateBannerModal onClose={() => setCreating(false)} onCreated={(b) => onOpen(b.id)} />
      )}
    </div>
  )
}

function CreateBannerModal({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (b: AdminBanner) => void
}) {
  const [internalName, setName] = useState('')
  const [placement, setPlacement] = useState<BannerPlacement>('home_hero')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function save() {
    const parsed = adminBannerCreateSchema.safeParse({ internalName, placement })
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setSaving(true)
    try {
      const r = await request<{ data: AdminBanner }>('POST', '/v1/admin/banners', parsed.data)
      onCreated(r.data)
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return (
    <Modal
      title="Novo banner"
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
        <Field
          id="nb-name"
          label="Nome interno *"
          hint="Só a equipe vê. Ex.: “Home — coleção de inverno”."
          {...(errors.internalName ? { error: errors.internalName } : {})}
        >
          <Input id="nb-name" value={internalName} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field id="nb-place" label="Posição">
          <Select
            id="nb-place"
            value={placement}
            onChange={(e) => setPlacement(e.target.value as BannerPlacement)}
          >
            {BANNER_PLACEMENTS.map((p) => (
              <option key={p} value={p}>
                {BANNER_PLACEMENT_LABEL[p]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Modal>
  )
}

export function BannerEditor({ id, onDone }: { id: string; onDone: () => void }) {
  const { state } = useLoad<AdminBanner>(`/v1/admin/banners/${id}`)
  if (state.status === 'loading') return <Spinner label="Carregando banner…" />
  if (state.status === 'error')
    return (
      <div className="flex flex-col items-start gap-4">
        <Alert tone="danger" title={state.message} />
        <Button variant="secondary" onClick={onDone}>
          Voltar
        </Button>
      </div>
    )
  return <BannerForm initial={state.data} onDone={onDone} />
}

const formOf = (b: AdminBanner) => ({
  internalName: b.internalName,
  title: b.title ?? '',
  subtitle: b.subtitle ?? '',
  ctaLabel: b.ctaLabel ?? '',
  ctaHref: b.ctaHref ?? '',
  imageAlt: b.imageAlt ?? '',
  placement: b.placement,
  priority: String(b.priority),
  startsAt: isoToLocal(b.startsAt),
  endsAt: isoToLocal(b.endsAt),
  campaignId: b.campaign?.id ?? '',
})

function BannerForm({ initial, onDone }: { initial: AdminBanner; onDone: () => void }) {
  const { can } = useAuth()
  const [b, setB] = useState(initial)
  const archived = b.status === 'archived'
  const canWrite = can('marketing:write') && !archived
  const [form, setForm] = useState(() => formOf(initial))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const notice = useNotice()
  const { confirm, element: confirmEl } = useConfirm()
  const campaigns = useLoad<AdminCampaign[]>(can('marketing:read') ? '/v1/admin/campaigns' : null)
  const disabled = !canWrite || saving
  const dirty = JSON.stringify(form) !== JSON.stringify(formOf(b))

  async function save() {
    const nullable = (v: string) => (v.trim() ? v : null)
    let startsAt: string | null
    let endsAt: string | null
    try {
      startsAt = localToIso(form.startsAt)
      endsAt = localToIso(form.endsAt)
    } catch {
      return setErrors({ startsAt: 'Data/hora inválida' })
    }
    const parsed = adminBannerUpdateSchema.safeParse({
      internalName: form.internalName,
      title: nullable(form.title),
      subtitle: nullable(form.subtitle),
      ctaLabel: nullable(form.ctaLabel),
      ctaHref: nullable(form.ctaHref),
      imageAlt: nullable(form.imageAlt),
      placement: form.placement,
      priority: Number(form.priority),
      startsAt,
      endsAt,
      campaignId: form.campaignId || null,
    })
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    setSaving(true)
    try {
      const r = await request<{ data: AdminBanner }>(
        'PATCH',
        `/v1/admin/banners/${b.id}`,
        parsed.data,
      )
      setB(r.data)
      setForm(formOf(r.data))
      notice.show(
        'success',
        r.data.status === 'published'
          ? 'Banner salvo. A loja é avisada e atualiza em instantes.'
          : 'Banner salvo.',
      )
    } catch (err) {
      notice.show('danger', errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  function status(action: 'publish' | 'unpublish' | 'archive') {
    const t = {
      publish: [
        'Publicar banner',
        'O banner passa a aparecer na home dentro do período definido.',
        'Publicar',
      ],
      unpublish: ['Retirar da loja', 'O banner volta a ser rascunho e sai da home.', 'Retirar'],
      archive: [
        'Arquivar banner',
        'O banner sai da loja e fica guardado, sem edição. Nada é apagado.',
        'Arquivar',
      ],
    }[action]
    confirm({
      title: t[0]!,
      message: <p>{t[1]}</p>,
      confirmLabel: t[2]!,
      tone: action === 'publish' ? 'primary' : 'danger',
      action: async () => {
        const r = await request<{ data: AdminBanner }>(
          'POST',
          `/v1/admin/banners/${b.id}/${action}`,
        )
        setB(r.data)
        setForm(formOf(r.data))
        notice.show('success', 'Status atualizado.')
      },
    })
  }

  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }))
  const e = (k: string) => (errors[k] ? { error: errors[k]! } : {})
  const blockers = [
    !b.desktopImage && 'imagem principal (desktop)',
    !b.imageAlt && 'texto alternativo',
  ].filter(Boolean)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={b.internalName}
        description={`Criado em ${dateTime(b.createdAt)} · atualizado em ${dateTime(b.updatedAt)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={b.status} />
            <LiveBadge banner={b} />
            <Button variant="secondary" onClick={onDone}>
              Voltar para banners
            </Button>
          </div>
        }
      />
      {notice.element}
      {confirmEl}
      {archived && <Alert tone="warning" title="Banner arquivado: somente leitura." />}
      {canWrite && (
        <Card title="Publicação">
          <div className="flex flex-col gap-3">
            {b.status !== 'published' && blockers.length > 0 && (
              <p className="text-sm text-muted">Para publicar, falta: {blockers.join(' e ')}.</p>
            )}
            {dirty && (
              <p className="text-sm text-muted">Salve as alterações antes de mudar o status.</p>
            )}
            <div className="flex flex-wrap gap-3">
              {b.status !== 'published' ? (
                <Button onClick={() => status('publish')} disabled={blockers.length > 0 || dirty}>
                  Publicar na loja
                </Button>
              ) : (
                <Button variant="secondary" onClick={() => status('unpublish')} disabled={dirty}>
                  Retirar da loja
                </Button>
              )}
              <Button variant="ghost" onClick={() => status('archive')} disabled={dirty}>
                Arquivar
              </Button>
            </div>
          </div>
        </Card>
      )}
      <Card title="Pré-visualização">
        <BannerPreview
          banner={{
            title: form.title || null,
            subtitle: form.subtitle || null,
            ctaLabel: form.ctaLabel || null,
            ctaHref: form.ctaHref || null,
            imageAlt: form.imageAlt,
            desktop: b.desktopImage?.url ?? null,
            mobile: b.mobileImage?.url ?? null,
          }}
        />
      </Card>
      <Card title="Conteúdo">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="be-name" label="Nome interno *" {...e('internalName')}>
            <Input
              id="be-name"
              value={form.internalName}
              disabled={disabled}
              onChange={(ev) => set('internalName', ev.target.value)}
            />
          </Field>
          <Field id="be-place" label="Posição" {...e('placement')}>
            <Select
              id="be-place"
              value={form.placement}
              disabled={disabled}
              onChange={(ev) => set('placement', ev.target.value)}
            >
              {BANNER_PLACEMENTS.map((p) => (
                <option key={p} value={p}>
                  {BANNER_PLACEMENT_LABEL[p]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="be-title" label="Título" hint="Opcional. Texto simples." {...e('title')}>
            <Input
              id="be-title"
              value={form.title}
              maxLength={120}
              disabled={disabled}
              onChange={(ev) => set('title', ev.target.value)}
            />
          </Field>
          <Field id="be-sub" label="Subtítulo" {...e('subtitle')}>
            <Input
              id="be-sub"
              value={form.subtitle}
              maxLength={240}
              disabled={disabled}
              onChange={(ev) => set('subtitle', ev.target.value)}
            />
          </Field>
          <Field id="be-cta" label="Texto do botão" {...e('ctaLabel')}>
            <Input
              id="be-cta"
              value={form.ctaLabel}
              maxLength={40}
              disabled={disabled}
              onChange={(ev) => set('ctaLabel', ev.target.value)}
            />
          </Field>
          <Field
            id="be-href"
            label="Destino do botão"
            hint="Caminho da loja (ex.: /colecoes/inverno) ou endereço https://"
            {...e('ctaHref')}
          >
            <Input
              id="be-href"
              value={form.ctaHref}
              maxLength={500}
              disabled={disabled}
              aria-invalid={form.ctaHref !== '' && !isSafeHref(form.ctaHref)}
              onChange={(ev) => set('ctaHref', ev.target.value)}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field
              id="be-alt"
              label="Texto alternativo da imagem *"
              hint="Descreva a imagem para quem usa leitor de tela. Obrigatório para publicar."
              {...e('imageAlt')}
            >
              <Input
                id="be-alt"
                value={form.imageAlt}
                maxLength={250}
                disabled={disabled}
                onChange={(ev) => set('imageAlt', ev.target.value)}
              />
            </Field>
          </div>
        </div>
      </Card>
      <Card title="Exibição">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="be-start"
            label="Início"
            hint={`${TZ_HINT}. Vazio: imediato.`}
            {...e('startsAt')}
          >
            <Input
              id="be-start"
              type="datetime-local"
              value={form.startsAt}
              disabled={disabled}
              onChange={(ev) => set('startsAt', ev.target.value)}
            />
          </Field>
          <Field
            id="be-end"
            label="Término"
            hint={`${TZ_HINT}. Vazio: sem prazo.`}
            {...e('endsAt')}
          >
            <Input
              id="be-end"
              type="datetime-local"
              value={form.endsAt}
              disabled={disabled}
              onChange={(ev) => set('endsAt', ev.target.value)}
            />
          </Field>
          <Field
            id="be-prio"
            label="Prioridade"
            hint="Maior aparece primeiro (−1000 a 1000)."
            {...e('priority')}
          >
            <Input
              id="be-prio"
              type="number"
              min={-1000}
              max={1000}
              step={1}
              value={form.priority}
              disabled={disabled}
              onChange={(ev) => set('priority', ev.target.value)}
            />
          </Field>
          <Field
            id="be-camp"
            label="Campanha (opcional)"
            hint="Vinculado a uma campanha, o banner só aparece enquanto ela estiver ativa e no período."
            {...e('campaignId')}
          >
            <Select
              id="be-camp"
              value={form.campaignId}
              disabled={disabled}
              onChange={(ev) => set('campaignId', ev.target.value)}
            >
              <option value="">Nenhuma</option>
              {campaigns.state.status === 'ok' &&
                campaigns.state.data
                  .filter((c) => c.status !== 'archived' || c.id === form.campaignId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
            </Select>
          </Field>
        </div>
        {canWrite && (
          <div className="mt-4">
            <Button onClick={save} disabled={saving || !dirty}>
              {saving ? 'Salvando…' : 'Salvar alterações'}
            </Button>
          </div>
        )}
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        {(['desktop', 'mobile'] as const).map((slot) => (
          <BannerImageCard
            key={slot}
            banner={b}
            slot={slot}
            canWrite={canWrite}
            alt={form.imageAlt}
            onChange={(next) => {
              setB(next)
              setForm((f) => ({ ...f, imageAlt: next.imageAlt ?? f.imageAlt }))
            }}
          />
        ))}
      </div>
    </div>
  )
}

/** Mesma composição da loja: imagem + painel de texto. Texto é sempre texto (sem HTML). */
export function BannerPreview({
  banner,
}: {
  banner: {
    title: string | null
    subtitle: string | null
    ctaLabel: string | null
    ctaHref: string | null
    imageAlt: string
    desktop: string | null
    mobile: string | null
  }
}) {
  const [view, setView] = useState<'desktop' | 'mobile'>('desktop')
  const src = view === 'mobile' ? (banner.mobile ?? banner.desktop) : banner.desktop
  const hrefOk = banner.ctaHref ? isSafeHref(banner.ctaHref) : false
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Formato da pré-visualização" className="flex gap-2">
        {(['desktop', 'mobile'] as const).map((v) => (
          <Button
            key={v}
            variant={view === v ? 'primary' : 'secondary'}
            aria-pressed={view === v}
            onClick={() => setView(v)}
          >
            {v === 'desktop' ? 'Computador' : 'Celular'}
          </Button>
        ))}
      </div>
      <div
        className={`overflow-hidden rounded-card border border-line bg-rose-mist ${view === 'mobile' ? 'w-full max-w-[22rem]' : 'w-full'}`}
      >
        <div className={`relative ${view === 'mobile' ? 'aspect-[4/5]' : 'aspect-[21/9]'}`}>
          {src ? (
            <img
              src={src}
              alt={banner.imageAlt || 'Imagem sem descrição'}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-muted">
              Sem imagem {view === 'mobile' ? '(o celular usa a principal)' : 'principal'}
            </p>
          )}
        </div>
        {(banner.title || banner.subtitle || banner.ctaLabel) && (
          <div className="flex flex-col items-start gap-2 bg-cream p-4">
            {banner.title && <p className="font-serif text-2xl italic text-ink">{banner.title}</p>}
            {banner.subtitle && <p className="text-sm text-muted">{banner.subtitle}</p>}
            {banner.ctaLabel && (
              <span className="inline-flex min-h-10 items-center rounded-full bg-cocoa px-5 text-sm text-white">
                {banner.ctaLabel}
              </span>
            )}
            {banner.ctaLabel && banner.ctaHref && !hrefOk && (
              <p className="text-xs text-danger">Destino inválido: o botão não aparece na loja.</p>
            )}
          </div>
        )}
      </div>
      {view === 'mobile' && !banner.mobile && banner.desktop && (
        <p className="text-xs text-muted">Sem imagem para celular: a loja usa a principal.</p>
      )}
    </div>
  )
}

function BannerImageCard({
  banner,
  slot,
  canWrite,
  alt,
  onChange,
}: {
  banner: AdminBanner
  slot: BannerImageSlot
  canWrite: boolean
  alt: string
  onChange: (b: AdminBanner) => void
}) {
  const current = slot === 'desktop' ? banner.desktopImage : banner.mobileImage
  const [picked, setPicked] = useState<PickedImage | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const { confirm, element } = useConfirm()
  const where = slot === 'desktop' ? 'computador' : 'celular'
  const title =
    slot === 'desktop' ? 'Imagem principal (computador) *' : 'Imagem para celular (opcional)'
  const hint =
    slot === 'desktop'
      ? 'Formato largo (cerca de 21:9), de preferência com 1600 px de largura ou mais.'
      : 'Formato vertical (4:5), de preferência com 800 px de largura ou mais. Sem ela, o celular usa a imagem principal.'
  const altMissing = !alt.trim() && !banner.imageAlt
  // Desktop de banner publicado não pode ficar vazio (regra da API): só troca.
  const canRemove = Boolean(current) && !(slot === 'desktop' && banner.status === 'published')

  async function upload() {
    if (!picked) return
    if (altMissing) return setError('Preencha o texto alternativo (em Conteúdo) antes de enviar.')
    setBusy(true)
    setError(null)
    setDone(null)
    const form = new FormData()
    // O texto vem ANTES do arquivo (a API lê os campos na ordem do envio).
    if (alt.trim()) form.append('alt', alt.trim())
    form.append('file', picked.file, picked.file.name)
    try {
      const r = await request<{ data: AdminBanner }>(
        'POST',
        `/v1/admin/banners/${banner.id}/images/${slot}`,
        form,
      )
      onChange(r.data)
      releasePicked(picked)
      setPicked(null)
      setDone(
        r.data.status === 'published'
          ? `Imagem para ${where} enviada. A loja é avisada e atualiza em instantes.`
          : `Imagem para ${where} enviada.`,
      )
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title={title}>
      {element}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-ink">Imagem atual</p>
          {current?.url ? (
            <img
              src={current.url}
              alt={banner.imageAlt ?? ''}
              className={`rounded-control border border-line object-cover ${slot === 'desktop' ? 'aspect-[21/9] w-full' : 'aspect-[4/5] w-40'}`}
            />
          ) : (
            <p className="rounded-control bg-cream px-3 py-4 text-sm text-muted">
              Nenhuma imagem enviada.
            </p>
          )}
        </div>
        {canWrite && (
          <>
            <ImageFilePicker
              label={current ? `Substituir imagem para ${where}` : `Imagem para ${where}`}
              hint={hint}
              minWidth={slot === 'desktop' ? 1600 : 800}
              disabled={busy}
              value={picked}
              onChange={(p, err) => {
                setPicked(p)
                setError(err)
                setDone(null)
              }}
            />
            {picked && altMissing && (
              <p className="text-sm text-warning">
                Antes de enviar, preencha o “Texto alternativo da imagem” em Conteúdo.
              </p>
            )}
            {error && <Alert tone="danger" title={error} />}
            {busy && (
              <p role="status" className="text-sm text-muted">
                Enviando e otimizando a imagem…
              </p>
            )}
            {done && (
              <p role="status" className="text-sm font-medium text-success">
                {done}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={upload} disabled={busy || !picked}>
                {busy && (
                  <span
                    aria-hidden="true"
                    className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                  />
                )}
                {busy ? 'Enviando…' : `Enviar imagem para ${where}`}
              </Button>
              {canRemove && (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    confirm({
                      title: 'Remover imagem',
                      message: <p>A imagem para {where} será removida deste banner.</p>,
                      confirmLabel: 'Remover',
                      tone: 'danger',
                      action: async () => {
                        const r = await request<{ data: AdminBanner }>(
                          'DELETE',
                          `/v1/admin/banners/${banner.id}/images/${slot}`,
                        )
                        onChange(r.data)
                        setDone(`Imagem para ${where} removida.`)
                      },
                    })
                  }
                >
                  Remover imagem para {where}
                </Button>
              )}
            </div>
            {current && slot === 'desktop' && banner.status === 'published' && (
              <p className="text-xs text-muted">
                Banner publicado: a imagem principal pode ser substituída, mas não removida.
              </p>
            )}
          </>
        )}
      </div>
    </Card>
  )
}
