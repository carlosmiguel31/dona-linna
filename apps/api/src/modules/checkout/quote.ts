import {
  CART_LIMITS,
  evaluateCoupon,
  formatBRL,
  quoteRequestSchema,
  type CouponLine,
  type QuoteCoupon,
  type QuoteLine,
  type QuoteRequest,
  type QuoteResponse,
} from '@dona-linna/shared'
import type { FastifyInstance } from 'fastify'
import type { PrismaClient } from '../../generated/prisma/client.js'
import { AppError } from '../../lib/app-error.js'
import type { AssetUrlBuilder } from '../catalog/serializers.js'
import type { PackItem } from '../shipping/packaging.js'
import type { ShippingService } from '../shipping/service.js'

/**
 * Cotação da sacola (Rodada 04) — SEM EFEITOS COMERCIAIS.
 *
 * Recebe só identificadores públicos (slug da bolsa, SKU da cor) e quantidades. Preços,
 * disponibilidade e desconto vêm do banco. Nada é gravado: não reserva estoque, não cria
 * pedido, não consome cupom, não cria pagamento. Ver docs/CHECKOUT.md.
 */

type ProductRow = Awaited<ReturnType<typeof loadProducts>>[number]

function loadProducts(prisma: PrismaClient, slugs: string[]) {
  return prisma.product.findMany({
    where: { slug: { in: slugs } },
    select: {
      id: true,
      slug: true,
      name: true,
      status: true,
      priceCents: true,
      compareAtPriceCents: true,
      // Todas as cores (inclusive inativas) para diferenciar "desativada" de "inexistente".
      variants: {
        select: {
          id: true,
          sku: true,
          color: true,
          model: true,
          priceCents: true,
          status: true,
          // Peso e medidas da bolsa embalada: conferem a modalidade de frete escolhida.
          weightG: true,
          heightMm: true,
          widthMm: true,
          lengthMm: true,
          inventory: { select: { onHand: true, reserved: true } },
        },
      },
      images: {
        select: {
          variantId: true,
          storageKey: true,
          alt: true,
          width: true,
          height: true,
          isPrimary: true,
        },
        orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }, { createdAt: 'asc' }],
      },
      collections: { select: { collectionId: true } },
    },
  })
}

const COUPON_MESSAGES: Record<Exclude<QuoteCoupon, { status: 'applied' }>['reason'], string> = {
  invalid: 'Cupom inválido ou indisponível.',
  min_order: 'O valor da sacola ainda não atinge a compra mínima deste cupom.',
  not_eligible: 'Este cupom não vale para as bolsas da sacola.',
  usage_limit: 'Este cupom atingiu o limite de usos.',
  cart_not_ready: 'Ajuste os itens da sacola para validar o cupom.',
}

const unavailableLine = (item: QuoteRequest['items'][number]): QuoteLine => ({
  productSlug: item.productSlug,
  sku: item.sku,
  status: 'unavailable',
  name: null,
  color: null,
  model: null,
  image: null,
  quantity: item.quantity,
  unitPriceCents: null,
  compareAtPriceCents: null,
  lineTotalCents: 0,
  maxQuantity: null,
  priceChanged: null,
})

