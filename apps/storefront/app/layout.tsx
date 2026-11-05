import '@fontsource/cormorant-garamond/500-italic.css'
import '@fontsource/jost/400.css'
import '@fontsource/jost/500.css'
import './globals.css'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { Footer } from '@/components/layout/Footer'
import { AnnouncementBar } from '@/components/layout/AnnouncementBar'
import { Header } from '@/components/layout/Header'
import { api, safe } from '@/lib/api'
import { readSiteConfig } from '@/lib/site'

const site = readSiteConfig()

export const metadata: Metadata = {
  title: { default: 'Dona Linna | Bolsas femininas', template: '%s | Dona Linna' },
  description: 'Loja virtual Dona Linna: bolsas femininas.',
  ...(site.url ? { metadataBase: new URL(site.url) } : {}),
  robots: site.indexing ? { index: true, follow: true } : { index: false, follow: false },
  openGraph: { siteName: 'Dona Linna', locale: 'pt_BR', type: 'website' },
}

export const viewport: Viewport = {
  themeColor: '#efddd3',
  colorScheme: 'light',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Configurações públicas do painel (aviso e rodapé). API fora do ar: layout segue sem elas.
  const settings = await safe(() => api().getSettings())
  const s = settings.ok ? settings.value : null
  return (
    <html lang="pt-BR">
      <body className="flex min-h-dvh flex-col">
        <AnnouncementBar text={s?.announcement ?? null} />
        <Header />
        <main id="conteudo" className="flex-1">
          {children}
        </main>
        <Footer settings={s} />
      </body>
    </html>
  )
}
