import { describe, expect, it } from 'vitest'
import { buildRobots, readSiteConfig } from '../src/lib/site'

describe('indexação do storefront', () => {
  it('fica bloqueada por padrão', () => {
    const config = readSiteConfig({})
    expect(config.indexing).toBe(false)
    expect(buildRobots(config)).toEqual({ rules: [{ userAgent: '*', disallow: '/' }] })
  })

  it('não indexa sem URL https mesmo com SITE_INDEXING=true', () => {
    expect(readSiteConfig({ SITE_INDEXING: 'true' }).indexing).toBe(false)
    expect(
      readSiteConfig({ SITE_INDEXING: 'true', NEXT_PUBLIC_SITE_URL: 'http://loja.exemplo' })
        .indexing,
    ).toBe(false)
  })

  it('libera indexação no lançamento e protege rotas privadas', () => {
    const config = readSiteConfig({
      SITE_INDEXING: 'true',
      NEXT_PUBLIC_SITE_URL: 'https://loja.exemplo/',
    })
    expect(config).toEqual({ url: 'https://loja.exemplo', indexing: true })
    const robots = buildRobots(config)
    expect(robots.sitemap).toBe('https://loja.exemplo/sitemap.xml')
    expect(robots.rules[0]).toMatchObject({
      allow: '/',
      disallow: expect.arrayContaining(['/checkout']),
    })
  })
})
