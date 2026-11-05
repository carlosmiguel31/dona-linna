import { z } from 'zod'
import { SLUG_PATTERN } from './catalog.js'
import { LIMITS } from './limits.js'

/**
 * Administração comercial (Rodada 03): banners, campanhas, cupons, configurações e
 * conteúdo institucional. Regras espelhadas nos CHECKs da migration 20261106120000.
 * Nada aqui altera preço ou estoque.
 */

// --- Fuso horário -------------------------------------------------------------

/** Fuso da loja. Datas ficam em UTC no banco; o painel mostra e recebe neste fuso. */
export const STORE_TIMEZONE = 'America/Sao_Paulo'

/** Diferença (ms) entre o horário local em `timeZone` e UTC no instante `date`. */
function tzOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date)
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value)
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  )
  return asUtc - Math.floor(date.getTime() / 1000) * 1000
}

/**
 * "2026-12-01T09:00" no fuso da loja → ISO UTC ("2026-12-01T12:00:00.000Z").
 * Funciona inclusive se houver horário de verão (recalcula o deslocamento no instante final).
 */
export function storeLocalToUtc(local: string, timeZone = STORE_TIMEZONE): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local)
  if (!m) throw new Error(`Data/hora inválida: "${local}"`)
  const [, y, mo, d, h, mi] = m.map(Number) as unknown as number[]
  const guess = Date.UTC(y!, mo! - 1, d!, h!, mi!)
  const first = guess - tzOffsetMs(new Date(guess), timeZone)
  const final = guess - tzOffsetMs(new Date(first), timeZone)
  return new Date(final).toISOString()
}

/** ISO UTC → "2026-12-01T09:00" no fuso da loja (para campos datetime-local). */
export function utcToStoreLocal(iso: string, timeZone = STORE_TIMEZONE): string {
  const date = new Date(iso)
  const local = new Date(date.getTime() + tzOffsetMs(date, timeZone))
  return local.toISOString().slice(0, 16)
}

/** Vigência: início <= agora < término (limites ausentes = sem limite). */
export function isWithinPeriod(
  period: { startsAt: string | Date | null; endsAt: string | Date | null },
  now: Date = new Date(),
): boolean {
  const t = now.getTime()
  const start = period.startsAt ? new Date(period.startsAt).getTime() : -Infinity
  const end = period.endsAt ? new Date(period.endsAt).getTime() : Infinity
  return start <= t && t < end
}

// --- Links seguros (em links.ts, sem dependências: podem ir ao navegador) ---------------

export { isExternalHref, isSafeHref } from './links.js'
import { isSafeHref } from './links.js'

// --- Campos comuns ------------------------------------------------------------

