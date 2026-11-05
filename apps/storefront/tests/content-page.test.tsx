import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Páginas institucionais e campanhas: só o que foi publicado no painel (dados de TESTE). */
const state = vi.hoisted(() => ({
  page: null as unknown,
  campaign: null as unknown,
  down: false,
}))

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

vi.mock('@/lib/api', () => {
  const fail = () => Promise.reject(new Error('API fora do ar'))
  return {
    safe: async <T,>(fn: () => Promise<T>) => {
      try {
        return { ok: true, value: await fn() }
      } catch {
        return { ok: false }
      }
    },
    api: () => ({
      getPage: () => (state.down ? fail() : Promise.resolve(state.page)),
      getSettings: () => (state.down ? fail() : Promise.resolve(null)),
      getCampaign: () => (state.down ? fail() : Promise.resolve(state.campaign)),
      getCampaignProducts: () => (state.down ? fail() : Promise.resolve([])),
    }),
  }
})

beforeEach(() => {
  state.page = null
  state.campaign = null
  state.down = false
})

describe('página institucional', () => {
  it('não publicada (rascunho) → 404', async () => {
    const { contentPage } = await import('../src/components/marketing/content-page')
    await expect(contentPage('termos')()).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('publicada: título, data e corpo como texto seguro', async () => {
    state.page = {
      key: 'entrega',
      title: 'Política de entrega',
      body: '## Prazos\n<script>alert(1)</script>',
      publishedAt: '2026-11-05T15:00:00.000Z',
    }
    const { contentPage } = await import('../src/components/marketing/content-page')
    render(await contentPage('entrega')())
    expect(
      screen.getByRole('heading', { level: 1, name: 'Política de entrega' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Publicado em 5 de novembro de 2026/)).toBeInTheDocument()
    expect(document.querySelector('script')).toBeNull()
  })

  it('API fora do ar: estado de erro, sem 404', async () => {
    state.down = true
    const { contentPage } = await import('../src/components/marketing/content-page')
    render(await contentPage('sobre')())
    expect(screen.getByRole('link', { name: 'Tentar novamente' })).toHaveAttribute('href', '/sobre')
  })
})

describe('página de campanha', () => {
  const props = (slug: string) => ({ params: Promise.resolve({ slug }) })

  it('fora da vigência ou inexistente → 404', async () => {
    const { default: CampaignPage } = await import('../app/campanhas/[slug]/page')
    await expect(CampaignPage(props('encerrada-teste'))).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('slug inválido → 404 sem consultar a API', async () => {
    const { default: CampaignPage } = await import('../app/campanhas/[slug]/page')
    await expect(CampaignPage(props('../x'))).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('vigente: título e coleções, sem contador nem desconto inventado', async () => {
    state.campaign = {
      slug: 'inverno-teste',
      title: 'Inverno Teste',
      description: 'Descrição de teste.',
      collections: [{ slug: 'verao-teste', name: 'Verão Teste' }],
    }
    const { default: CampaignPage } = await import('../app/campanhas/[slug]/page')
    render(await CampaignPage(props('inverno-teste')))
    expect(screen.getByRole('heading', { level: 1, name: 'Inverno Teste' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Verão Teste' })).toHaveAttribute(
      'href',
      '/colecoes/verao-teste',
    )
    expect(document.body.textContent).not.toMatch(/%|termina em|últimas horas|desconto/i)
  })
})
