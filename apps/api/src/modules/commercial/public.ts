import {
  CONTENT_PAGE_PATH,
  contentPageKeySchema,
  publicBannerQuerySchema,
  slugSchema,
  type PublicBanner,
  type PublicCampaign,
  type PublicContentPage,
  type PublicSettings,
} from '@dona-linna/shared'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { Prisma, type PrismaClient } from '../../generated/prisma/client.js'
import { notFound } from '../../lib/app-error.js'
import { loadProductSummaries } from '../catalog/queries.js'
import { createAssetUrlBuilder, toProductSummary } from '../catalog/serializers.js'
import { loadSettings } from './settings-pages.js'

const publicCache = (reply: FastifyReply) =>
  reply.header('cache-control', 'public, max-age=30, stale-while-revalidate=120')

/** Banner vigente: publicado, com imagem, dentro do período e (se tiver campanha) campanha vigente. */
const LIVE_BANNER = Prisma.sql`
  b.status = 'published' AND b.desktop_image_key IS NOT NULL AND b.image_alt IS NOT NULL
  AND (b.starts_at IS NULL OR b.starts_at <= now()) AND (b.ends_at IS NULL OR b.ends_at > now())
  AND (b.campaign_id IS NULL OR EXISTS (
    SELECT 1 FROM campaigns c WHERE c.id = b.campaign_id AND c.status = 'active'
      AND (c.starts_at IS NULL OR c.starts_at <= now()) AND (c.ends_at IS NULL OR c.ends_at > now())))`

const MAX_BANNERS = 5
const MAX_CAMPAIGN_PRODUCTS = 48

/**
 * Conteúdo comercial público — SOMENTE LEITURA. Nada de rascunhos, arquivados, vencidos,
 * campos internos, cupons ou dados de administradores.
 */
export async function commercialPublicRoutes(
  app: FastifyInstance,
  opts: { prisma: PrismaClient; assetsBaseUrl: string | undefined },
) {
  const { prisma } = opts
  const assetUrl = createAssetUrlBuilder(opts.assetsBaseUrl)

  app.get('/v1/store/banners', async (request, reply) => {
    const { placement } = publicBannerQuerySchema.parse(request.query)
    const rows = await prisma.$queryRaw<
      {
        id: string
        title: string | null
        subtitle: string | null
        cta_label: string | null
        cta_href: string | null
        desktop_image_key: string
        mobile_image_key: string | null
        image_alt: string
        placement: 'home_hero' | 'home_secondary'
      }[]
    >`
      SELECT b.id, b.title, b.subtitle, b.cta_label, b.cta_href, b.desktop_image_key, b.mobile_image_key,
             b.image_alt, b.placement
      FROM banners b
      WHERE b.placement = ${placement}::"BannerPlacement" AND ${LIVE_BANNER}
      ORDER BY b.priority DESC, b.published_at DESC NULLS LAST, b.id
      LIMIT ${MAX_BANNERS}`
    const data: PublicBanner[] = rows.map((b) => ({
      id: b.id,
      title: b.title,
      subtitle: b.subtitle,
      ctaLabel: b.cta_label,
      ctaHref: b.cta_href,
      desktopImage: { url: assetUrl(b.desktop_image_key) },
      mobileImage: b.mobile_image_key ? { url: assetUrl(b.mobile_image_key) } : null,
      imageAlt: b.image_alt,
      placement: b.placement,
    }))
    publicCache(reply)
    return { data }
  })

  app.get('/v1/store/settings', async (_request, reply) => {
    const s = await loadSettings(prisma)
    const pages = await prisma.contentPage.findMany({
      where: { status: 'published' },
      select: { key: true, title: true },
      orderBy: { key: 'asc' },
    })
    // Somente campos públicos (prefixo public*). Campos internos nunca saem daqui.
    const data: PublicSettings = {
      storeName: s.publicStoreName,
      tagline: s.publicTagline,
      about: s.publicAbout,
      email: s.publicEmail,
      whatsapp: s.publicWhatsapp,
      instagram: s.publicInstagram,
      address: s.publicAddress,
      footerNote: s.publicFooterNote,
      announcement: s.announcementActive ? s.publicAnnouncement : null,
      showPurchaseInfo: s.showPurchaseInfo,
      pages: pages.map((p) => ({ key: p.key, title: p.title, path: CONTENT_PAGE_PATH[p.key] })),
    }
    publicCache(reply)
    return { data }
  })

  app.get('/v1/store/pages/:key', async (request, reply) => {
    const { key } = z.object({ key: contentPageKeySchema }).strict().parse(request.params)
    const p = await prisma.contentPage.findFirst({ where: { key, status: 'published' } })
    if (!p || !p.publishedAt) throw notFound('Página não encontrada')
    const data: PublicContentPage = {
      key: p.key,
      title: p.title,
      body: p.body,
      publishedAt: p.publishedAt.toISOString(),
    }
    publicCache(reply)
    return { data }
  })

  async function liveCampaign(slug: string) {
    const now = new Date()
    return prisma.campaign.findFirst({
      where: {
        slug,
        status: 'active',
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      include: {
        collections: {
          where: { collection: { status: 'published' } },
          orderBy: { position: 'asc' },
          include: { collection: { select: { slug: true, name: true } } },
        },
      },
    })
  }

  app.get('/v1/store/campaigns/:slug', async (request, reply) => {
    const { slug } = z.object({ slug: slugSchema }).strict().parse(request.params)
    const c = await liveCampaign(slug)
    if (!c) throw notFound('Campanha não encontrada')
    const data: PublicCampaign = {
      slug: c.slug,
      title: c.title,
      description: c.description,
      endsAt: c.endsAt?.toISOString() ?? null,
      collections: c.collections.map((x) => x.collection),
    }
    publicCache(reply)
    return { data }
  })

  /** Bolsas da campanha: as escolhidas (na ordem do painel) + as das coleções publicadas ligadas. */
  app.get('/v1/store/campaigns/:slug/products', async (request, reply) => {
    const { slug } = z.object({ slug: slugSchema }).strict().parse(request.params)
    const c = await liveCampaign(slug)
    if (!c) throw notFound('Campanha não encontrada')
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      WITH picked AS (
        SELECT cp.product_id AS id, 0 AS grp, cp.position AS pos, 0 AS cpos FROM campaign_products cp WHERE cp.campaign_id = ${c.id}::uuid
        UNION ALL
        SELECT colp.product_id, 1, cc.position, colp.position
        FROM campaign_collections cc
        JOIN collections col ON col.id = cc.collection_id AND col.status = 'published'
        JOIN collection_products colp ON colp.collection_id = cc.collection_id
        WHERE cc.campaign_id = ${c.id}::uuid
      )
      SELECT p.id
      FROM picked x
      JOIN products p ON p.id = x.id AND p.status = 'active'
      WHERE EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.status = 'active')
      GROUP BY p.id
      ORDER BY MIN(x.grp), MIN(x.pos), MIN(x.cpos), p.id
      LIMIT ${MAX_CAMPAIGN_PRODUCTS}`
    const ids = rows.map((r) => r.id)
    const records = ids.length > 0 ? await loadProductSummaries(prisma, ids) : []
    const byId = new Map(records.map((r) => [r.id, r]))
    const data = ids.flatMap((id) => {
      const r = byId.get(id)
      return r ? [toProductSummary(r, assetUrl)] : []
    })
    publicCache(reply)
    return { data }
  })
}
