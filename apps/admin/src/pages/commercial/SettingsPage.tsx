import { adminSettingsSchema, type AdminSettings } from '@dona-linna/shared'
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/context'
import { useNotice } from '../../components/overlay-hooks'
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
import { browser } from '../../lib/browser'
import { dateTime } from '../../lib/format'
import { fieldErrors } from '../../lib/forms'
import { errorMessage, useLoad } from '../../lib/useLoad'

export function SettingsPage() {
  const { state } = useLoad<AdminSettings>('/v1/admin/settings')
  return (
    <div className="flex flex-col gap-6">
      {state.status === 'loading' && <Spinner label="Carregando configurações…" />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && <SettingsForm initial={state.data} />}
    </div>
  )
}

type Text = Exclude<
  keyof AdminSettings,
  'announcementActive' | 'showPurchaseInfo' | 'updatedAt' | 'internalVisible'
>
const TEXT_KEYS: Text[] = [
  'publicStoreName',
  'publicTagline',
  'publicAbout',
  'publicEmail',
  'publicWhatsapp',
  'publicInstagram',
  'publicAddress',
  'publicFooterNote',
  'publicAnnouncement',
  'internalNotificationEmail',
  'internalNotes',
]

const formOf = (s: AdminSettings) => ({
  ...(Object.fromEntries(TEXT_KEYS.map((k) => [k, s[k] ?? ''])) as Record<Text, string>),
  announcementActive: s.announcementActive,
  showPurchaseInfo: s.showPurchaseInfo,
})