const uuid = z.uuid({ error: 'Identificador inválido' })
/** Texto opcional: vazio vira null (limpa o campo). */
const optText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label}: até ${max} caracteres`)
    .nullable()
    .optional()
    .transform((v) => (v ? v : v === undefined ? undefined : null))
const reqText = (max: number, label: string) =>
  z
    .string({ error: `${label} obrigatório` })
    .trim()
    .min(1, `${label} obrigatório`)
    .max(max, `${label}: até ${max} caracteres`)

/** Instante com fuso explícito (ISO 8601). O painel converte do fuso da loja antes de enviar. */
const instant = z.iso.datetime({ offset: true, error: 'Data/hora inválida' }).nullable().optional()

const periodRefinement = <T extends { startsAt?: string | null; endsAt?: string | null }>(v: T) =>
  !v.startsAt || !v.endsAt || new Date(v.endsAt).getTime() > new Date(v.startsAt).getTime()
const periodError = { path: ['endsAt'], message: 'O término precisa ser depois do início' }

const safeHref = z
  .string()
  .trim()
  .max(500)
  .refine(isSafeHref, 'Use um caminho da loja (ex.: /bolsas) ou um endereço https://')

// --- Banners --------------------------------------------------------------------

export const BANNER_PLACEMENTS = ['home_hero', 'home_secondary'] as const
export type BannerPlacement = (typeof BANNER_PLACEMENTS)[number]
export const BANNER_PLACEMENT_LABEL: Record<BannerPlacement, string> = {
  home_hero: 'Home — destaque principal',
  home_secondary: 'Home — faixa entre seções',
}
export const BANNER_STATUSES = ['draft', 'published', 'archived'] as const
export type BannerStatus = (typeof BANNER_STATUSES)[number]

const bannerFields = {
  internalName: reqText(120, 'Nome interno'),
  title: optText(120, 'Título'),
  subtitle: optText(240, 'Subtítulo'),
  ctaLabel: optText(40, 'Texto do botão'),
  ctaHref: safeHref
    .nullable()
    .optional()
    .transform((v) => (v ? v : v === undefined ? undefined : null)),
  imageAlt: optText(250, 'Texto alternativo'),
  placement: z.enum(BANNER_PLACEMENTS),
  priority: z.number().int('Prioridade inteira').min(-1000).max(1000),
  startsAt: instant,
  endsAt: instant,
  campaignId: uuid.nullable().optional(),
}

const ctaPair = (v: { ctaLabel?: string | null; ctaHref?: string | null }) =>
  v.ctaLabel === undefined && v.ctaHref === undefined ? true : !v.ctaLabel === !v.ctaHref

export const adminBannerCreateSchema = z
  .object({
    ...bannerFields,
    placement: bannerFields.placement.default('home_hero'),
    priority: bannerFields.priority.default(0),
  })
  .strict()
  .refine(periodRefinement, periodError)
  .refine(ctaPair, { path: ['ctaHref'], message: 'Informe o texto e o destino do botão juntos' })

export const adminBannerUpdateSchema = z
  .object(
    Object.fromEntries(Object.entries(bannerFields).map(([k, v]) => [k, v.optional()])) as {
      [K in keyof typeof bannerFields]: z.ZodOptional<(typeof bannerFields)[K]>
    },
  )
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nada a alterar')
  .refine(periodRefinement, periodError)
  .refine(ctaPair, { path: ['ctaHref'], message: 'Informe o texto e o destino do botão juntos' })

export const BANNER_IMAGE_SLOTS = ['desktop', 'mobile'] as const
export type BannerImageSlot = (typeof BANNER_IMAGE_SLOTS)[number]

// --- Campanhas -----------------------------------------------------------------

export const CAMPAIGN_STATUSES = ['draft', 'active', 'inactive', 'archived'] as const
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number]

const campaignFields = {
  name: reqText(120, 'Nome'),
  slug: z
    .string()
    .trim()
    .min(1, 'Endereço obrigatório')
    .max(120)
    .regex(SLUG_PATTERN, 'Use letras minúsculas, números e hífens'),
  title: reqText(120, 'Título público'),
  description: optText(5000, 'Descrição'),
  startsAt: instant,
  endsAt: instant,
  productIds: z.array(uuid).max(200).optional(),
  collectionIds: z.array(uuid).max(50).optional(),
}

export const adminCampaignCreateSchema = z
  .object(campaignFields)
  .strict()
  .refine(periodRefinement, periodError)

export const adminCampaignUpdateSchema = z
  .object(
    Object.fromEntries(Object.entries(campaignFields).map(([k, v]) => [k, v.optional()])) as {
      [K in keyof typeof campaignFields]: z.ZodOptional<(typeof campaignFields)[K]>
    },
  )
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nada a alterar')
  .refine(periodRefinement, periodError)

// --- Cupons --------------------------------------------------------------------

export const COUPON_TYPES = ['percent', 'fixed'] as const
export type CouponType = (typeof COUPON_TYPES)[number]
export const COUPON_STATUSES = ['active', 'inactive', 'archived'] as const
export type CouponStatus = (typeof COUPON_STATUSES)[number]
/** Percentual máximo aceito (limite de segurança contra erro de digitação). */
export const COUPON_MAX_PERCENT = 90

export function normalizeCouponCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, '')
}

const cents = (label: string) =>
  z
    .number({ error: `${label}: informe um valor` })
    .int(`${label}: em centavos inteiros`)
    .min(1, `${label}: precisa ser maior que zero`)
    .max(LIMITS.priceCentsMax, `${label}: valor alto demais`)

const couponFields = {
  code: z
    .string({ error: 'Código obrigatório' })
    .transform(normalizeCouponCode)
    .pipe(
      z
        .string()
        .regex(/^[A-Z0-9][A-Z0-9_-]{2,39}$/, 'Código: 3 a 40 caracteres (letras, números, - e _)'),
    ),
  description: optText(240, 'Descrição'),
  type: z.enum(COUPON_TYPES),
  percentOff: z
    .number({ error: 'Percentual: informe um número' })
    .int('Percentual inteiro')
    .min(1, 'Percentual mínimo: 1%')
    .max(COUPON_MAX_PERCENT, `Percentual máximo: ${COUPON_MAX_PERCENT}%`)
    .nullable()
    .optional(),
  amountOffCents: cents('Valor do desconto').nullable().optional(),
  minOrderCents: z.number().int().min(0).max(LIMITS.priceCentsMax).nullable().optional(),
  maxUses: z
    .number()
    .int('Limite inteiro')
    .min(1, 'Limite mínimo: 1')
    .max(1_000_000)
    .nullable()
    .optional(),
  maxUsesPerCustomer: z.number().int().min(1).max(1000).nullable().optional(),
  combinable: z.boolean().optional(),
  startsAt: instant,
  endsAt: instant,
  productIds: z.array(uuid).max(500).optional(),
  collectionIds: z.array(uuid).max(50).optional(),
}

type CouponShape = {
  type?: CouponType
  percentOff?: number | null
  amountOffCents?: number | null
  minOrderCents?: number | null
  maxUses?: number | null
  maxUsesPerCustomer?: number | null
}

/** Coerência das condições (mesma regra do CHECK coupons_value_chk/limits_chk). */
export function couponConsistencyIssues(c: CouponShape): { path: string; message: string }[] {
  const issues: { path: string; message: string }[] = []
  if (c.type === 'percent') {
    if (c.percentOff == null) issues.push({ path: 'percentOff', message: 'Informe o percentual' })
    if (c.amountOffCents != null)
      issues.push({ path: 'amountOffCents', message: 'Cupom percentual não tem valor fixo' })
  }
  if (c.type === 'fixed') {
    if (c.amountOffCents == null)
      issues.push({ path: 'amountOffCents', message: 'Informe o valor do desconto' })
    if (c.percentOff != null)
      issues.push({ path: 'percentOff', message: 'Cupom de valor fixo não tem percentual' })
    if (c.amountOffCents != null && c.minOrderCents != null && c.amountOffCents > c.minOrderCents)
      issues.push({
        path: 'minOrderCents',
        message: 'O desconto não pode ser maior que o valor mínimo da compra',
      })
  }
  if (c.maxUses != null && c.maxUsesPerCustomer != null && c.maxUsesPerCustomer > c.maxUses)
    issues.push({
      path: 'maxUsesPerCustomer',
      message: 'Limite por cliente maior que o limite total',
    })
  return issues
}

const couponRefine = (v: CouponShape, ctx: z.RefinementCtx) => {
  for (const i of couponConsistencyIssues(v))
    ctx.addIssue({ code: 'custom', path: [i.path], message: i.message })
}

export const adminCouponCreateSchema = z
  .object(couponFields)
  .strict()
  .superRefine(couponRefine)
  .refine(periodRefinement, periodError)

/** Edição: o código e o tipo não mudam depois de criados (evita confusão com cupons divulgados). */
export const adminCouponUpdateSchema = z
  .object(
    Object.fromEntries(
      Object.entries(couponFields)
        .filter(([k]) => k !== 'code' && k !== 'type')
        .map(([k, v]) => [k, v.optional()]),
    ) as {
      [K in Exclude<keyof typeof couponFields, 'code' | 'type'>]: z.ZodOptional<
        (typeof couponFields)[K]
      >
    },
  )
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nada a alterar')
  .refine(periodRefinement, periodError)

// --- Regra de cupom (para o checkout futuro) -------------------------------------

export type CouponRule = {
  status: CouponStatus
  type: CouponType
  percentOff: number | null
  amountOffCents: number | null
  minOrderCents: number | null
  maxUses: number | null
  maxUsesPerCustomer: number | null
  combinable: boolean
  startsAt: string | Date | null
  endsAt: string | Date | null
  productIds: string[]
  collectionIds: string[]
}

export type CouponLine = {
  productId: string
  collectionIds: string[]
  /** Preço unitário vindo do SERVIDOR (nunca do cliente). */
  unitPriceCents: number
  quantity: number
}

export type CouponContext = {
  now?: Date
  lines: CouponLine[]
  /** Usos já confirmados (virá do checkout; validação transacional pendente). */
  usesSoFar?: number
  customerUsesSoFar?: number
  hasOtherPromotion?: boolean
}

export type CouponEvaluation =
  | { ok: true; discountCents: number; eligibleSubtotalCents: number; subtotalCents: number }
  | {
      ok: false
      reason:
        | 'inactive'
        | 'not_started'
        | 'expired'
        | 'empty'
        | 'min_order'
        | 'not_eligible'
        | 'usage_limit'
        | 'customer_limit'
        | 'not_combinable'
    }

/**
 * Avalia um cupom contra itens com preços do servidor. Função PURA: não grava uso, não reserva
 * nem altera estoque. O desconto é calculado aqui — nunca informado pelo cliente.
 * Percentual: arredonda para baixo (a loja nunca dá centavo a mais); fixo: no máximo o subtotal elegível.
 */
export function evaluateCoupon(rule: CouponRule, ctx: CouponContext): CouponEvaluation {
  const now = ctx.now ?? new Date()
  if (rule.status !== 'active') return { ok: false, reason: 'inactive' }
  if (rule.startsAt && now.getTime() < new Date(rule.startsAt).getTime())
    return { ok: false, reason: 'not_started' }
  if (rule.endsAt && now.getTime() >= new Date(rule.endsAt).getTime())
    return { ok: false, reason: 'expired' }
  if (rule.maxUses != null && (ctx.usesSoFar ?? 0) >= rule.maxUses)
    return { ok: false, reason: 'usage_limit' }
  if (rule.maxUsesPerCustomer != null && (ctx.customerUsesSoFar ?? 0) >= rule.maxUsesPerCustomer)
    return { ok: false, reason: 'customer_limit' }
  if (!rule.combinable && ctx.hasOtherPromotion) return { ok: false, reason: 'not_combinable' }

  const lines = ctx.lines.filter((l) => l.quantity > 0)
  if (lines.length === 0) return { ok: false, reason: 'empty' }
  for (const l of lines) {
    if (
      !Number.isSafeInteger(l.unitPriceCents) ||
      l.unitPriceCents < 0 ||
      !Number.isSafeInteger(l.quantity)
    )
      throw new Error('Itens inválidos para avaliação de cupom')
  }
  const subtotal = lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0)
  if (rule.minOrderCents != null && subtotal < rule.minOrderCents)
    return { ok: false, reason: 'min_order' }

  const restricted = rule.productIds.length > 0 || rule.collectionIds.length > 0
  const eligible = restricted
    ? lines.filter(
        (l) =>
          rule.productIds.includes(l.productId) ||
          l.collectionIds.some((c) => rule.collectionIds.includes(c)),
      )
    : lines
  const eligibleSubtotal = eligible.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0)
  if (eligibleSubtotal === 0) return { ok: false, reason: 'not_eligible' }

  const discount =
    rule.type === 'percent'
      ? Math.floor((eligibleSubtotal * (rule.percentOff ?? 0)) / 100)
      : Math.min(rule.amountOffCents ?? 0, eligibleSubtotal)
  return {
    ok: true,
    discountCents: discount,
    eligibleSubtotalCents: eligibleSubtotal,
    subtotalCents: subtotal,
  }
}

// --- Configurações ----------------------------------------------------------------

const digitsOnly = (v: string) => v.replace(/\D/g, '')

export const adminSettingsSchema = z
  .object({
    publicStoreName: reqText(80, 'Nome da loja'),
    publicTagline: optText(160, 'Frase de apresentação'),
    publicAbout: optText(5000, 'Descrição institucional'),
    publicEmail: z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .pipe(z.union([z.literal(''), z.email({ error: 'E-mail inválido' })]))
      .nullable()
      .optional()
      .transform((v) => (v ? v : v === undefined ? undefined : null)),
    publicWhatsapp: z
      .string()
      .transform(digitsOnly)
      .pipe(
        z.union([
          z.literal(''),
          z.string().regex(/^[0-9]{10,15}$/, 'WhatsApp: DDI + DDD + número (10 a 15 dígitos)'),
        ]),
      )
      .nullable()
      .optional()
      .transform((v) => (v ? v : v === undefined ? undefined : null)),
    publicInstagram: z
      .string()
      .trim()
      .transform((v) =>
        v
          .replace(/^@/, '')
          .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
          .replace(/\/+$/, ''),
      )
      .pipe(
        z.union([
          z.literal(''),
          z.string().regex(/^[A-Za-z0-9._]{1,30}$/, 'Instagram: usuário inválido'),
        ]),
      )
      .nullable()
      .optional()
      .transform((v) => (v ? v : v === undefined ? undefined : null)),
    publicAddress: optText(300, 'Endereço'),
    publicFooterNote: optText(300, 'Texto do rodapé'),
    publicAnnouncement: optText(160, 'Aviso'),
    announcementActive: z.boolean().optional(),
    showPurchaseInfo: z.boolean().optional(),
    internalNotificationEmail: z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .pipe(z.union([z.literal(''), z.email({ error: 'E-mail inválido' })]))
      .nullable()
      .optional()
      .transform((v) => (v ? v : v === undefined ? undefined : null)),
    internalNotes: optText(5000, 'Observações internas'),
  })
  .strict()
  .refine((v) => !v.announcementActive || Boolean(v.publicAnnouncement), {
    path: ['publicAnnouncement'],
    message: 'Escreva o aviso antes de ativá-lo',
  })

// --- Conteúdo institucional ----------------------------------------------------------

export const CONTENT_PAGE_KEYS = [
  'sobre',
  'contato',
  'privacidade',
  'trocas_devolucoes',
  'entrega',
  'termos',
] as const
export type ContentPageKey = (typeof CONTENT_PAGE_KEYS)[number]
/** Endereço público de cada página. */
export const CONTENT_PAGE_PATH: Record<ContentPageKey, string> = {
  sobre: '/sobre',
  contato: '/contato',
  privacidade: '/politica-de-privacidade',
  trocas_devolucoes: '/trocas-e-devolucoes',
  entrega: '/politica-de-entrega',
  termos: '/termos',
}

export const adminContentPageUpdateSchema = z
  .object({
    title: reqText(120, 'Título').optional(),
    body: z.string().max(50_000, 'Texto longo demais').optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nada a alterar')

/** Publicar exige declarar que o texto foi aprovado pela responsável pela loja. */
export const adminContentPublishSchema = z
  .object({
    approvalConfirmed: z.literal(true, {
      error: 'Confirme que o texto foi aprovado pela responsável pela loja',
    }),
  })
  .strict()

export type ContentBlock =
  { type: 'h2'; text: string } | { type: 'p'; text: string } | { type: 'ul'; items: string[] }

/**
 * Marcação mínima e segura: "## título", "- item" e parágrafos separados por linha em branco.
 * Resultado é TEXTO estruturado (renderizado como elementos React) — HTML digitado aparece como texto.
 */
export function parseContentBlocks(body: string): ContentBlock[] {
  const blocks: ContentBlock[] = []
  const chunks = body.replace(/\r\n?/g, '\n').split(/\n{2,}/)
  for (const chunk of chunks) {
    const lines = chunk
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim() !== '')
    let para: string[] = []
    let list: string[] = []
    const flushPara = () => {
      if (para.length) blocks.push({ type: 'p', text: para.join('\n') })
      para = []
    }
    const flushList = () => {
      if (list.length) blocks.push({ type: 'ul', items: list })
      list = []
    }
    for (const line of lines) {
      const t = line.trim()
      if (t.startsWith('## ')) {
        flushPara()
        flushList()
        blocks.push({ type: 'h2', text: t.slice(3).trim() })
      } else if (/^[-*] /.test(t)) {
        flushPara()
        list.push(t.slice(2).trim())
      } else {
        flushList()
        para.push(t)
      }
    }
    flushPara()
    flushList()
  }
  return blocks
}

// --- Contratos ---------------------------------------------------------------------

export type AdminBanner = {
  id: string
  internalName: string
  title: string | null
  subtitle: string | null
  ctaLabel: string | null
  ctaHref: string | null
  desktopImage: { url: string | null; storageKey: string } | null
  mobileImage: { url: string | null; storageKey: string } | null
  imageAlt: string | null
  placement: BannerPlacement
  priority: number
  status: BannerStatus
  startsAt: string | null
  endsAt: string | null
  publishedAt: string | null
  /** published + dentro do período (o que a loja mostra agora). */
  live: boolean
  campaign: { id: string; name: string; slug: string } | null
  createdAt: string
  updatedAt: string
}

export type PublicBanner = {
  id: string
  title: string | null
  subtitle: string | null
  ctaLabel: string | null
  ctaHref: string | null
  desktopImage: { url: string | null } | null
  mobileImage: { url: string | null } | null
  imageAlt: string
  placement: BannerPlacement
}

export type AdminCampaign = {
  id: string
  slug: string
  name: string
  title: string
  description: string | null
  status: CampaignStatus
  startsAt: string | null
  endsAt: string | null
  live: boolean
  products: { id: string; name: string; slug: string; status: string }[]
  collections: { id: string; name: string; slug: string; status: string }[]
  banners: { id: string; internalName: string; status: BannerStatus }[]
  createdAt: string
  updatedAt: string
}

export type PublicCampaign = {
  slug: string
  title: string
  description: string | null
  endsAt: string | null
  collections: { slug: string; name: string }[]
}

export type AdminCoupon = {
  id: string
  code: string
  description: string | null
  type: CouponType
  percentOff: number | null
  amountOffCents: number | null
  minOrderCents: number | null
  maxUses: number | null
  maxUsesPerCustomer: number | null
  combinable: boolean
  status: CouponStatus
  startsAt: string | null
  endsAt: string | null
  /** active + dentro do período. NÃO significa que foi usado em vendas. */
  live: boolean
  products: { id: string; name: string }[]
  collections: { id: string; name: string }[]
  createdAt: string
  updatedAt: string
}

export type PublicSettings = {
  storeName: string
  tagline: string | null
  about: string | null
  email: string | null
  whatsapp: string | null
  instagram: string | null
  address: string | null
  footerNote: string | null
  announcement: string | null
  showPurchaseInfo: boolean
  /** Páginas institucionais publicadas (para o rodapé). */
  pages: { key: ContentPageKey; title: string; path: string }[]
}

export type AdminSettings = {
  publicStoreName: string
  publicTagline: string | null
  publicAbout: string | null
  publicEmail: string | null
  publicWhatsapp: string | null
  publicInstagram: string | null
  publicAddress: string | null
  publicFooterNote: string | null
  publicAnnouncement: string | null
  announcementActive: boolean
  showPurchaseInfo: boolean
  /** false para MANAGER/VIEWER: campos internos vêm como null. */
  internalVisible: boolean
  internalNotificationEmail: string | null
  internalNotes: string | null
  updatedAt: string
}

export type AdminContentPage = {
  key: ContentPageKey
  path: string
  title: string
  body: string
  status: 'draft' | 'published'
  publishedAt: string | null
  approvedAt: string | null
  approvedBy: { id: string; name: string } | null
  updatedAt: string
}

export type PublicContentPage = {
  key: ContentPageKey
  title: string
  body: string
  publishedAt: string
}

export const adminBannerListQuerySchema = z
  .object({
    status: z.enum(BANNER_STATUSES).optional(),
    placement: z.enum(BANNER_PLACEMENTS).optional(),
    q: z.string().trim().max(80).optional(),
  })
  .strict()

export const adminCouponListQuerySchema = z
  .object({
    status: z.enum(COUPON_STATUSES).optional(),
    q: z.string().trim().max(40).optional(),
  })
  .strict()

export const publicBannerQuerySchema = z
  .object({ placement: z.enum(BANNER_PLACEMENTS).default('home_hero') })
  .strict()
export const contentPageKeySchema = z.enum(CONTENT_PAGE_KEYS)
