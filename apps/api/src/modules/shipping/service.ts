import type {
  QuoteShipping,
  ShippingQuoteRequest,
  ShippingQuoteResponse,
  ShippingSelectionInvalidReason,
} from '@dona-linna/shared'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../generated/prisma/client.js'
import { AppError } from '../../lib/app-error.js'
import { TtlCache } from './cache.js'
import {
  MELHOR_ENVIO_HOSTS,
  ShippingProviderError,
  createFakeProvider,
  createMelhorEnvioClient,
  type CarrierQuote,
  type ShippingProvider,
} from './melhor-envio.js'
import { buildPackages, type PackItem, type PackingStrategy } from './packaging.js'
import { itemsHash, packHash, signSelection, verifySelection } from './selection.js'
import { createTokenStore, type TokenStore } from './token-store.js'

/** Mensagens públicas (nunca detalhes internos, tokens ou respostas do provedor). */
export const SHIPPING_MESSAGES = {
  unavailable: 'Não foi possível calcular o frete agora. Tente novamente em instantes.',
  notConfigured: 'O cálculo de frete está indisponível no momento.',
  noOptions: 'Não encontramos modalidades de entrega para este CEP. Confira o CEP informado.',
  cartNotReady: 'Ajuste os itens da sacola antes de calcular o frete.',
} as const

const INVALID_MESSAGES: Record<ShippingSelectionInvalidReason, string> = {
  expired: 'A cotação de frete venceu. Calcule o frete novamente.',
  items_changed: 'A sacola mudou depois do cálculo do frete. Calcule o frete novamente.',
  cep_changed: 'O CEP mudou. Calcule o frete para o novo CEP.',
  origin_changed: 'A cotação de frete precisa ser refeita. Calcule o frete novamente.',
  tampered: 'Não foi possível validar a modalidade escolhida. Calcule o frete novamente.',
  unavailable: 'O cálculo de frete está indisponível no momento.',
}

export type ShippingConfig = {
  env: 'sandbox' | 'production' | 'fake'
  originCep: string | null
  secret: string | null
  strategy: PackingStrategy
  allowedServices: string[]
  ttlSeconds: number
  contactEmail: string | null
  /** Itens de configuração ausentes (nomes de variáveis; nunca valores). */
  missing: string[]
}

export function shippingConfigFrom(env: Env): ShippingConfig {
  const missing: string[] = []
  if (!env.SHIPPING_ORIGIN_CEP) missing.push('SHIPPING_ORIGIN_CEP')
  if (!env.SHIPPING_QUOTE_SECRET) missing.push('SHIPPING_QUOTE_SECRET')
  if (env.MELHOR_ENVIO_ENV !== 'fake' && !env.MELHOR_ENVIO_CONTACT_EMAIL)
    missing.push('MELHOR_ENVIO_CONTACT_EMAIL')
  return {
    env: env.MELHOR_ENVIO_ENV,
    originCep: env.SHIPPING_ORIGIN_CEP ?? null,
    secret: env.SHIPPING_QUOTE_SECRET ?? null,
    strategy: env.SHIPPING_PACKING_STRATEGY,
    allowedServices: env.MELHOR_ENVIO_SERVICES,
    ttlSeconds: env.SHIPPING_QUOTE_TTL_SECONDS,
    contactEmail: env.MELHOR_ENVIO_CONTACT_EMAIL ?? null,
    missing,
  }
}

type Log = {
  warn: (o: object, m: string) => void
  error: (o: object, m: string) => void
  info: (o: object, m: string) => void
}

export type ShippingDeps = {
  env: Env
  prisma: PrismaClient
  log: Log
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  now?: () => Date
  /** Testes: substitui o provedor inteiro. */
  provider?: ShippingProvider
}

