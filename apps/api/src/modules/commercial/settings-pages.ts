import {
  CONTENT_PAGE_PATH,
  hasPermission,
  adminContentPageUpdateSchema,
  adminContentPublishSchema,
  adminSettingsSchema,
  contentPageKeySchema,
  type AdminContentPage,
  type AdminSettings,
} from '@dona-linna/shared'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Prisma } from '../../generated/prisma/client.js'
import { AppError, notFound } from '../../lib/app-error.js'
import { actorOf, type AdminCatalogDeps } from '../admin-catalog/context.js'
import { auditChange } from '../auth/audit.js'
import { requirePermission, requireSession } from '../auth/plugin.js'

const keyParams = z.object({ key: contentPageKeySchema }).strict()
const conflict = (m: string) => new AppError(409, 'CONFLICT', m)

/** Garante a linha única de configurações (a migration já cria; defesa extra). */
export async function loadSettings(prisma: AdminCatalogDeps['prisma']) {
  return prisma.storeSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } })
}

type SettingsRecord = Awaited<ReturnType<typeof loadSettings>>
/** Campos internos só para quem pode alterar configurações (OWNER). */
const toAdminSettings = (s: SettingsRecord, internal: boolean): AdminSettings => ({
  publicStoreName: s.publicStoreName,
  publicTagline: s.publicTagline,
  publicAbout: s.publicAbout,
  publicEmail: s.publicEmail,
  publicWhatsapp: s.publicWhatsapp,
  publicInstagram: s.publicInstagram,
  publicAddress: s.publicAddress,
  publicFooterNote: s.publicFooterNote,
  publicAnnouncement: s.publicAnnouncement,
  announcementActive: s.announcementActive,
  showPurchaseInfo: s.showPurchaseInfo,
  internalVisible: internal,
  internalNotificationEmail: internal ? s.internalNotificationEmail : null,
  internalNotes: internal ? s.internalNotes : null,
  updatedAt: s.updatedAt.toISOString(),
})

const pageInclude = { approvedBy: { select: { id: true, name: true } } } as const
type PageRecord = Prisma.ContentPageGetPayload<{ include: typeof pageInclude }>
const toAdminPage = (p: PageRecord): AdminContentPage => ({
  key: p.key,
  path: CONTENT_PAGE_PATH[p.key],
  title: p.title,
  body: p.body,
  status: p.status,
  publishedAt: p.publishedAt?.toISOString() ?? null,
  approvedAt: p.approvedAt?.toISOString() ?? null,
  approvedBy: p.approvedBy,
  updatedAt: p.updatedAt.toISOString(),
})

/**
 * Configurações e páginas institucionais: leitura para todos os papéis (settings:read);
 * qualquer alteração só OWNER (settings:write). Nenhum segredo/credencial é guardado aqui.
 */
export async function adminSettingsRoutes(app: FastifyInstance, deps: AdminCatalogDeps) {
  const { prisma, notify } = deps
  const session = requireSession(deps)
  const read = [session, requirePermission(deps, 'settings:read')]
  const write = [session, requirePermission(deps, 'settings:write')]

  app.get('/v1/admin/settings', { preHandler: read }, async (request) => ({
    data: toAdminSettings(
      await loadSettings(prisma),
      hasPermission(actorOf(request).role, 'settings:write'),
    ),
  }))

  app.put('/v1/admin/settings', { preHandler: write }, async (request) => {
    const input = adminSettingsSchema.parse(request.body)
    const before = await loadSettings(prisma)
    const s = await prisma.storeSettings.update({ where: { id: 1 }, data: input })
    // Auditoria registra QUAIS campos mudaram (não os valores de campos internos).
    const changed = (Object.keys(input) as (keyof typeof input)[]).filter(
      (k) => input[k] !== undefined && before[k] !== s[k],
    )
    await auditChange(prisma, request, actorOf(request).id, 'settings_updated', {
      fields: changed.join(',') || 'nenhum',
    })
    if (
      changed.some(
        (k) => k.startsWith('public') || k === 'announcementActive' || k === 'showPurchaseInfo',
      )
    )
      notify('settings_updated')
    return { data: toAdminSettings(s, true) }
  })

  app.get('/v1/admin/pages', { preHandler: read }, async () => {
    const rows = await prisma.contentPage.findMany({
      include: pageInclude,
      orderBy: { key: 'asc' },
    })
    return { data: rows.map(toAdminPage) }
  })

  async function load(key: z.infer<typeof contentPageKeySchema>) {
    const p = await prisma.contentPage.findUnique({ where: { key }, include: pageInclude })
    if (!p) throw notFound('Página não encontrada')
    return p
  }

  app.get('/v1/admin/pages/:key', { preHandler: read }, async (request) => {
    const { key } = keyParams.parse(request.params)
    return { data: toAdminPage(await load(key)) }
  })

  /** Texto publicado não é editado no lugar: retire da loja, edite e aprove de novo. */
  app.patch('/v1/admin/pages/:key', { preHandler: write }, async (request) => {
    const { key } = keyParams.parse(request.params)
    const input = adminContentPageUpdateSchema.parse(request.body)
    const current = await load(key)
    if (current.status === 'published')
      throw conflict(
        'Esta página está publicada. Retire da loja para editar e publique de novo após a aprovação.',
      )
    const p = await prisma.contentPage.update({ where: { key }, data: input, include: pageInclude })
    await auditChange(prisma, request, actorOf(request).id, 'content_page_updated', {
      page: key,
      fields: Object.keys(input).join(','),
    })
    return { data: toAdminPage(p) }
  })

  app.post('/v1/admin/pages/:key/publish', { preHandler: write }, async (request) => {
    const { key } = keyParams.parse(request.params)
    adminContentPublishSchema.parse(request.body ?? {})
    const current = await load(key)
    if (current.status === 'published') return { data: toAdminPage(current) }
    if (!current.body.trim()) throw conflict('Escreva o texto aprovado antes de publicar.')
    const actor = actorOf(request)
    const now = new Date()
    const p = await prisma.contentPage.update({
      where: { key },
      data: { status: 'published', publishedAt: now, approvedAt: now, approvedById: actor.id },
      include: pageInclude,
    })
    await auditChange(prisma, request, actor.id, 'content_page_status_changed', {
      page: key,
      from: 'draft',
      to: 'published',
      approvalConfirmed: true,
    })
    notify('content_page_published')
    return { data: toAdminPage(p) }
  })

  app.post('/v1/admin/pages/:key/unpublish', { preHandler: write }, async (request) => {
    const { key } = keyParams.parse(request.params)
    const current = await load(key)
    if (current.status === 'draft') return { data: toAdminPage(current) }
    const p = await prisma.contentPage.update({
      where: { key },
      data: { status: 'draft', publishedAt: null, approvedAt: null, approvedById: null },
      include: pageInclude,
    })
    await auditChange(prisma, request, actorOf(request).id, 'content_page_status_changed', {
      page: key,
      from: 'published',
      to: 'draft',
    })
    notify('content_page_unpublished')
    return { data: toAdminPage(p) }
  })
}
