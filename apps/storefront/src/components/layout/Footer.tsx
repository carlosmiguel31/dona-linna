import Link from 'next/link'
import { BRAND } from '@dona-linna/shared'
import { companyInfo } from '@/config/store-info'
import { Container, Ornament } from '../ui/primitives'
import { StatusTag } from '../ui/states'

export function Footer() {
  const year = new Date().getFullYear()
  return (
    <footer className="border-t border-line bg-white/70">
      <Container className="grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-3">
          <p className="text-[0.85rem] font-medium uppercase tracking-[0.32em] text-cocoa">
            {BRAND.name}
          </p>
          <Ornament />
          <p className="text-sm text-muted">Bolsas femininas.</p>
        </div>

        <nav aria-label="Loja" className="flex flex-col gap-3">
          <p className="text-[0.72rem] font-medium uppercase tracking-[0.24em] text-ink">Loja</p>
          <Link href="/bolsas" className="text-sm text-muted hover:text-cocoa">
            Todas as bolsas
          </Link>
          <Link href="/colecoes" className="text-sm text-muted hover:text-cocoa">
            Coleções
          </Link>
        </nav>

        <div className="flex flex-col gap-3">
          <p className="text-[0.72rem] font-medium uppercase tracking-[0.24em] text-ink">Ajuda</p>
          {['Trocas e devoluções', 'Política de privacidade', 'Termos de uso'].map((t) => (
            <p key={t} className="flex items-center gap-2 text-sm text-muted">
              {t} <StatusTag status="pending" />
            </p>
          ))}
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
        © {year} {BRAND.name}
      </div>
    </footer>
  )
}