/** Itens com dados oficiais do banco (preço, estoque, medidas). */
async function loadItems(prisma: PrismaClient, items: ShippingQuoteRequest['items']) {
  const products = await prisma.product.findMany({
    where: { slug: { in: [...new Set(items.map((i) => i.productSlug))] } },
    select: {
      slug: true,
      status: true,
      priceCents: true,
      variants: {
        select: {
          sku: true,
          status: true,
          priceCents: true,
          weightG: true,
          heightMm: true,
          widthMm: true,
          lengthMm: true,
          inventory: { select: { onHand: true, reserved: true } },
        },
      },
    },
  })
  const bySlug = new Map(products.map((p) => [p.slug, p]))
  const pack: PackItem[] = []
  const seen = new Set<string>()
  for (const item of items) {
    if (seen.has(item.sku)) return null
    seen.add(item.sku)
    const p = bySlug.get(item.productSlug)
    const v = p?.variants.find((x) => x.sku === item.sku)
    if (!p || p.status !== 'active' || !v || v.status !== 'active') return null
    const available = (v.inventory?.onHand ?? 0) - (v.inventory?.reserved ?? 0)
    if (item.quantity > available) return null
    pack.push({
      sku: v.sku,
      quantity: item.quantity,
      weightG: v.weightG,
      heightMm: v.heightMm,
      widthMm: v.widthMm,
      lengthMm: v.lengthMm,
      unitPriceCents: v.priceCents ?? p.priceCents,
    })
  }
  return pack
}

