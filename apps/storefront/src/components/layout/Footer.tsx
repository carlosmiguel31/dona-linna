import Link from 'next/link'
import { BRAND, CONTENT_PAGE_PATH, type PublicSettings } from '@dona-linna/shared'
import { companyInfo } from '@/config/store-info'
import { Container, Ornament } from '../ui/primitives'
import { StatusTag } from '../ui/states'

/** Páginas de ajuda do rodapé: link quando publicadas; "A confirmar" enquanto não houver texto aprovado. */
const HELP_PAGES = [
  { key: 'trocas_devolucoes', label: 'Trocas e devoluções' },
  { key: 'entrega', label: 'Política de entrega' },
  { key: 'privacidade', label: 'Política de privacidade' },
  { key: 'termos', label: 'Termos de uso' },
] as const

/**
 * Rodapé. `settings` vem da API (configurações públicas aprovadas no painel); sem elas
 * (API fora do ar), mostra só o essencial — nada é inventado.
 */
export function Footer({ settings = null }: { settings?: PublicSettings | null }) {
  const year = new Date().getFullYear()
  const name = settings?.storeName ?? BRAND.name
  const published = new Set(settings?.pages.map((p) => p.key) ?? [])
  const contacts = [
    settings?.email && { label: settings.email, href: `mailto:${settings.email}` },
    settings?.whatsapp && { label: 'WhatsApp', href: `https://wa.me/${settings.whatsapp}` },
    settings?.instagram && {
      label: `@${settings.instagram}`,
      href: `https://instagram.com/${settings.instagram}`,
    },
  ].filter(Boolean) as { label: string; href: string }[]
  return (
    <footer className="border-t border-line bg-white/70">
      <Container className="grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-3">
          <p className="text-[0.85rem] font-medium uppercase tracking-[0.32em] text-cocoa">
            {name}
          </p>
          <Ornament />
          <p className="text-sm text-muted">{settings?.tagline ?? 'Bolsas femininas.'}</p>
          {settings?.footerNote && <p className="text-sm text-muted">{settings.footerNote}</p>}
          {contacts.length > 0 && (
            <ul className="flex flex-col gap-1.5" aria-label="Contato">
              {contacts.map((c) => (
                <li key={c.href}>
                  <a
                    href={c.href}
                    rel="noopener noreferrer"
                    className="text-sm text-muted hover:text-cocoa"
                  >
                    {c.label}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        <nav aria-label="Loja" className="flex flex-col gap-3">
          <p className="text-[0.72rem] font-medium uppercase tracking-[0.24em] text-ink">Loja</p>
          <Link href="/bolsas" className="text-sm text-muted hover:text-cocoa">
            Todas as bolsas
          </Link>
          <Link href="/colecoes" className="text-sm text-muted hover:text-cocoa">
            Coleções
          </Link>
          {published.has('sobre') && (
            <Link href={CONTENT_PAGE_PATH.sobre} className="text-sm text-muted hover:text-cocoa">
              Sobre a {name}
            </Link>
          )}
          {published.has('contato') && (
            <Link href={CONTENT_PAGE_PATH.contato} className="text-sm text-muted hover:text-cocoa">
              Contato
            </Link>
          )}
        </nav>

        <div className="flex flex-col gap-3">
          <p className="text-[0.72rem] font-medium uppercase tracking-[0.24em] text-ink">Ajuda</p>
          {HELP_PAGES.map((p) =>
            published.has(p.key) ? (
              <Link
                key={p.key}
                href={CONTENT_PAGE_PATH[p.key]}
                className="text-sm text-muted hover:text-cocoa"
              >
                {p.label}
              </Link>
            ) : (
              <p key={p.key} className="flex items-center gap-2 text-sm text-muted">
                {p.label} <StatusTag status="pending" />
              </p>
            ),
          )}
        </div>

        <div className="flex flex-col gap-3">
          <p className="text-[0.72rem] font-medium uppercase tracking-[0.24em] text-ink">
            Dados da empresa
          </p>
          {companyInfo.status === 'pending' ? (
            <p className="flex flex-col items-start gap-2 text-sm text-muted">
              <StatusTag status="pending" />
              Razão social, CNPJ, endereço e contato (obrigatórios por lei) serão exibidos aqui.
            </p>
          ) : (
            <address className="text-sm not-italic text-muted">
              {companyInfo.legalName}
              <br />
              CNPJ {companyInfo.cnpj}
              <br />
              {companyInfo.address}
            </address>
          )}
        </div>
      </Container>
      <div className="border-t border-line/70 py-5 text-center text-[0.75rem] text-muted">
        © {year} {name}
      </div>
    </footer>
  )
}
