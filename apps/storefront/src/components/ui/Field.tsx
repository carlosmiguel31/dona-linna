import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'

const control =
  'block w-full min-h-12 rounded-control border border-line bg-white px-4 text-[0.95rem] text-ink placeholder:text-muted/70 transition-colors focus:border-cocoa focus:outline-none focus:ring-2 focus:ring-cocoa/20 aria-[invalid=true]:border-danger aria-[invalid=true]:ring-danger/20'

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
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        className="text-[0.78rem] font-medium uppercase tracking-[0.14em] text-cocoa"
      >
        {label}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-[0.78rem] text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[0.78rem] text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${control} ${className}`} {...props} />
}

export function Select({
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select className={`${control} appearance-none pr-10 ${className}`} {...props}>
        {children}
      </select>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs text-cocoa"
      >
        ▾
      </span>
    </div>
  )
}

export function Checkbox({
  label,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="inline-flex min-h-12 cursor-pointer items-center gap-3 text-[0.95rem] text-ink">
      <input type="checkbox" className="size-5 rounded border-line accent-cocoa" {...props} />
      {label}
    </label>
  )
}