export function createShippingService(deps: ShippingDeps) {
  const cfg = shippingConfigFrom(deps.env)
  const now = deps.now ?? (() => new Date())
  const userAgent = `${deps.env.MELHOR_ENVIO_APP_NAME} (${cfg.contactEmail ?? 'sem-contato'})`
  let tokens: TokenStore | null = null
  let provider: ShippingProvider | null = deps.provider ?? null
  if (!provider) {
    if (cfg.env === 'fake') provider = createFakeProvider()
    else {
      tokens = createTokenStore({
        file: deps.env.MELHOR_ENVIO_TOKEN_FILE,
        envToken: deps.env.MELHOR_ENVIO_ACCESS_TOKEN,
        clientId: deps.env.MELHOR_ENVIO_CLIENT_ID,
        clientSecret: deps.env.MELHOR_ENVIO_CLIENT_SECRET,
        host: MELHOR_ENVIO_HOSTS[cfg.env],
        userAgent,
        timeoutMs: deps.env.MELHOR_ENVIO_TIMEOUT_MS,
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
        now,
      })
      provider = createMelhorEnvioClient({
        env: cfg.env,
        tokens,
        userAgent,
        timeoutMs: deps.env.MELHOR_ENVIO_TIMEOUT_MS,
        allowedServices: cfg.allowedServices,
        maxCallsPerMinute: deps.env.MELHOR_ENVIO_MAX_CALLS_PER_MINUTE,
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
        ...(deps.sleep ? { sleep: deps.sleep } : {}),
        log: deps.log,
      })
    }
  }
  // Cache mais curto que a validade do vale: o valor mostrado nunca é antigo demais.
  const cacheTtlMs = Math.min(300, Math.floor(cfg.ttlSeconds / 3)) * 1000
  const cache = new TtlCache<CarrierQuote>(cacheTtlMs, 500, () => now().getTime())

  const configured = () => cfg.missing.length === 0 && cfg.originCep !== null && cfg.secret !== null

  function contextFor(pack: PackItem[], items: ShippingQuoteRequest['items'], destCep: string) {
    const packed = buildPackages(pack, cfg.strategy)
    if (!packed.ok) return { packed, ctx: null }
    const ph = packHash({
      env: cfg.env,
      strategy: cfg.strategy,
      services: cfg.allowedServices,
      products: packed.products,
    })
    return {
      packed,
      ctx: {
        env: cfg.env,
        originCep: cfg.originCep!,
        destCep,
        itemsHash: itemsHash(items),
        packHash: ph,
      },
    }
  }

  return {
    config: cfg,
    configured,

    /** POST /v1/store/shipping/quote */
    async quote(req: ShippingQuoteRequest): Promise<ShippingQuoteResponse> {
      if (!configured()) {
        deps.log.warn({ shipping: 'not_configured', missing: cfg.missing }, 'frete não configurado')
        throw new AppError(503, 'SERVICE_UNAVAILABLE', SHIPPING_MESSAGES.notConfigured)
      }
      const base = { cep: req.cep, options: [], expiresAt: null }
      const pack = await loadItems(deps.prisma, req.items)
      if (!pack)
        return { ...base, status: 'cart_not_ready', message: SHIPPING_MESSAGES.cartNotReady }
      const { packed, ctx } = contextFor(pack, req.items, req.cep)
      if (!packed.ok || !ctx)
        return {
          ...base,
          status: 'packaging_unavailable',
          message: packed.ok ? null : packed.message,
        }

      const key = `${ctx.originCep}|${ctx.destCep}|${ctx.packHash}`
      let entry = cache.get(key)
      if (!entry) {
        let result: CarrierQuote
        try {
          result = await provider!.calculate({
            fromCep: ctx.originCep,
            toCep: ctx.destCep,
            products: packed.products,
            expectedVolumes: packed.volumes,
            strategy: cfg.strategy,
          })
        } catch (err) {
          if (err instanceof ShippingProviderError) {
            if (err.kind === 'not_configured') {
              deps.log.warn({ shipping: 'token_missing' }, 'frete sem token do Melhor Envio')
              throw new AppError(503, 'SERVICE_UNAVAILABLE', SHIPPING_MESSAGES.notConfigured)
            }
            throw new AppError(503, 'SERVICE_UNAVAILABLE', SHIPPING_MESSAGES.unavailable)
          }
          throw err
        }
        entry = cache.set(key, result)
      }
      // A validade conta a partir da consulta ao provedor (cache incluído).
      const expiresAt = new Date(entry.fetchedAt + cfg.ttlSeconds * 1000)
      const options = entry.value.options.map((o) => ({
        ...o,
        selectionToken: signSelection(cfg.secret!, ctx, o, expiresAt),
      }))
      if (options.length === 0)
        return { ...base, status: 'no_options', message: SHIPPING_MESSAGES.noOptions }
      return {
        cep: req.cep,
        status: 'ok',
        options,
        expiresAt: expiresAt.toISOString(),
        message: null,
      }
    },

    /**
     * Confere a modalidade escolhida na cotação da sacola. `pack` vem do banco (mesmos dados
     * da cotação da sacola); qualquer diferença invalida a seleção.
     */
    verify(
      selection: { cep: string; selectionToken: string },
      items: ShippingQuoteRequest['items'],
      pack: PackItem[] | null,
    ): QuoteShipping {
      const invalid = (reason: ShippingSelectionInvalidReason): QuoteShipping => ({
        status: 'invalid',
        reason,
        message: INVALID_MESSAGES[reason],
      })
      if (!configured()) return invalid('unavailable')
      const cep = selection.cep.replace(/\D/g, '')
      if (!/^\d{8}$/.test(cep)) return invalid('tampered')
      if (!pack) return invalid('items_changed')
      const { ctx } = contextFor(pack, items, cep)
      if (!ctx) return invalid('items_changed')
      const r = verifySelection(cfg.secret!, selection.selectionToken, ctx, now())
      if (!r.ok) return invalid(r.reason)
      return { status: 'selected', cep, option: r.option, expiresAt: r.expiresAt.toISOString() }
    },

    /** Estado operacional para o painel (sem valores secretos). */
    async status() {
      return {
        provider: cfg.env,
        host: cfg.env === 'fake' ? null : MELHOR_ENVIO_HOSTS[cfg.env],
        configured: configured(),
        missing: cfg.missing,
        originCep: cfg.originCep,
        strategy: cfg.strategy,
        services: cfg.allowedServices,
        ttlSeconds: cfg.ttlSeconds,
        token: tokens
          ? await tokens.status()
          : { source: cfg.env === 'fake' ? 'fake' : 'none', expiresAt: null, refreshable: false },
      }
    },

    /** Somente testes. */
    clearCache: () => cache.clear(),
  }
}

export type ShippingService = ReturnType<typeof createShippingService>
