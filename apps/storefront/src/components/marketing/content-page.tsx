import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { CONTENT_PAGE_PATH, type ContentPageKey } from '@dona-linna/shared'
import { Breadcrumbs } from '@/components/ui/Breadcrumbs'
import { ButtonLink } from '@/components/ui/Button'
import { Container, Eyebrow, Ornament } from '@/components/ui/primitives'
import { ErrorState } from '@/components/ui/states'
import { api, safe } from '@/lib/api'
import { metaDescription } from '@/lib/seo'
import { readSiteConfig } from '@/lib/site'
import { ContentBlocks } from './ContentBlocks'

const load = cache((key: ContentPageKey) => safe(() => api().getPage(key)))
const loadSettings = cache(() => safe(() => api().getSettings()))

/** Metadados de uma página institucional (só existe publicada). */
export function contentPageMetadata(key: ContentPageKey) {
  return async function generateMetadata(): Promise<Metadata> {
    const res = await load(key)
    if (!res.ok) return { title: 'Página', robots: { index: false, follow: false } }
    if (!res.value) return { title: 'Página não encontrada' }
    return {
      title: res.value.title,
      description: metaDescription({
        seoDescription: null,
        description: res.value.body.replace(/^##\s*/gm, ''),
      }),
      alternates: { canonical: CONTENT_PAGE_PATH[key] },
    }
  }
}

/**
 * Página institucional publicada pelo painel (texto aprovado pela responsável pela loja).
 * Rascunho ou inexistente → 404. Nada de texto jurídico provisório.
 */
export function contentPage(key: ContentPageKey) {
  return async function ContentPage() {
    const res = await load(key)
    if (!res.ok)
      return (
        <Container className="py-16">
          <ErrorState
            action={
              <ButtonLink href={CONTENT_PAGE_PATH[key]} variant="secondary">
                Tentar novamente
              </ButtonLink>
            }
          />
        </Container>
      )
    const page = res.value
    if (!page) notFound()
    const settings = key === 'contato' ? await loadSettings() : null
    const s = settings?.ok ? settings.value : null
    const updated = new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'long',
      timeZone: 'America/Sao_Paulo',
    }).format(new Date(page.publishedAt))
    return (
      <Container className="flex flex-col gap-8 py-6 sm:py-10">
        <Breadcrumbs
          siteUrl={readSiteConfig().url}
          items={[
            { href: '/', label: 'Início' },
            { href: CONTENT_PAGE_PATH[key], label: page.title },
          ]}
        />
        <header className="flex flex-col gap-3">
          <Eyebrow>Institucional</Eyebrow>
          <h1 className="font-serif text-[2.4rem] font-medium italic leading-tight text-ink sm:text-[3rem]">
            {page.title}
          </h1>
          <Ornament />
          <p className="text-[0.8rem] text-muted">Publicado em {updated}</p>
        </header>
        <ContentBlocks body={page.body} />
        {s && (s.email || s.whatsapp || s.instagram || s.address) && (
          <section
            aria-labelledby="canais"
            className="flex flex-col gap-3 border-t border-line pt-8"
          >
            <h2
              id="canais"
              className="text-[0.78rem] font-medium uppercase tracking-[0.14em] text-cocoa"
            >
              Canais
            </h2>
            <ul className="flex flex-col gap-2 text-[0.95rem]">
              {s.email && (
                <li>
                  E-mail:{' '}
                  <a className="text-cocoa underline" href={`mailto:${s.email}`}>
                    {s.email}
                  </a>
                </li>
              )}
              {s.whatsapp && (
                <li>
                  WhatsApp:{' '}
                  <a
                    className="text-cocoa underline"
                    href={`https://wa.me/${s.whatsapp}`}
                    rel="noopener noreferrer"
                  >
                    abrir conversa
                  </a>
                </li>
              )}
              {s.instagram && (
                <li>
                  Instagram:{' '}
                  <a
                    className="text-cocoa underline"
                    href={`https://instagram.com/${s.instagram}`}
                    rel="noopener noreferrer"
                  >
                    @{s.instagram}
                  </a>
                </li>
              )}
              {s.address && <li>Endereço: {s.address}</li>}
            </ul>
          </section>
        )}
      </Container>
    )
  }
}
