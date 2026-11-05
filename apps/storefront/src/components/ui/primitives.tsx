import type { ReactNode } from 'react'

export function Container({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return <div className={`mx-auto w-full max-w-6xl px-5 sm:px-8 ${className}`}>{children}</div>
}

/** Ornamento da marca: dois traços finos com losango central. */
export function Ornament({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-3 ${className}`} aria-hidden="true">
      <span className="h-px w-8 bg-rose-burnt/60" />
      <span className="size-1.5 rotate-45 bg-rose-burnt/80" />
      <span className="h-px w-8 bg-rose-burnt/60" />
    </span>
  )
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="text-[0.72rem] font-medium uppercase tracking-[0.32em] text-cocoa">{children}</p>
  )
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  align = 'left',
  as: Tag = 'h2',
  id,
}: {
  /** id do título (para aria-labelledby da seção apontar só para ele). */
  id?: string
  eyebrow?: string
  title: string
  description?: ReactNode
  align?: 'left' | 'center'
  as?: 'h1' | 'h2'
}) {
  const center = align === 'center'
  return (
    <div className={`flex flex-col gap-3 ${center ? 'items-center text-center' : ''}`}>
      {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
      <Tag
        id={id}
        className="font-serif text-[2rem] font-medium italic leading-tight text-ink sm:text-[2.5rem]"
      >
        {title}
      </Tag>
      {center && <Ornament />}
      {description && (
        <p className="max-w-xl text-[0.95rem] leading-relaxed text-muted">{description}</p>
      )}
    </div>
  )
}

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'brand'

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-white/90 text-cocoa ring-1 ring-line',
  brand: 'bg-cocoa text-white',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
}

export function Badge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: ReactNode
  tone?: BadgeTone
  className?: string
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[0.66rem] font-medium uppercase tracking-[0.16em] ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      className={`animate-shimmer rounded-card bg-rose-light/70 ${className}`}
      aria-hidden="true"
    />
  )
}
