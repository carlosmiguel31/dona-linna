/**
 * Sacola de compras no navegador (Rodada 04). Sem Zod: este módulo vai para o bundle da loja.
 *
 * O que fica guardado é só o necessário para refazer a cotação no servidor: slug da bolsa,
 * SKU da cor e quantidade. `seenPriceCents` é o preço mostrado quando a pessoa adicionou e
 * serve APENAS para avisar que o preço mudou — nunca entra em cálculo (o servidor recalcula
 * tudo com os preços do banco).
 */

export const CART_LIMITS = {
  /** Cores diferentes na sacola. */
  maxLines: 20,
  /** Unidades da mesma cor. */
  maxQuantityPerLine: 10,
  couponCodeMaxLength: 40,
  slugMaxLength: 120,
  skuMaxLength: 64,
} as const

/** Mesmo formato aceito pelo cadastro de cores (catalog-schemas). */
export const SKU_PATTERN = /^[A-Z0-9][A-Z0-9-]{1,63}$/
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export type CartItem = {
  productSlug: string
  sku: string
  quantity: number
  /** Preço exibido quando foi adicionado (só para o aviso de mudança). */
  seenPriceCents: number | null
}

export type CartState = {
  version: 1
  items: CartItem[]
  /** Código promocional digitado (não é dado pessoal). */
  couponCode: string | null
}

export const CART_STORAGE_KEY = 'donalinna:sacola:v1'

export const emptyCart = (): CartState => ({ version: 1, items: [], couponCode: null })

const isQty = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= CART_LIMITS.maxQuantityPerLine

function cleanItem(raw: unknown): CartItem | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.productSlug !== 'string' || r.productSlug.length > CART_LIMITS.slugMaxLength)
    return null
  if (!SLUG.test(r.productSlug)) return null
  if (typeof r.sku !== 'string' || !SKU_PATTERN.test(r.sku)) return null
  if (!isQty(r.quantity)) return null
  const seen =
    typeof r.seenPriceCents === 'number' &&
    Number.isSafeInteger(r.seenPriceCents) &&
    r.seenPriceCents >= 0
      ? r.seenPriceCents
      : null
  return { productSlug: r.productSlug, sku: r.sku, quantity: r.quantity, seenPriceCents: seen }
}

/**
 * Lê o que estava no navegador sem confiar: formato desconhecido, itens inválidos ou
 * repetidos são descartados (o repetido soma, respeitando o limite).
 */
export function parseStoredCart(text: string | null): CartState {
  if (!text) return emptyCart()
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return emptyCart()
  }
  if (!raw || typeof raw !== 'object' || (raw as { version?: unknown }).version !== 1)
    return emptyCart()
  const r = raw as { items?: unknown; couponCode?: unknown }
  let state = emptyCart()
  if (Array.isArray(r.items)) {
    for (const it of r.items.slice(0, CART_LIMITS.maxLines * 2)) {
      const item = cleanItem(it)
      if (item) state = addItem(state, item).state
    }
  }
  state.couponCode = normalizeCouponInput(typeof r.couponCode === 'string' ? r.couponCode : '')
  return state
}

/** Mesma normalização do servidor (normalizeCouponCode): sem espaços, maiúsculas. */
export function normalizeCouponInput(code: string): string | null {
  const c = code.replace(/\s+/g, '').toUpperCase().slice(0, CART_LIMITS.couponCodeMaxLength)
  return c === '' ? null : c
}

export type AddResult = {
  state: CartState
  /** Quanto efetivamente entrou (pode ser menos que o pedido por causa do limite). */
  added: number
  outcome: 'added' | 'limited' | 'full'
}

/** Adiciona (ou soma à mesma cor), respeitando os limites. Imutável. */
export function addItem(state: CartState, item: CartItem): AddResult {
  const existing = state.items.find((i) => i.sku === item.sku)
  if (!existing && state.items.length >= CART_LIMITS.maxLines)
    return { state, added: 0, outcome: 'full' }
  const current = existing?.quantity ?? 0
  const next = Math.min(CART_LIMITS.maxQuantityPerLine, current + item.quantity)
  const added = next - current
  if (added <= 0) return { state, added: 0, outcome: 'limited' }
  const items = existing
    ? state.items.map((i) =>
        i.sku === item.sku
          ? { ...i, quantity: next, seenPriceCents: item.seenPriceCents ?? i.seenPriceCents }
          : i,
      )
    : [...state.items, { ...item, quantity: next }]
  return {
    state: { ...state, items },
    added,
    outcome: added < item.quantity ? 'limited' : 'added',
  }
}

/** Define a quantidade (1..limite). Quantidade inválida não altera nada. */
export function setQuantity(state: CartState, sku: string, quantity: number): CartState {
  if (!isQty(quantity)) return state
  return { ...state, items: state.items.map((i) => (i.sku === sku ? { ...i, quantity } : i)) }
}

export function removeItem(state: CartState, sku: string): CartState {
  return { ...state, items: state.items.filter((i) => i.sku !== sku) }
}

/** Atualiza o preço de referência depois que a pessoa viu o aviso de mudança. */
export function acknowledgePrices(state: CartState, prices: Record<string, number>): CartState {
  return {
    ...state,
    items: state.items.map((i) =>
      prices[i.sku] !== undefined ? { ...i, seenPriceCents: prices[i.sku]! } : i,
    ),
  }
}

export const cartItemCount = (state: CartState) =>
  state.items.reduce((sum, i) => sum + i.quantity, 0)
