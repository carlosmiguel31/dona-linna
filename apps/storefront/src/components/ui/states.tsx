import type { ReactNode } from 'react'
import { STATUS_LABEL, type InfoStatus } from '@/config/store-info'
import { Ornament } from './primitives'

/** Estado vazio: explica o que aconteceu e oferece o próximo passo. */
export function EmptyState({
  title,
  description,
  action,
  compact = false,
}: {
  title: string
  description?: ReactNode
  action?: ReactNode
  compact?: boolean
}) {
  return (
    <div
      role="status"
      className={`flex flex-col items-center gap-3 rounded-card border border-dashed border-line bg-white/60 text-center ${compact ? 'px-6 py-8' : 'px-6 py-14'}`}
    >
      <Ornament />
      <p className="font-serif text-2xl italic text-ink">{title}</p>
      {description && <p className="max-w-md text-sm leading-relaxed text-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

/** Erro recuperável (ex.: API fora do ar): não culpa a cliente e sugere tentar de novo. */
export function ErrorState({
  title = 'Não foi possível carregar agora',
  description = 'Estamos com uma instabilidade momentânea. Tente novamente em alguns instantes.',
  action,
}: {
  title?: string
  description?: ReactNode
  action?: ReactNode
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 rounded-card bg-danger-soft/60 px-6 py-12 text-center"
    >
      <p className="font-serif text-2xl italic text-danger">{title}</p>
      <p className="max-w-md text-sm leading-relaxed text-ink">{description}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

/** Marca, de forma explícita, informações ainda não confirmadas ou não disponíveis. */
export function StatusTag({ status }: { status: InfoStatus }) {
  if (status === 'confirmed') return null
  const cls =
    status === 'pending'
      ? 'bg-warning-soft text-warning ring-warning/30'
      : 'bg-rose-mist text-cocoa ring-line'
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[0.62rem] font-medium uppercase tracking-[0.14em] ring-1 ${cls}`}
    >
      {STATUS_LABEL[status]}
    </span>
  )
}

/** Espaço reservado para conteúdo que a loja ainda precisa fornecer (nunca inventado). */
export function ContentPlaceholder({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div
      data-placeholder="true"
      className="flex flex-col items-center gap-2 rounded-card border-2 border-dashed border-warning/40 bg-warning-soft/40 px-6 py-10 text-center"
    >
      <StatusTag status="pending" />
      <p className="text-sm font-medium text-warning">{label}</p>
      {children && (
        <div className="max-w-md text-[0.8rem] leading-relaxed text-ink/80">{children}</div>
      )}
    </div>
  )
}
