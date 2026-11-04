import '@fontsource/cormorant-garamond/500-italic.css'
import '@fontsource/jost/400.css'
import '@fontsource/jost/500.css'
import './globals.css'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { readSiteConfig } from '@/lib/site'

const site = readSiteConfig()

export const metadata: Metadata = {
  title: { default: 'Dona Linna | Bolsas femininas', template: '%s | Dona Linna' },
  description: 'Loja virtual Dona Linna: bolsas femininas.',
  ...(site.url ? { metadataBase: new URL(site.url) } : {}),
  robots: site.indexing ? { index: true, follow: true } : { index: false, follow: false },
}

export const viewport: Viewport = {
  themeColor: '#efddd3',
  colorScheme: 'light',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  )
}
