import type { ShippingOption } from '@dona-linna/shared'
import { z } from 'zod'
import type { PackingStrategy, ProviderProduct } from './packaging.js'
import type { TokenStore } from './token-store.js'

/**
 * Adaptador do Melhor Envio — cotação de fretes (API v2).
 * Documentação oficial: POST {host}/api/v2/me/shipment/calculate, escopo shipping-calculate,
 * cabeçalhos Authorization: Bearer, Accept/Content-Type JSON e User-Agent "Aplicação (e-mail)".
 * Medidas em cm, peso em kg, valor declarado em reais. Use custom_price/custom_delivery_*
 * (refletem taxas/descontos configurados na conta) em vez de price/delivery_*.
 *
 * O formato da resposta 200 não é publicado na referência: a leitura abaixo é defensiva e
 * precisa ser confirmada contra o Sandbox real (docs/SHIPPING.md, pendência).
 */

/** Únicos destinos permitidos (sem URL configurável: evita SSRF). */
export const MELHOR_ENVIO_HOSTS = {
  sandbox: 'https://sandbox.melhorenvio.com.br',
  production: 'https://melhorenvio.com.br',
} as const
export type MelhorEnvioEnv = keyof typeof MELHOR_ENVIO_HOSTS

export const CALCULATE_PATH = '/api/v2/me/shipment/calculate'

export type ProviderErrorKind =
  'not_configured' | 'auth' | 'rate_limited' | 'timeout' | 'unavailable' | 'invalid_response'

export class ShippingProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    readonly detail?: Record<string, unknown>,
  ) {
    super(`frete: ${kind}`)
    this.name = 'ShippingProviderError'
  }
}

export type CarrierQuote = {
  options: ShippingOption[]
  unavailableServices: number
  noCoverage: boolean
}

export interface ShippingProvider {
  readonly env: string
  calculate(input: {
    fromCep: string
    toCep: string
    products: ProviderProduct[]
    expectedVolumes: number
    strategy: PackingStrategy
  }): Promise<CarrierQuote>
}

// --- Leitura da resposta -------------------------------------------------------------------

const money = z.union([z.string(), z.number()])
const range = z.object({ min: z.number(), max: z.number() }).partial()
const serviceSchema = z.looseObject({
  id: z.union([z.number(), z.string()]),
  name: z.string().optional(),
  error: z.unknown().optional(),
  price: money.optional(),
  custom_price: money.optional(),
  delivery_time: z.number().optional(),
  custom_delivery_time: z.number().optional(),
  delivery_range: range.optional(),
  custom_delivery_range: range.optional(),
  packages: z.array(z.unknown()).optional(),
  company: z.looseObject({ name: z.string().optional() }).optional(),
})

/**
 * Valor monetário do provedor → centavos inteiros, sem ponto flutuante:
 * "15.47" → 1547, "15.4" → 1540, "15" → 1500, 15.47 → 1547. Inválido/negativo → null.
 */
export function moneyToCents(v: string | number): number | null {
  const s = typeof v === 'number' ? (Number.isFinite(v) ? v.toFixed(2) : '') : v.trim()
  const m = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(s)
  if (!m) return null
  return Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'))
}

const MAX_DAYS = 120
const validDay = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MAX_DAYS

