import type { ButtonHTMLAttributes, ComponentProps, ReactNode, SelectHTMLAttributes } from 'react'

/* Componentes visuais do painel. Densidade maior que a loja, mesma identidade. */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

const buttonVariants: Record<Variant, string> = {
  primary: 'bg-cocoa text-white hover:bg-ink',
  secondary: 'border border-line bg-white text-ink hover:border-cocoa',
  ghost: 'text-cocoa hover:bg-rose-mist',
  danger: 'bg-danger text-white hover:bg-danger/90',
}

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-control px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${buttonVariants[variant]} ${className}`}
      {...props}
    />
  )
}

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'brand'

const badgeTones: Record<Tone, string> = {
  neutral: 'bg-rose-mist text-cocoa',
  brand: 'bg-cocoa text-white',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[0.7rem] font-medium ${badgeTones[tone]}`}
    >
      {children}
    </span>
  )
}

export function Card({
  title,
  actions,
  children,
}: {
  title?: string
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="rounded-card border border-line bg-white p-5 shadow-soft">
      {(title || actions) && (
        <header className="mb-4 flex items-center justify-between gap-3">
          {title && (
            <h2 className="text-sm font-medium uppercase tracking-[0.14em] text-cocoa">{title}</h2>
          )}
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: string
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
      <div>
        <h1 className="font-serif text-3xl font-medium italic text-ink">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions}
    </div>
  )
}

export function Alert({
  tone = 'neutral',
  title,
  children,
}: {
  tone?: Exclude<Tone, 'brand'>
  title: string
  children?: ReactNode
}) {
  const styles = {
    neutral: 'border-line bg-rose-mist/60',
    success: 'border-success/30 bg-success-soft',
    warning: 'border-warning/30 bg-warning-soft',
    danger: 'border-danger/30 bg-danger-soft',
  }[tone]
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`rounded-control border px-4 py-3 ${styles}`}
    >
      <p className="text-sm font-medium text-ink">{title}</p>
      {children && <div className="mt-1 text-sm text-muted">{children}</div>}
    </div>
  )
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-card border border-dashed border-line px-6 py-12 text-center">
      <p className="font-serif text-xl italic text-ink">{title}</p>
      {description && <p className="max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

const control =
  'block w-full min-h-10 rounded-control border border-line bg-white px-3 text-sm text-ink focus:border-cocoa focus:outline-none focus:ring-2 focus:ring-cocoa/20 aria-[invalid=true]:border-danger'

export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string
  label: string
  hint?: string
  error?: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-ink">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  )
}

export function Input(props: ComponentProps<'input'>) {
  return <input {...props} className={`${control} ${props.className ?? ''}`} />
}

export function Select({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={`${control} ${props.className ?? ''}`}>
      {children}
    </select>
  )
}

export type Column<T> = {
  key: string
  header: string
  render: (row: T) => ReactNode
  align?: 'left' | 'right'
}

/** Tabela apresentacional (sem dados próprios). */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
}: {
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T) => string
  empty: ReactNode
}) {
  if (rows.length === 0) return <>{empty}</>
  return (
    <div className="overflow-x-auto rounded-card border border-line">
      <table className="w-full min-w-[32rem] text-left text-sm">
        <thead className="bg-rose-mist/60 text-xs uppercase tracking-[0.1em] text-cocoa">
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={`px-4 py-3 font-medium ${c.align === 'right' ? 'text-right' : ''}`}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={rowKey(r)} className="hover:bg-cream">
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={`px-4 py-3 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}
                >
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Textarea(props: ComponentProps<'textarea'>) {
  return (
    <textarea
      rows={4}
      {...props}
      className={`block w-full rounded-control border border-line bg-white px-3 py-2 text-sm text-ink focus:border-cocoa focus:outline-none focus:ring-2 focus:ring-cocoa/20 aria-[invalid=true]:border-danger ${props.className ?? ''}`}
    />
  )
}

export function Checkbox({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  return (
    <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm text-ink">
      <input type="checkbox" {...props} className="size-4 accent-cocoa" />
      {label}
    </label>
  )
}

export function Spinner({ label = 'Carregando…' }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 py-6 text-sm text-muted"
    >
      <span
        className="size-5 animate-spin rounded-full border-2 border-line border-t-cocoa"
        aria-hidden="true"
      />
      {label}
    </div>
  )
}

export function Pagination({
  page,
  totalPages,
  total,
  onPage,
}: {
  page: number
  totalPages: number
  total: number
  onPage: (page: number) => void
}) {
  if (totalPages <= 1) return <p className="text-xs text-muted">{total} registro(s)</p>
  return (
    <nav
      aria-label="Paginação"
      className="flex flex-wrap items-center justify-between gap-3 text-sm"
    >
      <span className="text-muted">
        Página {page} de {totalPages} · {total} registro(s)
      </span>
      <span className="flex gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Anterior
        </Button>
        <Button variant="secondary" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          Próxima
        </Button>
      </span>
    </nav>
  )
}
