'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useRef, type ReactNode } from 'react'

/**
 * Menu do celular em <details> (funciona sem JavaScript). Com JavaScript: fecha ao navegar
 * e com a tecla Esc, devolvendo o foco ao botão do menu.
 */
export function MobileMenu({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  const pathname = usePathname()
  useEffect(() => {
    if (ref.current) ref.current.open = false
  }, [pathname])
  useEffect(() => {
    const el = ref.current
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && el?.open) {
        el.open = false
        el.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return (
    <details ref={ref} className="group md:hidden">
      {summary}
      {children}
    </details>
  )
}