/** Normaliza a resposta: só serviços sem erro, com preço e prazo válidos; ordenados. */
export function normalizeServices(
  raw: unknown,
  opts: {
    allowedServices: string[]
    expectedVolumes: number
    strategy: PackingStrategy
    simulated?: boolean
  },
): CarrierQuote {
  const list = Array.isArray(raw) ? raw : null
  if (!list) throw new ShippingProviderError('invalid_response', { reason: 'not_array' })
  const options: ShippingOption[] = []
  let unavailable = 0
  for (const item of list) {
    const parsed = serviceSchema.safeParse(item)
    if (!parsed.success) {
      unavailable++
      continue
    }
    const s = parsed.data
    const id = String(s.id)
    if (!/^\d{1,6}$/.test(id)) {
      unavailable++
      continue
    }
    // Serviço que o provedor diz não atender (trecho, medidas, peso...): fica de fora.
    if (s.error !== undefined && s.error !== null && s.error !== '') {
      unavailable++
      continue
    }
    if (opts.allowedServices.length > 0 && !opts.allowedServices.includes(id)) continue
    const priceRaw = s.custom_price ?? s.price
    const priceCents = priceRaw === undefined ? null : moneyToCents(priceRaw)
    const r = s.custom_delivery_range ?? s.delivery_range
    const single = s.custom_delivery_time ?? s.delivery_time
    const min = r?.min ?? single
    const max = r?.max ?? single
    if (priceCents === null || priceCents <= 0 || !validDay(min) || !validDay(max) || min > max) {
      unavailable++
      continue
    }
    // Uma bolsa embalada por volume: serviço que juntou volumes não corresponde à embalagem real.
    if (
      opts.strategy === 'one_volume_per_unit' &&
      s.packages !== undefined &&
      s.packages.length !== opts.expectedVolumes
    ) {
      unavailable++
      continue
    }
    const carrier = s.company?.name?.trim()
    const serviceName = s.name?.trim()
    if (!carrier || !serviceName) {
      unavailable++
      continue
    }
    options.push({
      serviceId: id,
      carrier: carrier.slice(0, 60),
      serviceName: serviceName.slice(0, 60),
      priceCents,
      deliveryDaysMin: min,
      deliveryDaysMax: max,
      simulated: opts.simulated === true,
    })
  }
  options.sort(
    (a, b) =>
      a.priceCents - b.priceCents ||
      a.deliveryDaysMax - b.deliveryDaysMax ||
      Number(a.serviceId) - Number(b.serviceId),
  )
  return { options, unavailableServices: unavailable, noCoverage: false }
}

// --- Cliente HTTP ---------------------------------------------------------------------------

/** Janela deslizante simples: protege a cota da conta (250/min no provedor). */
export function createCallLimiter(maxPerMinute: number, now: () => number = Date.now) {
  const calls: number[] = []
  return () => {
    const t = now()
    while (calls.length && calls[0]! <= t - 60_000) calls.shift()
    if (calls.length >= maxPerMinute) return false
    calls.push(t)
    return true
  }
}

export type MelhorEnvioClientOptions = {
  env: MelhorEnvioEnv
  /**
   * SOMENTE TESTES: endereço do provedor HTTP simulado (MELHOR_ENVIO_FAKE_HOST, validado na
   * configuração: só com MELHOR_ENVIO_ENV=fake e http://127.0.0.1:porta). Opções saem como simulação.
   */
  fakeHost?: string
  tokens: TokenStore
  userAgent: string
  timeoutMs: number
  allowedServices: string[]
  maxCallsPerMinute: number
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  log?: { warn: (o: object, m: string) => void; error: (o: object, m: string) => void }
}

const RETRY_BASE_MS = 300
const MAX_RETRY_AFTER_MS = 2000

