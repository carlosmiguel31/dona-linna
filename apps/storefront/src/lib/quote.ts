'use client'

import type { CartState } from '@dona-linna/shared/cart'
import type { QuoteResponse, ShippingQuoteResponse } from '@dona-linna/shared'
import type { ShippingSelection } from './shipping-store'
import { useEffect, useState } from 'react'

/**
 * Cotação no servidor (POST /v1/store/checkout/quote), chamada direto pelo navegador:
 * assim o limite de requisições da API vale por visitante. A resposta é a única fonte de
 * preços, descontos e disponibilidade exibidos na sacola e no checkout.
 */
const API = (process.env.NEXT_PUBLIC_API_URL ?? 'http://127.0.0.1:3333').replace(/\/+$/, '')

export type QuoteState =
  | { status: 'idle' }
  | { status: 'loading'; previous: QuoteResponse | null }
  | { status: 'ok'; data: QuoteResponse }
  | { status: 'error'; message: string; previous: QuoteResponse | null }

export class QuoteError extends Error {}

export async function requestQuote(
  cart: CartState,
  signal?: AbortSignal,
  shipping: ShippingSelection | null = null,
): Promise<QuoteResponse> {
  let res: Response
  try {
    res = await fetch(`${API}/v1/store/checkout/quote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      signal: signal ?? AbortSignal.timeout(10_000),
      body: JSON.stringify({
        items: cart.items.map((i) => ({
          productSlug: i.productSlug,
          sku: i.sku,
          quantity: i.quantity,
          seenPriceCents: i.seenPriceCents,
        })),
        couponCode: cart.couponCode,
        // Só CEP + vale assinado: o servidor confere e calcula o frete do total.
        shipping: shipping ? { cep: shipping.cep, selectionToken: shipping.selectionToken } : null,
      }),
    })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    throw new QuoteError('Não foi possível conferir os preços agora. Verifique sua conexão.')
  }
  if (res.status === 429)
    throw new QuoteError('Muitas atualizações seguidas. Aguarde alguns segundos e tente de novo.')
  if (!res.ok)
    throw new QuoteError(
      res.status === 400
        ? 'A sacola tem itens inválidos. Remova os itens com problema e tente de novo.'
        : 'Não foi possível conferir os preços agora. Tente novamente em instantes.',
    )
  return ((await res.json()) as { data: QuoteResponse }).data
}

/** Refaz a cotação quando a sacola muda (com pequena espera para agrupar cliques). */
export function useQuote(
  cart: CartState | null,
  delayMs = 250,
  shipping: ShippingSelection | null = null,
): {
  state: QuoteState
  retry: () => void
} {
  // Resultado guardado junto da "chave" da sacola a que pertence: se a sacola mudou e a
  // chave não bate, está carregando (mostra o resultado anterior enquanto isso).
  const [result, setResult] = useState<{
    key: string
    attempt: number
    data: QuoteResponse | null
    error: string | null
  } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const key = cart
    ? JSON.stringify([
        cart.items.map((i) => [i.productSlug, i.sku, i.quantity, i.seenPriceCents]),
        cart.couponCode,
        shipping?.selectionToken ?? null,
        shipping?.cep ?? null,
      ])
    : null

  useEffect(() => {
    if (!cart || key === null) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      requestQuote(cart, controller.signal, shipping)
        .then((data) => setResult({ key, attempt, data, error: null }))
        .catch((err: Error) => {
          if (err.name === 'AbortError') return
          setResult((r) => ({ key, attempt, data: r?.data ?? null, error: err.message }))
        })
    }, delayMs)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
    // A chave resume o que importa na sacola; `attempt` força nova tentativa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])

  const retry = () => setAttempt((n) => n + 1)
  let state: QuoteState
  if (key === null) state = { status: 'idle' }
  else if (!result) state = { status: 'loading', previous: null }
  else if (result.key !== key || result.attempt !== attempt)
    state = { status: 'loading', previous: result.data }
  else if (result.error) state = { status: 'error', message: result.error, previous: result.data }
  else state = { status: 'ok', data: result.data! }
  return { state, retry }
}

export class ShippingQuoteError extends Error {}

/**
 * Cotação de frete (POST /v1/store/shipping/quote). Envia só CEP e itens; peso, medidas,
 * preços e origem são do servidor. Falha nunca vira frete zero.
 */
export async function requestShippingQuote(
  cep: string,
  cart: CartState,
  signal?: AbortSignal,
): Promise<ShippingQuoteResponse> {
  let res: Response
  try {
    res = await fetch(`${API}/v1/store/shipping/quote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      signal: signal ?? AbortSignal.timeout(20_000),
      body: JSON.stringify({
        cep,
        items: cart.items.map((i) => ({
          productSlug: i.productSlug,
          sku: i.sku,
          quantity: i.quantity,
        })),
      }),
    })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    throw new ShippingQuoteError('Não foi possível calcular o frete agora. Verifique sua conexão.')
  }
  if (res.status === 429)
    throw new ShippingQuoteError(
      'Muitas consultas de frete seguidas. Aguarde um minuto e tente de novo.',
    )
  if (res.status === 400) throw new ShippingQuoteError('Confira o CEP informado (8 dígitos).')
  if (!res.ok) {
    let message = 'Não foi possível calcular o frete agora. Tente novamente em instantes.'
    try {
      const body = (await res.json()) as { error?: { message?: string } }
      if (res.status === 503 && body.error?.message) message = body.error.message
    } catch {
      // mantém a mensagem padrão
    }
    throw new ShippingQuoteError(message)
  }
  return ((await res.json()) as { data: ShippingQuoteResponse }).data
}
