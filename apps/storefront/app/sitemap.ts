import type { MetadataRoute } from 'next'
import { api, safe } from '@/lib/api'
import { readSiteConfig } from '@/lib/site'

export const dynamic = 'force-dynamic'

/** Sitemap só é publicado com indexação ligada e URL definitiva. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = readSiteConfig()
  if (!site.indexing || !site.url) return []
  const base = site.url
  const entries: MetadataRoute.Sitemap = [
    { url: `${base}/`, changeFrequency: 'weekly', priority: 1 },
    { url: `${base}/bolsas`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${base}/colecoes`, changeFrequency: 'weekly', priority: 0.6 },
  ]
  // Páginas institucionais: só as publicadas (aprovadas no painel).
  const settings = await safe(() => api().getSettings())
  if (settings.ok)
    for (const page of settings.value.pages)
      entries.push({ url: `${base}${page.path}`, changeFrequency: 'monthly', priority: 0.3 })
  const collections = await safe(() => api().listCollections())
  if (collections.ok) {
    for (const c of collections.value.filter((c) => c.productCount > 0)) {
      entries.push({ url: `${base}/colecoes/${c.slug}`, changeFrequency: 'weekly', priority: 0.6 })
    }
  }
  for (let page = 1; page <= 50; page++) {
    const res = await safe(() =>
      api().listProducts(
        new URLSearchParams({ page: String(page), pageSize: '48', sort: 'newest' }),
      ),
    )
    if (!res.ok) break
    for (const p of res.value.data)
      entries.push({ url: `${base}/bolsas/${p.slug}`, changeFrequency: 'weekly', priority: 0.8 })
    if (page >= res.value.pagination.totalPages) break
  }
  return entries
}
