import { BRAND, ROLE_LABEL, type AdminIdentity, type Permission } from '@dona-linna/shared'
import { useState, type ReactNode } from 'react'
import { ADMIN_NAV, type NavItem } from '../navigation'
import { Badge, Button } from './ui'

export function AdminShell({
  identity,
  current,
  onNavigate,
  onLogout,
  extraItems = [],
  children,
}: {
  identity: AdminIdentity
  current: string
  onNavigate: (id: string) => void
  onLogout: () => Promise<void>
  extraItems?: NavItem[]
  children: ReactNode
}) {
  const [leaving, setLeaving] = useState(false)
  const allowed = (p?: Permission) => !p || identity.permissions.includes(p)
  const sections = [
    ...ADMIN_NAV,
    ...(extraItems.length > 0 ? [{ section: 'Desenvolvimento', items: extraItems }] : []),
  ]
    .map((s) => ({ ...s, items: s.items.filter((i) => allowed(i.permission)) }))
    .filter((s) => s.items.length > 0)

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
                        className={`flex min-h-10 w-full items-center justify-between gap-3 rounded-control px-2 text-left text-sm transition-colors ${
                          active
                            ? 'bg-white font-medium text-ink shadow-soft'
                            : 'text-ink hover:bg-white/70'
                        } disabled:cursor-not-allowed disabled:text-muted/80 disabled:hover:bg-transparent`}
                      >
                        {item.label}
                        {disabled && (
                          <span className="text-[0.62rem] uppercase tracking-[0.1em] text-muted">
                            {/^\d/.test(item.round!) ? `R${item.round}` : 'Em breve'}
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
        <header className="flex min-h-16 flex-wrap items-center justify-end gap-3 border-b border-line px-6 py-2">
          <div className="text-right">
            <p className="text-sm font-medium text-ink" data-testid="admin-name">
              {identity.name}
            </p>
            <p className="text-xs text-muted">{identity.email}</p>
          </div>
          <Badge tone={identity.role === 'OWNER' ? 'brand' : 'neutral'}>
            {ROLE_LABEL[identity.role]}
          </Badge>
          <Button
            variant="secondary"
            disabled={leaving}
            onClick={async () => {
              setLeaving(true)
              await onLogout()
            }}
          >
            {leaving ? 'Saindo…' : 'Sair'}
          </Button>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">{children}</main>
      </div>
    </div>
  )
}
