import { useEffect, useState } from 'react'
import { AuthProvider } from './auth/AuthContext'
import { useAuth } from './auth/context'
import { AdminShell } from './components/AdminShell'
import { findNavItem, type NavItem } from './navigation'
import { ComponentGallery } from './pages/ComponentGallery'
import { LoginPage } from './pages/LoginPage'
import { CollectionEditor, CollectionsPage } from './pages/catalog/CollectionsPage'
import { InventoryPage } from './pages/catalog/InventoryPage'
import { ProductEditor } from './pages/catalog/ProductEditor'
import { ProductsPage } from './pages/catalog/ProductsPage'
import { BannerEditor, BannersPage } from './pages/commercial/BannersPage'
import { CampaignEditor, CampaignsPage } from './pages/commercial/CampaignsPage'
import { ContentPageEditor, ContentPagesPage } from './pages/commercial/ContentPagesPage'
import { CouponEditor, CouponsPage } from './pages/commercial/CouponsPage'
import { SettingsPage } from './pages/commercial/SettingsPage'
import { AccessDenied, AdminsPage, HomePage, NotAvailable } from './pages/protected'
import { Button } from './components/ui'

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
  const { state, logout, can, retry } = useAuth()
  const [route, navigate] = useHashRoute()

  if (state.status === 'loading') {
    // Nada do painel aparece antes da validação da sessão pelo servidor.
    const reconnecting = Boolean(state.attempt)
    return (
      <div
        className="flex min-h-dvh flex-col items-center justify-center gap-3"
        role="status"
        aria-live="polite"
      >
        <span
          className="size-6 animate-spin rounded-full border-2 border-line border-t-cocoa"
          aria-hidden="true"
        />
        <span className={reconnecting ? 'text-sm text-muted' : 'sr-only'}>
          {reconnecting ? 'Conectando ao servidor…' : 'Verificando sessão…'}
        </span>
      </div>
    )
  }
  if (state.status === 'unavailable') {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-5 text-center">
        <h1 className="font-serif text-2xl italic text-ink">Servidor indisponível</h1>
        <p className="max-w-sm text-sm text-muted">
          O painel não conseguiu falar com a API. Se você acabou de iniciar o ambiente, aguarde
          alguns segundos. Se continuar, verifique se a API está em execução.
        </p>
        <Button onClick={retry}>Tentar novamente</Button>
      </main>
    )
  }
  if (state.status === 'anonymous')
    return <LoginPage {...(state.reason ? { reason: state.reason } : {})} />

  const extra: NavItem[] = showComponentGallery ? [{ id: 'componentes', label: 'Componentes' }] : []
  const home = () => navigate('inicio')
  // Rotas: "produtos", "produtos/novo", "produtos/<id>", "estoque?aba=historico"…
  const [path = '', qs = ''] = route.split('?')
  const [section = 'inicio', sub] = path.split('/')
  const query = new URLSearchParams(qs)
  let page
  if (section === 'inicio')
    page = <HomePage info={state.info} canReadCatalog={can('catalog:read')} />
  else if (section === 'componentes' && showComponentGallery) page = <ComponentGallery />
  else {
    const item = findNavItem(section)
    if (item?.permission && !can(item.permission)) page = <AccessDenied onBack={home} />
    else if (sub === 'novo' && section === 'produtos' && !can('catalog:write'))
      page = <AccessDenied onBack={home} />
    else if (sub === 'novo' && section === 'cupons' && !can('marketing:write'))
      page = <AccessDenied onBack={home} />
    else if (section === 'administradores') page = <AdminsPage />
    else if (section === 'produtos' && sub)
      page = (
        <ProductEditor
          key={sub}
          id={sub}
          onDone={() => navigate('produtos')}
          onCreated={(id) => navigate(`produtos/${id}`)}
        />
      )
    else if (section === 'produtos')
      page = <ProductsPage onOpen={(id) => navigate(`produtos/${id}`)} />
    else if (section === 'colecoes' && sub)
      page = <CollectionEditor key={sub} id={sub} onDone={() => navigate('colecoes')} />
    else if (section === 'colecoes')
      page = <CollectionsPage onOpen={(id) => navigate(`colecoes/${id}`)} />
    else if (section === 'estoque') page = <InventoryPage query={query} onNavigate={navigate} />
    else if (section === 'banners' && sub)
      page = <BannerEditor key={sub} id={sub} onDone={() => navigate('banners')} />
    else if (section === 'banners')
      page = <BannersPage onOpen={(id) => navigate(`banners/${id}`)} />
    else if (section === 'campanhas' && sub)
      page = <CampaignEditor key={sub} id={sub} onDone={() => navigate('campanhas')} />
    else if (section === 'campanhas')
      page = <CampaignsPage onOpen={(id) => navigate(`campanhas/${id}`)} />
    else if (section === 'cupons' && sub)
      page = (
        <CouponEditor
          key={sub}
          id={sub}
          onDone={() => navigate('cupons')}
          onCreated={(id) => navigate(`cupons/${id}`)}
        />
      )
    else if (section === 'cupons')
      page = (
        <CouponsPage
          onOpen={(id) => navigate(`cupons/${id}`)}
          onCreate={() => navigate('cupons/novo')}
        />
      )
    else if (section === 'configuracoes') page = <SettingsPage />
    else if (section === 'paginas' && sub)
      page = <ContentPageEditor key={sub} pageKey={sub} onDone={() => navigate('paginas')} />
    else if (section === 'paginas')
      page = <ContentPagesPage onOpen={(key) => navigate(`paginas/${key}`)} />
    else page = <NotAvailable onBack={home} />
  }

  return (
    <AdminShell
      identity={state.info.admin}
      current={section}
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
  reconnectDelays,
}: {
  showComponentGallery?: boolean
  /** Somente testes: esperas entre tentativas de reconexão com a API. */
  reconnectDelays?: number[]
}) {
  return (
    <AuthProvider {...(reconnectDelays ? { reconnectDelays } : {})}>
      <Root showComponentGallery={showComponentGallery} />
    </AuthProvider>
  )
}
