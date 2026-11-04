import '@fontsource/cormorant-garamond/500-italic.css'
import '@fontsource/jost/400.css'
import '@fontsource/jost/500.css'
import './globals.css'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { Footer } from '@/components/layout/Footer'
import { Header } from '@/components/layout/Header'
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

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="flex min-h-dvh flex-col">
        <Header />
        <main id="conteudo" className="flex-1">
          {children}
        </main>
        <Footer />
      </body>
    </html>
  )
}