export async function buildQuote(
  prisma: PrismaClient,
  assetUrl: AssetUrlBuilder,
  req: QuoteRequest,
  now = new Date(),
  shipping: ShippingService | null = null,
): Promise<QuoteResponse> {
  const skus = new Set<string>()
  for (const i of req.items) {
    if (skus.has(i.sku))
      throw new AppError(400, 'VALIDATION_ERROR', 'A mesma cor aparece mais de uma vez na sacola.')
    skus.add(i.sku)
  }

  const products = req.items.length
    ? await loadProducts(prisma, [...new Set(req.items.map((i) => i.productSlug))])
    : []
  const bySlug = new Map<string, ProductRow>(products.map((p) => [p.slug, p]))
  const warnings: string[] = []
  const couponLines: CouponLine[] = []
  const packItems: PackItem[] = []

  const lines = req.items.map((item): QuoteLine => {
    const product = bySlug.get(item.productSlug)
    // A cor precisa existir DENTRO da bolsa indicada (SKU de outra bolsa = indisponível).
    const variant = product?.variants.find((v) => v.sku === item.sku)
    if (!product || product.status !== 'active' || !variant || variant.status !== 'active') {
      warnings.push('Um item da sacola não está mais disponível na loja. Remova-o para continuar.')
      return unavailableLine(item)
    }

    const unit = variant.priceCents ?? product.priceCents
    const available = Math.max(
      0,
      (variant.inventory?.onHand ?? 0) - (variant.inventory?.reserved ?? 0),
    )
    const img =
      product.images.find((i) => i.variantId === variant.id) ??
      product.images.find((i) => i.variantId === null) ??
      null
    const label = `${product.name} (${variant.color})`
    let status: QuoteLine['status'] = 'ok'
    let maxQuantity: number | null = null
    if (available <= 0) {
      status = 'out_of_stock'
      warnings.push(`${label} esgotou. Remova o item para continuar.`)
    } else if (item.quantity > available) {
      status = 'insufficient_stock'
      // Exceção estreita à regra de não expor estoque (D-048): só quando a quantidade pedida
      // passa do disponível, e limitada ao máximo por cor.
      maxQuantity = Math.min(available, CART_LIMITS.maxQuantityPerLine)
      warnings.push(
        `${label}: há ${maxQuantity === 1 ? '1 unidade disponível' : `${maxQuantity} unidades disponíveis`}. Ajuste a quantidade.`,
      )
    }

    const priceChanged =
      item.seenPriceCents != null && item.seenPriceCents !== unit
        ? { previousCents: item.seenPriceCents, currentCents: unit }
        : null
    if (priceChanged)
      warnings.push(
        `O preço de ${label} mudou de ${formatBRL(priceChanged.previousCents)} para ${formatBRL(unit)}.`,
      )

    const ok = status === 'ok'
    if (ok)
      packItems.push({
        sku: variant.sku,
        quantity: item.quantity,
        weightG: variant.weightG,
        heightMm: variant.heightMm,
        widthMm: variant.widthMm,
        lengthMm: variant.lengthMm,
        unitPriceCents: unit,
      })
    if (ok)
      couponLines.push({
        productId: product.id,
        collectionIds: product.collections.map((c) => c.collectionId),
        unitPriceCents: unit,
        quantity: item.quantity,
      })

    return {
      productSlug: product.slug,
      sku: variant.sku,
      status,
      name: product.name,
      color: variant.color,
      model: variant.model,
      image: img
        ? { url: assetUrl(img.storageKey), alt: img.alt, width: img.width, height: img.height }
        : null,
      quantity: item.quantity,
      unitPriceCents: unit,
      compareAtPriceCents:
        product.compareAtPriceCents !== null && product.compareAtPriceCents > unit
          ? product.compareAtPriceCents
          : null,
      lineTotalCents: ok ? unit * item.quantity : 0,
      maxQuantity,
      priceChanged,
    }
  })

  const okLines = lines.filter((l) => l.status === 'ok')
  const subtotalCents = okLines.reduce((s, l) => s + l.lineTotalCents, 0)
  const itemCount = okLines.reduce((s, l) => s + l.quantity, 0)
  const readyForCheckout = lines.length > 0 && okLines.length === lines.length

  let coupon: QuoteCoupon | null = null
  if (req.couponCode) coupon = await previewCoupon(prisma, req.couponCode, couponLines, now)
  const discountCents = coupon?.status === 'applied' ? coupon.discountCents : 0
  const totalBeforeShippingCents = Math.max(0, subtotalCents - discountCents)

  // Frete: só entra no total com vale assinado válido para ESTA sacola, CEP e origem.
  let shippingState: QuoteResponse['shipping'] = { status: 'not_selected' }
  if (req.shipping) {
    shippingState = shipping
      ? shipping.verify(
          req.shipping,
          req.items.map((i) => ({ productSlug: i.productSlug, sku: i.sku, quantity: i.quantity })),
          readyForCheckout ? packItems : null,
        )
      : {
          status: 'invalid',
          reason: 'unavailable',
          message: 'O cálculo de frete está indisponível no momento.',
        }
    if (shippingState.status === 'invalid') warnings.push(shippingState.message)
  }
  const totalEstimatedCents =
    shippingState.status === 'selected' && readyForCheckout
      ? totalBeforeShippingCents + shippingState.option.priceCents
      : null

  return {
    lines,
    itemCount,
    subtotalCents,
    coupon,
    discountCents,
    totalBeforeShippingCents,
    readyForCheckout,
    shipping: shippingState,
    totalEstimatedCents,
    payment: { status: 'pending_integration' },
    canPlaceOrder: false,
    warnings: [...new Set(warnings)],
    quotedAt: now.toISOString(),
  }
}