function SettingsForm({ initial }: { initial: AdminSettings }) {
  const { can } = useAuth()
  const canWrite = can('settings:write')
  const [s, setS] = useState(initial)
  const [form, setForm] = useState(() => formOf(initial))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const notice = useNotice()
  const disabled = !canWrite || saving
  const dirty = JSON.stringify(form) !== JSON.stringify(formOf(s))

  async function save() {
    const body: Record<string, unknown> = {
      announcementActive: form.announcementActive,
      showPurchaseInfo: form.showPurchaseInfo,
    }
    for (const k of TEXT_KEYS) body[k] = k === 'publicStoreName' ? form[k] : form[k].trim() || null
    const parsed = adminSettingsSchema.safeParse(body)
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({})
    setSaving(true)
    try {
      const r = await request<{ data: AdminSettings }>('PUT', '/v1/admin/settings', parsed.data)
      setS(r.data)
      setForm(formOf(r.data))
      notice.show('success', 'Configurações salvas. A loja é avisada e atualiza em instantes.')
    } catch (err) {
      notice.show('danger', errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const text = (k: Text) => ({
    id: `st-${k}`,
    value: form[k],
    disabled,
    onChange: (ev: { target: { value: string } }) =>
      setForm((f) => ({ ...f, [k]: ev.target.value })),
  })
  const e = (k: string) => (errors[k] ? { error: errors[k]! } : {})

  return (
    <>
      <PageHeader
        title="Configurações"
        description={`Dados públicos da loja. Atualizado em ${dateTime(s.updatedAt)}.`}
        actions={canWrite ? undefined : <Badge>Somente leitura</Badge>}
      />
      {notice.element}
      <Alert tone="neutral" title="Preencha apenas dados reais e confirmados.">
        Campos vazios não aparecem na loja. Credenciais (Mercado Pago, Melhor Envio, armazenamento)
        não ficam aqui: são configuradas como segredos do servidor.
      </Alert>
      <Card title="Identidade">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="st-publicStoreName" label="Nome público da loja *" {...e('publicStoreName')}>
            <Input {...text('publicStoreName')} maxLength={80} />
          </Field>
          <Field id="st-publicTagline" label="Frase de apresentação" {...e('publicTagline')}>
            <Input {...text('publicTagline')} maxLength={160} />
          </Field>
          <div className="sm:col-span-2">
            <Field
              id="st-publicAbout"
              label="Descrição institucional"
              hint="Aparece na seção “Sobre” da home. Texto simples."
              {...e('publicAbout')}
            >
              <Textarea {...text('publicAbout')} rows={5} />
            </Field>
          </div>
        </div>
      </Card>
      <Card title="Contato público">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="st-publicEmail" label="E-mail" {...e('publicEmail')}>
            <Input {...text('publicEmail')} type="email" />
          </Field>
          <Field
            id="st-publicWhatsapp"
            label="WhatsApp"
            hint="Com DDI e DDD, ex.: 55 11 9xxxx-xxxx"
            {...e('publicWhatsapp')}
          >
            <Input {...text('publicWhatsapp')} inputMode="tel" />
          </Field>
          <Field
            id="st-publicInstagram"
            label="Instagram"
            hint="Usuário, sem @"
            {...e('publicInstagram')}
          >
            <Input {...text('publicInstagram')} />
          </Field>
          <Field
            id="st-publicAddress"
            label="Endereço público"
            hint="Opcional. Só se a loja quiser divulgar."
            {...e('publicAddress')}
          >
            <Input {...text('publicAddress')} maxLength={300} />
          </Field>
        </div>
      </Card>
      <Card title="Vitrine">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="st-publicAnnouncement"
            label="Aviso no topo da loja"
            hint="Texto curto informativo. Não use prazos ou descontos que não existam."
            {...e('publicAnnouncement')}
          >
            <Input {...text('publicAnnouncement')} maxLength={160} />
          </Field>
          <Field id="st-publicFooterNote" label="Texto do rodapé" {...e('publicFooterNote')}>
            <Input {...text('publicFooterNote')} maxLength={300} />
          </Field>
          <Checkbox
            label="Mostrar o aviso no topo"
            checked={form.announcementActive}
            disabled={disabled}
            onChange={(ev) => setForm((f) => ({ ...f, announcementActive: ev.target.checked }))}
          />
          <Checkbox
            label="Mostrar “Como funciona a compra” na home"
            checked={form.showPurchaseInfo}
            disabled={disabled}
            onChange={(ev) => setForm((f) => ({ ...f, showPurchaseInfo: ev.target.checked }))}
          />
        </div>
      </Card>
      {s.internalVisible ? (
        <Card title="Interno (não aparece na loja)">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="st-internalNotificationEmail"
              label="E-mail para avisos internos"
              hint="Reservado para notificações futuras. Nenhum e-mail é enviado nesta fase."
              {...e('internalNotificationEmail')}
            >
              <Input {...text('internalNotificationEmail')} type="email" />
            </Field>
            <div className="sm:col-span-2">
              <Field id="st-internalNotes" label="Observações internas" {...e('internalNotes')}>
                <Textarea {...text('internalNotes')} />
              </Field>
            </div>
          </div>
        </Card>
      ) : (
        <p className="text-sm text-muted">
          Configurações internas são visíveis apenas para a proprietária.
        </p>
      )}
      {canWrite && <ShippingStatusCard />}
      {canWrite && (
        <div>
          <Button onClick={save} disabled={saving || !dirty}>
            {saving ? 'Salvando…' : 'Salvar configurações'}
          </Button>
        </div>
      )}
    </>
  )
}

type ShippingStatus = {
  provider: 'sandbox' | 'production' | 'fake'
  host: string | null
  configured: boolean
  missing: string[]
  originCep: string | null
  strategy: 'single_unit_only' | 'one_volume_per_unit'
  services: string[]
  ttlSeconds: number
  token: { source: string; expiresAt: string | null; refreshable: boolean }
  connection: {
    state: 'connected' | 'not_connected' | 'expired' | 'simulated'
    expiresAt: string | null
    autoRefresh: boolean
  }
  oauth: { available: boolean; missing: string[]; blocked: string | null }
}

const PROVIDER_LABEL = {
  sandbox: 'Sandbox (homologação)',
  production: 'Produção',
  fake: 'Simulado (somente testes)',
} as const

/** Resultado do retorno do Melhor Envio (?melhorEnvio=…): mensagens genéricas. */
const RETURN_NOTICE = {
  connected: { tone: 'success', text: 'Melhor Envio conectado.' },
  denied: { tone: 'warning', text: 'A autorização foi cancelada no Melhor Envio.' },
  expired: {
    tone: 'warning',
    text: 'O pedido de conexão expirou. Clique em conectar e conclua em até 10 minutos.',
  },
  failed: {
    tone: 'danger',
    text: 'Não foi possível concluir a conexão com o Melhor Envio. Tente novamente.',
  },
} as const
type ReturnResult = keyof typeof RETURN_NOTICE

function readReturnResult(): ReturnResult | null {
  const v = new URLSearchParams(window.location.search).get('melhorEnvio')
  return v && v in RETURN_NOTICE ? (v as ReturnResult) : null
}

/**
 * Só segue para a tela oficial de autorização: hosts do Melhor Envio (Sandbox/Produção) ou o
 * provedor SIMULADO local dos testes (http://127.0.0.1, que a API só usa com MELHOR_ENVIO_ENV=fake).
 */
const AUTHORIZE_ORIGINS = ['https://sandbox.melhorenvio.com.br', 'https://melhorenvio.com.br']
function isAuthorizeUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    const okOrigin =
      AUTHORIZE_ORIGINS.includes(u.origin) || (u.protocol === 'http:' && u.hostname === '127.0.0.1')
    return okOrigin && u.pathname === '/oauth/authorize' && !u.username && !u.password
  } catch {
    return false
  }
}

const BLOCKED_LABEL: Record<string, string> = {
  production_requires_shared_state:
    'Conexão pelo painel desativada em produção até existir armazenamento compartilhado.',
  no_token_store: 'Provedor simulado sem conexão OAuth.',
}

/**
 * Frete (Melhor Envio) — proprietária. Mostra o estado e conecta a conta por OAuth: o botão
 * pede a URL oficial à API e o navegador vai até ela (redirecionamento real). Tokens, secret e
 * códigos de autorização ficam no servidor e NUNCA aparecem aqui (docs/MELHOR_ENVIO_OAUTH.md).
 */
function ShippingStatusCard() {
  const { state } = useLoad<ShippingStatus>('/v1/admin/shipping/status')
  const [returned] = useState<ReturnResult | null>(readReturnResult)
  const [phase, setPhase] = useState<'idle' | 'redirecting' | 'error'>('idle')
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    // O resultado é lido uma vez e sai da barra de endereços (nada sensível, mas não deve repetir).
    if (returned) browser.clearSearch()
  }, [returned])

  async function connect() {
    setPhase('redirecting')
    setFailure(null)
    try {
      const r = await request<{ data: { authorizeUrl: string } }>(
        'POST',
        '/v1/admin/shipping/oauth/start',
      )
      if (!isAuthorizeUrl(r.data.authorizeUrl)) throw new Error('endereço inesperado')
      browser.assign(r.data.authorizeUrl)
    } catch (err) {
      setPhase('error')
      setFailure(errorMessage(err, 'Não foi possível iniciar a conexão com o Melhor Envio.'))
    }
  }

  const notice = returned ? RETURN_NOTICE[returned] : null
  return (
    <Card title="Frete (Melhor Envio)">
      {notice && (
        <div className="mb-3" data-testid="melhor-envio-return">
          <Alert tone={notice.tone} title={notice.text} />
        </div>
      )}
      {state.status === 'loading' && <Spinner label="Carregando estado do frete…" />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <div className="flex flex-col gap-3 text-sm" data-testid="shipping-status">
          <ConnectionBlock
            s={state.data}
            phase={phase}
            failure={failure}
            onConnect={() => void connect()}
          />
          {state.data.configured ? (
            <div>
              <Badge tone="success">Cálculo de frete configurado</Badge>
            </div>
          ) : (
            <Alert
              tone="warning"
              title="Cálculo de frete desligado: configuração incompleta no servidor."
            >
              Falta: {state.data.missing.join(', ') || 'token do Melhor Envio'}.
            </Alert>
          )}
          <dl className="grid gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted">Ambiente</dt>
              <dd>{PROVIDER_LABEL[state.data.provider]}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">CEP de origem (postagem)</dt>
              <dd>
                {state.data.originCep
                  ? `${state.data.originCep.slice(0, 5)}-${state.data.originCep.slice(5)}`
                  : 'Não configurado'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Embalagem</dt>
              <dd>
                {state.data.strategy === 'single_unit_only'
                  ? '1 bolsa por envio (padrão seguro)'
                  : 'Um volume por bolsa'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Serviços aceitos</dt>
              <dd>
                {state.data.services.length ? state.data.services.join(', ') : 'Os ativos na conta'}
              </dd>
            </div>
          </dl>
          <p className="text-xs text-muted">
            Tokens, chave do aplicativo e códigos de autorização não são exibidos nem editados no
            painel: ficam só no servidor. O CEP de origem precisa ser o do local real de postagem.
          </p>
        </div>
      )}
    </Card>
  )
}

