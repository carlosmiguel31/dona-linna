import { BRAND } from '@dona-linna/shared'
import type { ReactNode } from 'react'
import { ADMIN_NAV, type NavItem } from '../navigation'

export function AdminShell({
  current,
  onNavigate,
  extraItems = [],
  children,
}: {
  current: string
  onNavigate: (id: string) => void
  extraItems?: NavItem[]
  children: ReactNode
}) {
  const sections =
    extraItems.length > 0
      ? [...ADMIN_NAV, { section: 'Desenvolvimento', items: extraItems }]
      : ADMIN_NAV
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_1fr]">
      <aside className="border-b border-line bg-cream lg:min-h-dvh lg:border-b-0 lg:border-r">
        <div className="flex h-16 items-center gap-3 px-5">
          <span className="text-[0.8rem] font-medium uppercase tracking-[0.32em] text-cocoa">
            {BRAND.name}
          </span>
          <span className="rounded-full bg-rose-light px-2 py-0.5 text-[0.65rem] uppercase tracking-[0.14em] text-cocoa">
            Admin
          </span>
        </div>
        <nav
          aria-label="Administração"
          className="flex gap-6 overflow-x-auto px-3 pb-4 lg:flex-col lg:gap-5 lg:overflow-visible"
        >
          {sections.map((s) => (
            <div key={s.section} className="min-w-max lg:min-w-0">
              <p className="px-2 pb-1 text-[0.65rem] font-medium uppercase tracking-[0.2em] text-muted">
                {s.section}
              </p>
              <ul className="flex gap-1 lg:flex-col">
                {s.items.map((item) => {
                  const disabled = Boolean(item.round)
                  const active = item.id === current
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        disabled={disabled}
                        aria-disabled={disabled || undefined}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => onNavigate(item.id)}
                        className={`flex w-full min-h-10 items-center justify-between gap-3 rounded-control px-2 text-left text-sm transition-colors ${
                          active
                            ? 'bg-white font-medium text-ink shadow-soft'
                            : 'text-ink hover:bg-white/70'
                        } disabled:cursor-not-allowed disabled:text-muted/80 disabled:hover:bg-transparent`}
                      >
                        {item.label}
                        {disabled && (
                          <span className="text-[0.62rem] uppercase tracking-[0.1em] text-muted">
                            R{item.round}
                          </span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="flex h-16 items-center justify-end border-b border-line px-6">
          <p className="text-xs text-muted">Sem sessão · autenticação na Rodada 01.B</p>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">{children}</main>
      </div>
    </div>
  )
}