/** Prévia do desconto com as regras já cadastradas. Não registra uso. */
async function previewCoupon(
  prisma: PrismaClient,
  code: string,
  lines: CouponLine[],
  now: Date,
): Promise<QuoteCoupon> {
  const reject = (reason: keyof typeof COUPON_MESSAGES): QuoteCoupon => ({
    code,
    status: 'rejected',
    reason,
    message: COUPON_MESSAGES[reason],
  })
  const c = await prisma.coupon.findUnique({
    where: { code },
    select: {
      status: true,
      type: true,
      percentOff: true,
      amountOffCents: true,
      minOrderCents: true,
      maxUses: true,
      maxUsesPerCustomer: true,
      combinable: true,
      startsAt: true,
      endsAt: true,
      products: { select: { productId: true } },
      collections: { select: { collectionId: true } },
    },
  })
  if (!c) return reject('invalid')
  if (lines.length === 0) return reject('cart_not_ready')

  const result = evaluateCoupon(
    {
      status: c.status,
      type: c.type,
      percentOff: c.percentOff,
      amountOffCents: c.amountOffCents,
      minOrderCents: c.minOrderCents,
      maxUses: c.maxUses,
      maxUsesPerCustomer: c.maxUsesPerCustomer,
      combinable: c.combinable,
      startsAt: c.startsAt,
      endsAt: c.endsAt,
      productIds: c.products.map((p) => p.productId),
      collectionIds: c.collections.map((p) => p.collectionId),
    },
    // Ainda não há pedidos: usos confirmados = 0 e não existem outras promoções automáticas.
    // Por isso os limites de uso são sinalizados como pendentes (usageLimitsPending).
    { now, lines, usesSoFar: 0, customerUsesSoFar: 0, hasOtherPromotion: false },
  )
  if (!result.ok) {
    switch (result.reason) {
      case 'min_order':
      case 'not_eligible':
      case 'usage_limit':
        return reject(result.reason)
      case 'empty':
        return reject('cart_not_ready')
      default:
        // inactive, not_started, expired, customer_limit, not_combinable: mesma resposta
        // que "inexistente" (não revela que o código existe).
        return reject('invalid')
    }
  }
  const usageLimitsPending = c.maxUses !== null || c.maxUsesPerCustomer !== null
  return {
    code,
    status: 'applied',
    discountCents: result.discountCents,
    eligibleSubtotalCents: result.eligibleSubtotalCents,
    preview: true,
    usageLimitsPending,
    message: usageLimitsPending
      ? 'Prévia do desconto. O valor definitivo e os limites de uso do cupom serão confirmados ao finalizar a compra.'
      : 'Prévia do desconto. O valor definitivo será confirmado ao finalizar a compra.',
  }
}

export async function checkoutRoutes(
  app: FastifyInstance,
  opts: {
    prisma: PrismaClient
    assetUrl: AssetUrlBuilder
    rateLimitPerMinute: number
    shipping: ShippingService | null
  },
) {
  app.post(
    '/v1/store/checkout/quote',
    {
      bodyLimit: 16 * 1024,
      config: { rateLimit: { max: opts.rateLimitPerMinute, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      // Antes de validar: respostas de erro também não podem ficar em cache.
      reply.header('cache-control', 'no-store')
      const body = quoteRequestSchema.parse(request.body ?? {})
      return { data: await buildQuote(opts.prisma, opts.assetUrl, body, new Date(), opts.shipping) }
    },
  )
}
