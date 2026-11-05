import { useEffect, useState } from 'react'
import { AuthProvider } from './auth/AuthContext'
import { useAuth } from './auth/context'
import { AdminShell } from './components/AdminShell'
import { findNavItem, type NavItem } from './navigation'
import { ComponentGallery } from './pages/ComponentGallery'
import { LoginPage } from './pages/LoginPage'
import { AccessDenied, AdminsPage, HomePage, NotAvailable } from './pages/protected'

/** Rota simples por hash (#/administradores). Nunca carrega sessão ou token pela URL. */
function useHashRoute(): [string, (id: string) => void] {
  const read = () => window.location.hash.replace(/^#\/?/, '') || 'inicio'
  const [route, setRoute] = useState(read)
  useEffect(() => {
    const onChange = () => setRoute(read())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return [route, (id) => (window.location.hash = id === 'inicio' ? '' : `/${id}`)]
}

function Root({ showComponentGallery }: { showComponentGallery: boolean }) {
  const { state, logout, can } = useAuth()
  const [route, navigate] = useHashRoute()

  if (state.status === 'loading') {
    // Nada do painel aparece antes da validação da sessão pelo servidor.
    return (
      <div className="flex min-h-dvh items-center justify-center" role="status" aria-live="polite">
        <span
          className="size-6 animate-spin rounded-full border-2 border-line border-t-cocoa"
          aria-hidden="true"
        />
        <span className="sr-only">Verificando sessão…</span>
      </div>
    )
  }
  if (state.status === 'anonymous')
    return <LoginPage {...(state.reason ? { reason: state.reason } : {})} />

  const extra: NavItem[] = showComponentGallery ? [{ id: 'componentes', label: 'Componentes' }] : []
  const home = () => navigate('inicio')
  let page
  if (route === 'inicio') page = <HomePage info={state.info} canReadCatalog={can('catalog:read')} />
  else if (route === 'componentes' && showComponentGallery) page = <ComponentGallery />
  else {
    const item = findNavItem(route)
    if (item?.permission && !can(item.permission)) page = <AccessDenied onBack={home} />
    else if (route === 'administradores') page = <AdminsPage />
    else page = <NotAvailable onBack={home} />
  }

  return (
    <AdminShell
      identity={state.info.admin}
      current={route}
      onNavigate={navigate}
      onLogout={logout}
      extraItems={extra}
    >
      {page}
    </AdminShell>
  )
}

export function App({
  showComponentGallery = import.meta.env.DEV,
}: {
  showComponentGallery?: boolean
}) {
  return (
    <AuthProvider>
      <Root showComponentGallery={showComponentGallery} />
    </AuthProvider>
  )
}
