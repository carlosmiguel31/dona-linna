import Link from 'next/link'
import { CartLink } from '../cart/CartLink'
import { Container } from '../ui/primitives'
import { MobileMenu } from './MobileMenu'
import { Wordmark } from './Wordmark'

export const NAV_LINKS = [
  { href: '/', label: 'Início' },
  { href: '/bolsas', label: 'Bolsas' },
  { href: '/colecoes', label: 'Coleções' },
] as const

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" strokeLinecap="round" />
    </svg>
  )
}

function SearchForm({ id }: { id: string }) {
  return (
    <form action="/bolsas" method="get" role="search" className="relative w-full">
      <label htmlFor={id} className="sr-only">
        Buscar bolsas
      </label>
      <input
        id={id}
        name="q"
        type="search"
        placeholder="Buscar bolsas"
        maxLength={80}
        className="min-h-11 w-full rounded-full border border-line bg-white/80 pl-4 pr-11 text-sm text-ink placeholder:text-muted/70 focus:border-cocoa focus:outline-none focus:ring-2 focus:ring-cocoa/20"
      />
      <button
        type="submit"
        className="absolute right-1 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-cocoa hover:bg-rose-mist"
      >
        <SearchIcon />
        <span className="sr-only">Buscar</span>
      </button>
    </form>
  )
}

/**
 * Cabeçalho mobile-first. O menu do celular usa <details> nativo: funciona sem
 * JavaScript, é acessível por teclado e leitor de tela.
 */
export function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-cream/90 backdrop-blur supports-[backdrop-filter]:bg-cream/75">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-full focus:bg-cocoa focus:px-4 focus:py-2 focus:text-white"
      >
        Pular para o conteúdo
      </a>
      <Container className="flex h-16 items-center justify-between gap-6 sm:h-20">
        <Wordmark />

        <nav aria-label="Principal" className="hidden md:block">
          <ul className="flex items-center gap-8">
            {NAV_LINKS.map((l) => (
              <li key={l.href}>
                <Link
                  href={l.href}
                  className="text-[0.8rem] font-medium uppercase tracking-[0.2em] text-ink hover:text-cocoa"
                >
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2">
          <div className="hidden w-64 md:block">
            <SearchForm id="busca-desktop" />
          </div>
          <CartLink />
          <MobileMenu
            summary={
              <summary className="inline-flex size-11 cursor-pointer list-none items-center justify-center rounded-full text-ink hover:bg-rose-mist [&::-webkit-details-marker]:hidden">
                <span className="sr-only">Abrir menu</span>
                <svg
                  viewBox="0 0 24 24"
                  className="size-6 group-open:hidden"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  aria-hidden="true"
                >
                  <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
                </svg>
                <svg
                  viewBox="0 0 24 24"
                  className="hidden size-6 group-open:block"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  aria-hidden="true"
                >
                  <path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" />
                </svg>
              </summary>
            }
          >
            <div className="absolute inset-x-0 top-16 border-b border-line bg-cream px-5 pb-6 pt-4 shadow-lift">
              <SearchForm id="busca-mobile" />
              <nav aria-label="Principal (celular)" className="mt-4">
                <ul className="flex flex-col">
                  {NAV_LINKS.map((l) => (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        className="flex min-h-12 items-center border-b border-line/60 text-[0.85rem] font-medium uppercase tracking-[0.2em] text-ink"
                      >
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
          </MobileMenu>
        </div>
      </Container>
    </header>
  )
}