export function createMelhorEnvioClient(o: MelhorEnvioClientOptions): ShippingProvider {
  const host = o.fakeHost ?? MELHOR_ENVIO_HOSTS[o.env]
  const simulated = o.fakeHost !== undefined
  const fetchImpl = o.fetchImpl ?? fetch
  const sleep = o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  const allow = createCallLimiter(o.maxCallsPerMinute)
  const log = o.log

  async function post(body: unknown, token: string): Promise<Response> {
    if (!allow()) throw new ShippingProviderError('rate_limited', { reason: 'local_limit' })
    try {
      return await fetchImpl(`${host}${CALCULATE_PATH}`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          'user-agent': o.userAgent,
        },
        body: JSON.stringify(body),
        // Redirecionamento não é seguido (destino fixo).
        redirect: 'error',
        signal: AbortSignal.timeout(o.timeoutMs),
      })
    } catch (err) {
      const name = (err as Error).name
      throw new ShippingProviderError(
        name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'unavailable',
      )
    }
  }

  return {
    env: simulated ? 'fake' : o.env,
    async calculate({ fromCep, toCep, products, expectedVolumes, strategy }) {
      let token = await o.tokens.getAccessToken()
      if (!token) throw new ShippingProviderError('not_configured', { reason: 'token' })
      const body = {
        from: { postal_code: fromCep },
        to: { postal_code: toCep },
        products,
        options: { receipt: false, own_hand: false },
        ...(o.allowedServices.length ? { services: o.allowedServices.join(',') } : {}),
      }

      let refreshed = false
      // No máximo 2 tentativas por falha passageira (+1 após renovar token).
      for (let attempt = 1; ; attempt++) {
        let res: Response
        try {
          res = await post(body, token)
        } catch (err) {
          const kind = (err as ShippingProviderError).kind
          if ((kind === 'timeout' || kind === 'unavailable') && attempt < 2) {
            await sleep(RETRY_BASE_MS * attempt + Math.floor(Math.random() * 100))
            continue
          }
          log?.warn({ provider: 'melhor_envio', kind, attempt }, 'falha ao cotar frete')
          throw err
        }

        if (res.status === 401 || res.status === 403) {
          if (!refreshed && res.status === 401 && (await o.tokens.onUnauthorized())) {
            refreshed = true
            const next = await o.tokens.getAccessToken()
            if (next) {
              token = next
              continue
            }
          }
          log?.error(
            { provider: 'melhor_envio', status: res.status },
            'autorização do Melhor Envio recusada',
          )
          throw new ShippingProviderError('auth', { status: res.status })
        }
        if (res.status === 429) {
          if (attempt < 2) {
            const ra = Number(res.headers.get('retry-after'))
            const wait =
              Number.isFinite(ra) && ra > 0
                ? Math.min(ra * 1000, MAX_RETRY_AFTER_MS)
                : RETRY_BASE_MS
            await sleep(wait)
            continue
          }
          throw new ShippingProviderError('rate_limited', { status: 429 })
        }
        if (res.status >= 500) {
          if (attempt < 2) {
            await sleep(RETRY_BASE_MS * attempt + Math.floor(Math.random() * 100))
            continue
          }
          log?.warn({ provider: 'melhor_envio', status: res.status }, 'Melhor Envio indisponível')
          throw new ShippingProviderError('unavailable', { status: res.status })
        }
        if (res.status === 422 || res.status === 400) {
          // Dados recusados pelo provedor (na prática: CEP de destino sem cobertura/inválido).
          log?.warn(
            { provider: 'melhor_envio', status: res.status },
            'cotação recusada pelo provedor',
          )
          return { options: [], unavailableServices: 0, noCoverage: true }
        }
        if (!res.ok) throw new ShippingProviderError('unavailable', { status: res.status })

        let json: unknown
        try {
          json = await res.json()
        } catch {
          throw new ShippingProviderError('invalid_response', { reason: 'json' })
        }
        return normalizeServices(json, {
          allowedServices: o.allowedServices,
          expectedVolumes,
          strategy,
          simulated,
        })
      }
    },
  }
}

/**
 * Provedor SIMULADO, só para testes automatizados e E2E com banco *_test (a configuração
 * recusa em produção). Valores determinísticos, marcados como simulados na resposta e na tela.
 */
export function createFakeProvider(): ShippingProvider {
  return {
    env: 'fake',
    async calculate({ toCep, products }) {
      const weight = products.reduce((s, p) => s + p.weight * p.quantity, 0)
      // CEP terminado em 999: simula trecho sem cobertura.
      if (toCep.endsWith('999')) return { options: [], unavailableServices: 2, noCoverage: false }
      const base = 1500 + Math.round(weight * 1000) + Number(toCep.slice(0, 1)) * 100
      return {
        unavailableServices: 0,
        noCoverage: false,
        options: [
          {
            serviceId: '1',
            carrier: 'Transportadora Simulada',
            serviceName: 'Econômico (teste)',
            priceCents: base,
            deliveryDaysMin: 5,
            deliveryDaysMax: 8,
            simulated: true,
          },
          {
            serviceId: '2',
            carrier: 'Transportadora Simulada',
            serviceName: 'Rápido (teste)',
            priceCents: base + 1200,
            deliveryDaysMin: 2,
            deliveryDaysMax: 3,
            simulated: true,
          },
        ],
      }
    },
  }
}
