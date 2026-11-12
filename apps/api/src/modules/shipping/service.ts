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
import { createOAuthStateStore, OAuthStateError } from './oauth-state.js'
import { createTokenStore, OAuthExchangeError, type TokenStore } from './token-store.js'

/** Único escopo solicitado: cotação de frete. Nada de etiquetas, carrinho ou dados da conta. */
export const MELHOR_ENVIO_OAUTH_SCOPE = 'shipping-calculate'
export const AUTHORIZE_PATH = '/oauth/authorize'

export type OAuthOutcome =
  'connected' | 'denied' | 'invalid_state' | 'expired' | 'replayed' | 'failed'

export type OAuthCompletion = {
  outcome: OAuthOutcome
  /** Administradora associada ao state (null se o state não for válido). */
  adminUserId: string | null
  /** Motivo técnico curto para auditoria/log (sem valores). */
  reason: string
}

const CODE_RE = /^[A-Za-z0-9\-._~+/=]{8,2048}$/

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
  // Provedor HTTP simulado (somente testes): só existe com MELHOR_ENVIO_ENV=fake (env.ts).
  const fakeHost = cfg.env === 'fake' ? (deps.env.MELHOR_ENVIO_FAKE_HOST ?? null) : null
  const host = cfg.env === 'fake' ? fakeHost : MELHOR_ENVIO_HOSTS[cfg.env]
  let tokens: TokenStore | null = null
  let provider: ShippingProvider | null = deps.provider ?? null
  if (!provider) {
    if (cfg.env === 'fake' && !fakeHost) provider = createFakeProvider()
    else {
      tokens = createTokenStore({
        file: deps.env.MELHOR_ENVIO_TOKEN_FILE,
        envToken: deps.env.MELHOR_ENVIO_ACCESS_TOKEN,
        clientId: deps.env.MELHOR_ENVIO_CLIENT_ID,
        clientSecret: deps.env.MELHOR_ENVIO_CLIENT_SECRET,
        host: host!,
        userAgent,
        timeoutMs: deps.env.MELHOR_ENVIO_TIMEOUT_MS,
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
        now,
      })
      provider = createMelhorEnvioClient({
        env: cfg.env === 'fake' ? 'sandbox' : cfg.env,
        ...(fakeHost ? { fakeHost } : {}),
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

  // --- Conexão OAuth (Rodada 05.1) -----------------------------------------------------------
  const states = createOAuthStateStore({ now: () => now().getTime() })
  function oauthAvailability() {
    const missing: string[] = []
    if (!deps.env.MELHOR_ENVIO_CLIENT_ID) missing.push('MELHOR_ENVIO_CLIENT_ID')
    if (!deps.env.MELHOR_ENVIO_CLIENT_SECRET) missing.push('MELHOR_ENVIO_CLIENT_SECRET')
    if (!deps.env.MELHOR_ENVIO_REDIRECT_URI) missing.push('MELHOR_ENVIO_REDIRECT_URI')
    if (!deps.env.MELHOR_ENVIO_ADMIN_RETURN_URL) missing.push('MELHOR_ENVIO_ADMIN_RETURN_URL')
    if (cfg.env !== 'fake' && !cfg.contactEmail) missing.push('MELHOR_ENVIO_CONTACT_EMAIL')
    // Estados pendentes ficam na memória do processo: com várias instâncias, o callback pode
    // cair em outra. Bloqueado em produção até existir armazenamento compartilhado/persistente.
    const blocked: 'production_requires_shared_state' | 'no_token_store' | null =
      deps.env.NODE_ENV === 'production'
        ? 'production_requires_shared_state'
        : !tokens
          ? 'no_token_store'
          : null
    return { available: missing.length === 0 && blocked === null, missing, blocked }
  }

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

    /**
     * Inicia a conexão: gera o state (uso único, 10 min) e monta a URL oficial
     * {host}/oauth/authorize. Só a URL volta ao painel; nenhum segredo.
     */
    startAuthorization(adminUserId: string): { authorizeUrl: string; expiresAt: string } {
      const a = oauthAvailability()
      if (!a.available || !tokens || !host)
        throw new AppError(
          503,
          'SERVICE_UNAVAILABLE',
          'A conexão com o Melhor Envio não está disponível: configuração incompleta no servidor.',
        )
      let issued
      try {
        issued = states.issue(adminUserId)
      } catch (err) {
        if (err instanceof OAuthStateError)
          throw new AppError(
            429,
            'RATE_LIMITED',
            'Muitas tentativas de conexão em andamento. Aguarde alguns minutos.',
          )
        throw err
      }
      const params = new URLSearchParams({
        client_id: deps.env.MELHOR_ENVIO_CLIENT_ID!,
        redirect_uri: deps.env.MELHOR_ENVIO_REDIRECT_URI!,
        response_type: 'code',
        state: issued.state,
        scope: MELHOR_ENVIO_OAUTH_SCOPE,
      })
      return {
        authorizeUrl: `${host}${AUTHORIZE_PATH}?${params.toString()}`,
        expiresAt: issued.expiresAt.toISOString(),
      }
    },

    /**
     * Callback: consome o state (sempre, mesmo em erro), troca o code pelos tokens e grava o
     * par novo. Em qualquer falha o par anterior permanece intacto.
     */
    async completeAuthorization(q: {
      code?: string | undefined
      state?: string | undefined
      error?: string | undefined
    }): Promise<OAuthCompletion> {
      const st = states.consume(q.state)
      if (!st.ok) {
        const outcome: OAuthOutcome =
          st.reason === 'expired'
            ? 'expired'
            : st.reason === 'replayed'
              ? 'replayed'
              : 'invalid_state'
        return { outcome, adminUserId: null, reason: `state_${st.reason}` }
      }
      const adminUserId = st.adminUserId
      // O state só diz QUEM iniciou; não é autorização permanente (D-062). Antes de qualquer
      // chamada externa, a administradora precisa continuar existindo como OWNER ativa.
      const admin = await deps.prisma.adminUser.findUnique({
        where: { id: adminUserId },
        select: { role: true, status: true },
      })
      if (!admin || admin.role !== 'OWNER' || admin.status !== 'active')
        return { outcome: 'failed', adminUserId, reason: 'owner_not_active' }
      if (q.error !== undefined)
        return {
          outcome: q.error === 'access_denied' ? 'denied' : 'failed',
          adminUserId,
          reason: q.error === 'access_denied' ? 'provider_denied' : 'provider_error',
        }
      if (!q.code || !CODE_RE.test(q.code))
        return { outcome: 'failed', adminUserId, reason: 'code_missing' }
      if (!tokens || !oauthAvailability().available)
        return { outcome: 'failed', adminUserId, reason: 'not_configured' }
      try {
        await tokens.exchangeCode({
          code: q.code,
          redirectUri: deps.env.MELHOR_ENVIO_REDIRECT_URI!,
        })
      } catch (err) {
        if (err instanceof OAuthExchangeError)
          return { outcome: 'failed', adminUserId, reason: `exchange_${err.kind}` }
        deps.log.error({ shipping: 'oauth_exchange_write_failed' }, 'falha ao gravar os tokens')
        return { outcome: 'failed', adminUserId, reason: 'exchange_storage' }
      }
      // Outra conta pode ter outros preços: cotações em cache deixam de valer.
      cache.clear()
      return { outcome: 'connected', adminUserId, reason: 'ok' }
    },

    /** Estado operacional para o painel (sem valores secretos). */
    async status() {
      const tokenStatus = tokens
        ? await tokens.status()
        : { source: cfg.env === 'fake' ? 'fake' : 'none', expiresAt: null, refreshable: false }
      const expired =
        tokenStatus.expiresAt !== null &&
        new Date(tokenStatus.expiresAt).getTime() <= now().getTime()
      const oauth = oauthAvailability()
      return {
        provider: cfg.env,
        host: cfg.env === 'fake' ? null : MELHOR_ENVIO_HOSTS[cfg.env],
        configured: configured(),
        missing: cfg.missing,
        originCep: cfg.originCep,
        strategy: cfg.strategy,
        services: cfg.allowedServices,
        ttlSeconds: cfg.ttlSeconds,
        token: tokenStatus,
        connection: {
          state:
            tokenStatus.source === 'fake'
              ? ('simulated' as const)
              : tokenStatus.source === 'none'
                ? ('not_connected' as const)
                : expired
                  ? ('expired' as const)
                  : ('connected' as const),
          expiresAt: tokenStatus.expiresAt,
          autoRefresh: tokenStatus.refreshable,
        },
        oauth: { available: oauth.available, missing: oauth.missing, blocked: oauth.blocked },
      }
    },

    /** Somente testes. */
    clearCache: () => cache.clear(),
  }
}

export type ShippingService = ReturnType<typeof createShippingService>
