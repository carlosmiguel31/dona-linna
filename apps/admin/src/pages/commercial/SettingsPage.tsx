import { adminSettingsSchema, type AdminSettings } from '@dona-linna/shared'
import { useState } from 'react'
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
}

const PROVIDER_LABEL = {
  sandbox: 'Sandbox (homologação)',
  production: 'Produção',
  fake: 'Simulado (somente testes)',
} as const

/**
 * Estado do frete (Melhor Envio) — somente leitura, proprietária. Tokens e segredos ficam no
 * servidor e NUNCA são exibidos ou editados aqui (docs/SHIPPING.md).
 */
function ShippingStatusCard() {
  const { state } = useLoad<ShippingStatus>('/v1/admin/shipping/status')
  return (
    <Card title="Frete (Melhor Envio)">
      {state.status === 'loading' && <Spinner label="Carregando estado do frete…" />}
      {state.status === 'error' && <Alert tone="danger" title={state.message} />}
      {state.status === 'ok' && (
        <div className="flex flex-col gap-3 text-sm" data-testid="shipping-status">
          {state.data.configured ? (
            <Badge tone="success">Configurado</Badge>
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
            <div>
              <dt className="text-xs text-muted">Token</dt>
              <dd>
                {state.data.token.source === 'none'
                  ? 'Não configurado'
                  : state.data.token.source === 'fake'
                    ? 'Não usado (simulado)'
                    : `Válido até ${state.data.token.expiresAt ? dateTime(state.data.token.expiresAt) : 'data desconhecida'}`}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Renovação automática</dt>
              <dd>{state.data.token.refreshable ? 'Sim' : 'Não'}</dd>
            </div>
          </dl>
          <p className="text-xs text-muted">
            Tokens e credenciais não são exibidos nem editados no painel. São configurados no
            servidor (pnpm melhorenvio:token). O CEP de origem precisa ser o do local real de
            postagem.
          </p>
        </div>
      )}
    </Card>
  )
}
