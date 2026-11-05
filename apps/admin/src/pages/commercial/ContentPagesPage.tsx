import {
  adminContentPageUpdateSchema,
  parseContentBlocks,
  type AdminContentPage,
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
  Field,
  Input,
  PageHeader,
  Spinner,
  Textarea,
} from '../../components/ui'
import { request } from '../../lib/api'
import { STOREFRONT_URL } from '../../lib/commercial'
import { dateTime } from '../../lib/format'
import { fieldErrors } from '../../lib/forms'
import { errorMessage, useLoad } from '../../lib/useLoad'

const StatusBadge = ({ status }: { status: AdminContentPage['status'] }) =>
  status === 'published' ? (
    <Badge tone="success">Publicada</Badge>
  ) : (
    <Badge tone="warning">Rascunho</Badge>
  )

export function ContentPagesPage({ onOpen }: { onOpen: (key: string) => void }) {
  const { state } = useLoad<AdminContentPage[]>('/v1/admin/pages')
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Páginas institucionais"
        description="Sobre, contato e políticas. Só textos aprovados pela responsável pela loja são publicados."
      />
      <Alert tone="warning" title="Não publique textos jurídicos provisórios.">
        Privacidade, trocas, entrega e termos precisam de texto oficial revisado. Enquanto não
        houver, a loja mostra “A confirmar” no rodapé.
      </Alert>
      {state.status === 'loading' && <Spinner label="Carregando páginas…" />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <DataTable<AdminContentPage>
          rows={state.data}
          rowKey={(p) => p.key}
          empty={null}
          columns={[
            {
              key: 'title',
              header: 'Página',
              render: (p) => (
                <button
                  type="button"
                  className="text-left font-medium text-ink hover:underline"
                  onClick={() => onOpen(p.key)}
                >
                  {p.title}
                  <span className="block text-xs font-normal text-muted">{p.path}</span>
                </button>
              ),
            },
            { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
            {
              key: 'approved',
              header: 'Aprovação',
              render: (p) =>
                p.approvedAt ? (
                  <span className="text-xs text-muted">
                    {dateTime(p.approvedAt)}
                    {p.approvedBy ? ` · ${p.approvedBy.name}` : ''}
                  </span>
                ) : (
                  <span className="text-xs text-muted">—</span>
                ),
            },
            { key: 'updated', header: 'Atualizada', render: (p) => dateTime(p.updatedAt) },
          ]}
        />
      )}
    </div>
  )
}

