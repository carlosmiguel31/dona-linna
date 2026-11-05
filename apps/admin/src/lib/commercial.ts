import { STORE_TIMEZONE, storeLocalToUtc, utcToStoreLocal } from '@dona-linna/shared'
import type { Tone } from '../components/ui'

/**
 * Datas do painel comercial: o campo datetime-local é lido e mostrado no fuso da loja
 * (America/Sao_Paulo), independente do fuso do computador de quem edita.
 */
export const TZ_HINT = 'Horário de Brasília'

/** "" → null (sem limite); "2026-12-01T09:00" → ISO UTC. */
export function localToIso(local: string): string | null {
  return local.trim() ? storeLocalToUtc(local) : null
}

export function isoToLocal(iso: string | null): string {
  return iso ? utcToStoreLocal(iso) : ''
}

const fmt = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: STORE_TIMEZONE,
})

/** "01/12/2026 09:00 → 31/12/2026 23:59", "sem início", "sem término". */
export function periodLabel(startsAt: string | null, endsAt: string | null): string {
  if (!startsAt && !endsAt) return 'Sem período definido'
  const a = startsAt ? fmt.format(new Date(startsAt)) : 'sem início'
  const b = endsAt ? fmt.format(new Date(endsAt)) : 'sem término'
  return `${a} → ${b}`
}

export type Phase = 'scheduled' | 'running' | 'ended' | 'open'

/** Situação do período no instante `now` (só informativo; a API decide o que é exibido). */
export function periodPhase(
  startsAt: string | null,
  endsAt: string | null,
  now = new Date(),
): Phase {
  const t = now.getTime()
  if (endsAt && new Date(endsAt).getTime() <= t) return 'ended'
  if (startsAt && new Date(startsAt).getTime() > t) return 'scheduled'
  if (!startsAt && !endsAt) return 'open'
  return 'running'
}

export const PHASE_LABEL: Record<Phase, { label: string; tone: Tone }> = {
  scheduled: { label: 'Agendado', tone: 'brand' },
  running: { label: 'No período', tone: 'success' },
  ended: { label: 'Encerrado', tone: 'neutral' },
  open: { label: 'Sem prazo', tone: 'neutral' },
}

export const BANNER_STATUS_LABEL: Record<string, { label: string; tone: Tone }> = {
  draft: { label: 'Rascunho', tone: 'warning' },
  published: { label: 'Publicado', tone: 'success' },
  archived: { label: 'Arquivado', tone: 'neutral' },
}

export const CAMPAIGN_STATUS_LABEL: Record<string, { label: string; tone: Tone }> = {
  draft: { label: 'Rascunho', tone: 'warning' },
  active: { label: 'Ativa', tone: 'success' },
  inactive: { label: 'Desativada', tone: 'neutral' },
  archived: { label: 'Arquivada', tone: 'neutral' },
}

export const COUPON_STATUS_LABEL: Record<string, { label: string; tone: Tone }> = {
  active: { label: 'Ativo', tone: 'success' },
  inactive: { label: 'Inativo', tone: 'warning' },
  archived: { label: 'Arquivado', tone: 'neutral' },
}

/** Endereço público da loja (para pré-visualização em nova aba). */
export const STOREFRONT_URL = (
  import.meta.env.VITE_STOREFRONT_URL ?? 'http://localhost:3000'
).replace(/\/+$/, '')

/** Inteiro opcional digitado ("" → null). Texto inválido → NaN (o schema recusa com mensagem). */
export const intOrNull = (v: string) => (v.trim() === '' ? null : Number(v))
