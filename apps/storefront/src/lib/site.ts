/**
 * Configuração pública do site. Indexação por buscadores fica DESLIGADA por
 * padrão e só deve ser ligada (SITE_INDEXING=true) no lançamento, com domínio
 * definitivo e catálogo real publicado.
 */
export type SiteConfig = {
  url: string | null
  indexing: boolean
}

export function readSiteConfig(env: Record<string, string | undefined> = process.env): SiteConfig {
  const rawUrl = env.NEXT_PUBLIC_SITE_URL?.trim()
  let url: string | null = null
  if (rawUrl) {
    const parsed = new URL(rawUrl)
    url = parsed.origin
  }
  // Só indexa se pedido explicitamente E houver URL https definitiva.
  const indexing = env.SITE_INDEXING === 'true' && url !== null && url.startsWith('https://')
  return { url, indexing }
}

export function buildRobots(config: SiteConfig) {
  if (!config.indexing) {
    return { rules: [{ userAgent: '*', disallow: '/' }] }
  }
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: ['/sacola', '/carrinho', '/checkout', '/conta'] },
    ],
    sitemap: `${config.url}/sitemap.xml`,
    host: config.url ?? undefined,
  }
}