/** Mesma conversão segura da loja: texto vira elementos, HTML digitado aparece como texto. */
export function ContentPreview({ body }: { body: string }) {
  const blocks = parseContentBlocks(body)
  if (blocks.length === 0) return <p className="text-sm text-muted">Sem texto.</p>
  return (
    <div className="flex flex-col gap-3 text-sm leading-relaxed text-ink">
      {blocks.map((b, i) =>
        b.type === 'h2' ? (
          <h2 key={i} className="font-serif text-xl italic">
            {b.text}
          </h2>
        ) : b.type === 'ul' ? (
          <ul key={i} className="list-disc pl-5">
            {b.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        ) : (
          <p key={i} className="whitespace-pre-line">
            {b.text}
          </p>
        ),
      )}
    </div>
  )
}

export function ContentPageEditor({ pageKey, onDone }: { pageKey: string; onDone: () => void }) {
  const { state } = useLoad<AdminContentPage>(`/v1/admin/pages/${encodeURIComponent(pageKey)}`)
  if (state.status === 'loading') return <Spinner label="Carregando página…" />
  if (state.status === 'error')
    return (
      <div className="flex flex-col items-start gap-4">
        <Alert tone="danger" title={state.message} />
        <Button variant="secondary" onClick={onDone}>
          Voltar
        </Button>
      </div>
    )
  return <ContentPageForm initial={state.data} onDone={onDone} />
}

function ContentPageForm({ initial, onDone }: { initial: AdminContentPage; onDone: () => void }) {
  const { can } = useAuth()
  const [p, setP] = useState(initial)
  const published = p.status === 'published'
  const canWrite = can('settings:write')
  const [title, setTitle] = useState(initial.title)
  const [body, setBody] = useState(initial.body)
  const [approved, setApproved] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const notice = useNotice()
  const { confirm, element: confirmEl } = useConfirm()
  const disabled = !canWrite || saving || published
  const dirty = title !== p.title || body !== p.body

  async function save() {
    const parsed = adminContentPageUpdateSchema.safeParse({ title, body })
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    setSaving(true)
    try {
      const r = await request<{ data: AdminContentPage }>(
        'PATCH',
        `/v1/admin/pages/${p.key}`,
        parsed.data,
      )
      setP(r.data)
      notice.show('success', 'Rascunho salvo. Nada mudou na loja.')
    } catch (err) {
      notice.show('danger', errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  function publish() {
    confirm({
      title: 'Publicar página',
      message: (
        <p>
          “{p.title}” passa a aparecer na loja em {p.path}. Seu nome fica registrado como
          responsável pela aprovação.
        </p>
      ),
      confirmLabel: 'Publicar',
      action: async () => {
        const r = await request<{ data: AdminContentPage }>(
          'POST',
          `/v1/admin/pages/${p.key}/publish`,
          {
            approvalConfirmed: true,
          },
        )
        setP(r.data)
        setApproved(false)
        notice.show('success', 'Página publicada.')
      },
    })
  }

  function unpublish() {
    confirm({
      title: 'Retirar da loja',
      message: <p>A página volta a ser rascunho e o rodapé mostra “A confirmar”.</p>,
      confirmLabel: 'Retirar',
      tone: 'danger',
      action: async () => {
        const r = await request<{ data: AdminContentPage }>(
          'POST',
          `/v1/admin/pages/${p.key}/unpublish`,
        )
        setP(r.data)
        notice.show('success', 'Página retirada da loja.')
      },
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={p.title}
        description={`${p.path} · atualizada em ${dateTime(p.updatedAt)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={p.status} />
            <Button variant="secondary" onClick={onDone}>
              Voltar para páginas
            </Button>
          </div>
        }
      />
      {notice.element}
      {confirmEl}
      {!canWrite && (
        <Alert tone="neutral" title="Somente a proprietária edita e publica páginas." />
      )}
      {published && (
        <Alert tone="success" title="Publicada na loja.">
          Aprovada em {p.approvedAt ? dateTime(p.approvedAt) : '—'}
          {p.approvedBy ? ` por ${p.approvedBy.name}` : ''}.{' '}
          <a
            className="text-cocoa underline"
            href={`${STOREFRONT_URL}${p.path}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir na loja
          </a>
          . Para editar, retire da loja primeiro.
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Texto">
          <div className="flex flex-col gap-4">
            <Field
              id="cp-title"
              label="Título *"
              {...(errors.title ? { error: errors.title } : {})}
            >
              <Input
                id="cp-title"
                value={title}
                maxLength={120}
                disabled={disabled}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            <Field
              id="cp-body"
              label="Conteúdo"
              hint="“## ” no início da linha cria um subtítulo; “- ” cria um item de lista; linha em branco separa parágrafos. HTML não é interpretado."
              {...(errors.body ? { error: errors.body } : {})}
            >
              <Textarea
                id="cp-body"
                rows={16}
                value={body}
                disabled={disabled}
                onChange={(e) => setBody(e.target.value)}
              />
            </Field>
            {canWrite && !published && (
              <div>
                <Button onClick={save} disabled={saving || !dirty}>
                  {saving ? 'Salvando…' : 'Salvar rascunho'}
                </Button>
              </div>
            )}
          </div>
        </Card>
        <Card title="Pré-visualização">
          <ContentPreview body={body} />
        </Card>
      </div>
      {canWrite && (
        <Card title="Publicação">
          {published ? (
            <Button variant="secondary" onClick={unpublish}>
              Retirar da loja
            </Button>
          ) : (
            <div className="flex flex-col gap-3">
              {dirty && <p className="text-sm text-muted">Salve o rascunho antes de publicar.</p>}
              {!p.body.trim() && (
                <p className="text-sm text-muted">Escreva e salve o texto antes de publicar.</p>
              )}
              <Checkbox
                label="Confirmo que este texto é o oficial, aprovado pela responsável pela loja."
                checked={approved}
                onChange={(e) => setApproved(e.target.checked)}
              />
              <div>
                <Button onClick={publish} disabled={!approved || dirty || !p.body.trim()}>
                  Publicar na loja
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  )
}
