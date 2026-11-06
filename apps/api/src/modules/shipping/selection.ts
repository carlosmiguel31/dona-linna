import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { ShippingOption, ShippingSelectionInvalidReason } from '@dona-linna/shared'

/**
 * Vale de seleção de frete (Rodada 05).
 *
 * Quando o servidor recebe as modalidades do provedor, cada uma ganha um vale assinado (HMAC
 * SHA-256) que amarra: serviço, preço, prazo, CEP de origem, CEP de destino, itens e
 * quantidades (itemsHash) e embalagem/valor declarado (packHash), com validade curta.
 * O navegador só devolve o vale: nunca preço, prazo ou serviço "soltos". Qualquer mudança
 * na sacola, no CEP, na origem, nas medidas ou nos preços invalida a seleção.
 *
 * Replay: o vale só reproduz exatamente a mesma cotação, para a mesma sacola, dentro da
 * validade. Antes de uma compra real (Rodada 06) o pedido deve cotar de novo no provedor.
 */

type Payload = {
  v: 1
  /** Ambiente do provedor (sandbox/production/fake). */
  env: string
  sid: string
  car: string
  svc: string
  p: number
  dmin: number
  dmax: number
  sim: boolean
  o: string
  d: string
  ih: string
  ph: string
  /** Expiração (epoch em segundos). */
  exp: number
}

const b64 = (buf: Buffer | string) => Buffer.from(buf).toString('base64url')
const sha = (s: string) => createHash('sha256').update(s).digest('base64url')

/** Itens e quantidades (ordem não importa). */
export function itemsHash(items: { productSlug: string; sku: string; quantity: number }[]) {
  return sha(
    items
      .map((i) => `${i.productSlug}|${i.sku}|${i.quantity}`)
      .sort()
      .join('\n'),
  )
}

/** Tudo que muda o resultado do provedor: volumes, medidas, pesos, valores, estratégia, serviços. */
export function packHash(parts: unknown) {
  return sha(JSON.stringify(parts))
}

export type SelectionContext = {
  env: string
  originCep: string
  destCep: string
  itemsHash: string
  packHash: string
}

export function signSelection(
  secret: string,
  ctx: SelectionContext,
  option: ShippingOption,
  expiresAt: Date,
): string {
  const payload: Payload = {
    v: 1,
    env: ctx.env,
    sid: option.serviceId,
    car: option.carrier,
    svc: option.serviceName,
    p: option.priceCents,
    dmin: option.deliveryDaysMin,
    dmax: option.deliveryDaysMax,
    sim: option.simulated,
    o: ctx.originCep,
    d: ctx.destCep,
    ih: ctx.itemsHash,
    ph: ctx.packHash,
    exp: Math.floor(expiresAt.getTime() / 1000),
  }
  const body = b64(JSON.stringify(payload))
  const sig = b64(createHmac('sha256', secret).update(body).digest())
  return `${body}.${sig}`
}

export type VerifyResult =
  | { ok: true; option: ShippingOption; expiresAt: Date }
  | { ok: false; reason: ShippingSelectionInvalidReason }

export function verifySelection(
  secret: string,
  token: string,
  ctx: SelectionContext,
  now = new Date(),
): VerifyResult {
  const [body, sig, extra] = token.split('.')
  if (!body || !sig || extra !== undefined) return { ok: false, reason: 'tampered' }
  const expected = createHmac('sha256', secret).update(body).digest()
  let given: Buffer
  try {
    given = Buffer.from(sig, 'base64url')
  } catch {
    return { ok: false, reason: 'tampered' }
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return { ok: false, reason: 'tampered' }

  let p: Payload
  try {
    p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Payload
  } catch {
    return { ok: false, reason: 'tampered' }
  }
  if (p.v !== 1 || p.env !== ctx.env) return { ok: false, reason: 'tampered' }
  if (p.exp * 1000 <= now.getTime()) return { ok: false, reason: 'expired' }
  if (p.o !== ctx.originCep) return { ok: false, reason: 'origin_changed' }
  if (p.d !== ctx.destCep) return { ok: false, reason: 'cep_changed' }
  if (p.ih !== ctx.itemsHash || p.ph !== ctx.packHash) return { ok: false, reason: 'items_changed' }
  return {
    ok: true,
    expiresAt: new Date(p.exp * 1000),
    option: {
      serviceId: p.sid,
      carrier: p.car,
      serviceName: p.svc,
      priceCents: p.p,
      deliveryDaysMin: p.dmin,
      deliveryDaysMax: p.dmax,
      simulated: p.sim,
    },
  }
}
