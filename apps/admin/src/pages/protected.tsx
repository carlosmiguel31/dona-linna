import {
  ROLE_LABEL,
  type AdminListItem,
  type AdminSessionInfo,
  type AdminSessionSummary,
} from '@dona-linna/shared'
import { useCallback, useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, DataTable, EmptyState, PageHeader } from '../components/ui'
import { ApiError, request } from '../lib/api'

type Load<T> =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'ok'; data: T }

function useLoad<T>(path: string) {
  const [state, setState] = useState<Load<T>>({ status: 'loading' })
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let cancelled = false
    request<{ data: T }>('GET', path)
      .then((r) => !cancelled && setState({ status: 'ok', data: r.data }))
      .catch((err: unknown) => {
        // 401 já leva à tela de login (AuthContext); aqui só mostramos outros erros.
        if (cancelled || (err instanceof ApiError && err.status === 401)) return
        setState({
          status: 'error',
          message: err instanceof ApiError ? err.message : 'Erro ao carregar',
        })
      })
    return () => {
      cancelled = true
    }
  }, [path, version])
  const reload = useCallback(() => setVersion((v) => v + 1), [])
  return { state, reload }
}

const dateTime = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso))

function Loading() {
  return (
    <p role="status" className="text-sm text-muted">
      Carregando…
    </p>
  )
}

export function HomePage({
  info,
  canReadCatalog,
}: {
  info: AdminSessionInfo
  canReadCatalog: boolean
}) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Olá, ${info.admin.name.split(' ')[0]}`}
        description={`Papel: ${ROLE_LABEL[info.admin.role]}`}
      />
      {canReadCatalog && <CatalogSummaryCard />}
      <SessionsCard />
    </div>
  )
}

type Summary = {
  products: { draft: number; active: number; inactive: number }
  activeVariants: number
  activeVariantsOutOfStock: number
}

function CatalogSummaryCard() {
  const { state } = useLoad<Summary>('/v1/admin/catalog/summary')
  return (
    <Card title="Catálogo">
      {state.status === 'loading' && <Loading />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            ['Publicadas', state.data.products.active],
            ['Rascunhos', state.data.products.draft],
            ['Inativas', state.data.products.inactive],
            ['Variações sem estoque', state.data.activeVariantsOutOfStock],
          ].map(([label, value]) => (
            <div key={label} className="rounded-control bg-cream p-3">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="font-serif text-2xl text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  )
}

function SessionsCard() {
  const { state, reload } = useLoad<AdminSessionSummary[]>('/v1/admin/auth/sessions')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const others = state.status === 'ok' ? state.data.filter((s) => !s.current).length : 0

  return (
    <Card
      title="Sessões ativas"
      actions={
        others > 0 ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const r = await request<{ data: { revoked: number } }>(
                  'POST',
                  '/v1/admin/auth/sessions/revoke-others',
                )
                setMessage(`${r.data.revoked} sessão(ões) encerrada(s).`)
                reload()
              } catch (err) {
                if (!(err instanceof ApiError && err.status === 401))
                  setMessage('Não foi possível encerrar as sessões.')
              } finally {
                setBusy(false)
              }
            }}
          >
            Encerrar outras sessões
          </Button>
        ) : null
      }
    >
      {message && (
        <div className="mb-3">
          <Alert tone="success" title={message} />
        </div>
      )}
      {state.status === 'loading' && <Loading />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <ul className="divide-y divide-line text-sm">
          {state.data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="text-ink">
                {s.userAgent?.slice(0, 60) ?? 'Navegador desconhecido'}
              </span>
              <span className="flex items-center gap-2 text-muted">
                Ativa em {dateTime(s.lastActivityAt)}
                {s.current && <Badge tone="success">Esta sessão</Badge>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export function AdminsPage() {
  const { state } = useLoad<AdminListItem[]>('/v1/admin/admins')
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Administradores"
        description="Somente leitura nesta rodada. Novos acessos: comando local pnpm admin:create."
      />
      {state.status === 'loading' && <Loading />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <DataTable<AdminListItem>
          rows={state.data}
          rowKey={(r) => r.id}
          empty={<EmptyState title="Nenhum administrador" />}
          columns={[
            { key: 'name', header: 'Nome', render: (r) => r.name },
            { key: 'email', header: 'E-mail', render: (r) => r.email },
            { key: 'role', header: 'Papel', render: (r) => ROLE_LABEL[r.role] },
            {
              key: 'status',
              header: 'Status',
              render: (r) =>
                r.status === 'active' ? (
                  <Badge tone="success">Ativo</Badge>
                ) : (
                  <Badge tone="danger">Desativado</Badge>
                ),
            },
            {
              key: 'last',
              header: 'Último acesso',
              render: (r) => (r.lastLoginAt ? dateTime(r.lastLoginAt) : '—'),
            },
          ]}
        />
      )}
    </div>
  )
}

export function AccessDenied({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex flex-col items-start gap-4" role="alert">
      <PageHeader title="Acesso negado" description="Seu papel não tem permissão para esta área." />
      <p className="text-sm text-muted">
        Se precisar de acesso, fale com a pessoa responsável (OWNER) pela loja.
      </p>
      <Button variant="secondary" onClick={onBack}>
        Voltar ao início
      </Button>
    </div>
  )
}

export function NotAvailable({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <PageHeader
        title="Em construção"
        description="Este módulo será entregue em uma próxima rodada."
      />
      <Button variant="secondary" onClick={onBack}>
        Voltar ao início
      </Button>
    </div>
  )
}