function ConnectionBlock({
  s,
  phase,
  failure,
  onConnect,
}: {
  s: ShippingStatus
  phase: 'idle' | 'redirecting' | 'error'
  failure: string | null
  onConnect: () => void
}) {
  const c = s.connection
  const label =
    c.state === 'connected'
      ? 'Conectado'
      : c.state === 'expired'
        ? 'Autorização vencida'
        : c.state === 'simulated'
          ? 'Simulado (sem conta)'
          : 'Não conectado'
  const tone = c.state === 'connected' ? 'success' : c.state === 'simulated' ? 'neutral' : 'warning'
  const canConnect = s.oauth.available && phase !== 'redirecting'
  return (
    <div
      className="flex flex-col gap-3 rounded-control border border-line p-3"
      data-testid="melhor-envio-connection"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Conta Melhor Envio:</span>
        <Badge tone={tone}>{label}</Badge>
        <span className="text-xs text-muted">{PROVIDER_LABEL[s.provider]}</span>
      </div>
      {c.state !== 'not_connected' && c.state !== 'simulated' && (
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted">Validade da autorização</dt>
            <dd>{c.expiresAt ? dateTime(c.expiresAt) : 'Desconhecida'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Renovação automática</dt>
            <dd>
              {c.autoRefresh
                ? 'Sim — renovada antes de vencer'
                : 'Não — reconecte antes do vencimento'}
            </dd>
          </div>
        </dl>
      )}
      {phase === 'redirecting' && (
        <div data-testid="melhor-envio-redirecting">
          <Spinner label="Redirecionando para o Melhor Envio para autorizar a conexão…" />
        </div>
      )}
      {phase === 'error' && failure && (
        <Alert tone="danger" title={failure}>
          Você pode tentar novamente.
        </Alert>
      )}
      {!s.oauth.available && (s.oauth.missing.length > 0 || s.oauth.blocked) && (
        <p className="text-xs text-muted" data-testid="melhor-envio-oauth-missing">
          {s.oauth.blocked
            ? (BLOCKED_LABEL[s.oauth.blocked] ?? 'Conexão indisponível.')
            : `Conexão pelo painel indisponível. Falta no servidor: ${s.oauth.missing.join(', ')}.`}
        </p>
      )}
      {c.state !== 'simulated' || s.oauth.available ? (
        <div>
          <Button onClick={onConnect} disabled={!canConnect}>
            {phase === 'error'
              ? 'Tentar novamente'
              : c.state === 'not_connected'
                ? 'Conectar Melhor Envio'
                : 'Reconectar Melhor Envio'}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
