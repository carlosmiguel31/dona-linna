import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { PublicBanner, PublicSettings } from '@dona-linna/shared'
import { AnnouncementBar } from '../src/components/layout/AnnouncementBar'
import { Footer } from '../src/components/layout/Footer'
import { BannerHero } from '../src/components/marketing/BannerHero'
import { ContentBlocks } from '../src/components/marketing/ContentBlocks'
import { SmartLink } from '../src/components/marketing/SmartLink'

/** Conteúdo comercial na vitrine (dados de TESTE). */
const banner = (over: Partial<PublicBanner> = {}): PublicBanner => ({
  id: 'b1',
  title: 'Primeiro Teste',
  subtitle: null,
  ctaLabel: 'Ver bolsas',
  ctaHref: '/bolsas',
  desktopImage: { url: 'http://fotos.teste/d.webp' },
  mobileImage: null,
  imageAlt: 'Foto de teste 1',
  placement: 'home_hero',
  ...over,
})

const settings = (over: Partial<PublicSettings> = {}): PublicSettings => ({
  storeName: 'Dona Linna',
  tagline: null,
  about: null,
  email: null,
  whatsapp: null,
  instagram: null,
  address: null,
  footerNote: null,
  announcement: null,
  showPurchaseInfo: true,
  pages: [],
  ...over,
})

describe('BannerHero', () => {
  it('um banner: sem controles de carrossel', () => {
    render(<BannerHero banners={[banner()]} />)
    expect(screen.getByRole('heading', { name: 'Primeiro Teste' })).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('vários banners: troca manual por botões, sem autoplay, com anúncio acessível', () => {
    render(
      <BannerHero
        banners={[banner(), banner({ id: 'b2', title: 'Segundo Teste', imageAlt: 'Foto 2' })]}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Primeiro Teste' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Segundo Teste' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Próximo destaque' }))
    expect(screen.getByRole('heading', { name: 'Segundo Teste' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ver destaque 2 de 2' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    expect(screen.getByText(/Destaque 2 de 2: Segundo Teste/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Próximo destaque' }))
    expect(screen.getByRole('heading', { name: 'Primeiro Teste' })).toBeInTheDocument()
  })

  it('CTA com destino perigoso não vira link; texto é texto, não HTML', () => {
    render(
      <BannerHero
        banners={[
          banner({ title: '<img src=x onerror=alert(1)>', ctaHref: 'javascript:alert(1)' }),
        ]}
      />,
    )
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByRole('heading')).toHaveTextContent('<img src=x onerror=alert(1)>')
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })

  it('sem banners: nada renderizado', () => {
    const { container } = render(<BannerHero banners={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('SmartLink', () => {
  it.each([
    ['javascript:alert(1)'],
    ['JaVaScRiPt:alert(1)'],
    ['data:text/html,x'],
    ['//evil.teste'],
    ['http://inseguro.teste'],
    ['/\\evil'],
  ])('recusa %s', (href) => {
    render(<SmartLink href={href}>x</SmartLink>)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('interno e externo https', () => {
    render(
      <>
        <SmartLink href="/colecoes/verao">Interno</SmartLink>
        <SmartLink href="https://instagram.com/teste">Externo</SmartLink>
      </>,
    )
    expect(screen.getByRole('link', { name: 'Interno' })).toHaveAttribute('href', '/colecoes/verao')
    const ext = screen.getByRole('link', { name: 'Externo' })
    expect(ext).toHaveAttribute('rel', 'noopener noreferrer')
  })
})

describe('ContentBlocks', () => {
  it('títulos, listas e parágrafos; HTML vira texto (sem XSS)', () => {
    render(
      <ContentBlocks
        body={'## Prazos\n- Item um\n- Item dois\n\n<script>alert(1)</script> <b>negrito</b>'}
      />,
    )
    expect(screen.getByRole('heading', { level: 2, name: 'Prazos' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(document.querySelector('script')).toBeNull()
    expect(document.querySelector('b')).toBeNull()
    expect(document.body.textContent).toContain('<script>alert(1)</script>')
  })
})

describe('rodapé e aviso com configurações', () => {
  it('mostra só os contatos cadastrados e links das páginas publicadas', () => {
    render(
      <Footer
        settings={settings({
          email: 'contato@teste.local',
          instagram: 'donalinna.teste',
          pages: [{ key: 'entrega', title: 'Entrega', path: '/politica-de-entrega' }],
        })}
      />,
    )
    expect(screen.getByRole('link', { name: /contato@teste\.local/ })).toHaveAttribute(
      'href',
      'mailto:contato@teste.local',
    )
    expect(screen.getByRole('link', { name: /Política de entrega/ })).toHaveAttribute(
      'href',
      '/politica-de-entrega',
    )
    // Não publicada → continua "A confirmar", sem link.
    expect(screen.queryByRole('link', { name: /Termos de uso/ })).not.toBeInTheDocument()
    expect(screen.getAllByText('A confirmar').length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: /wa\.me|WhatsApp/ })).not.toBeInTheDocument()
  })

  it('aviso da loja é texto puro', () => {
    render(<AnnouncementBar text="<b>Aviso</b> de teste" />)
    expect(screen.getByRole('complementary', { name: 'Aviso da loja' })).toHaveTextContent(
      '<b>Aviso</b> de teste',
    )
    expect(document.querySelector('aside b')).toBeNull()
  })
})
