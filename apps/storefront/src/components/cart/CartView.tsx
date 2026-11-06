'use client'

import {
  CART_LIMITS,
  acknowledgePrices,
  normalizeCouponInput,
  removeItem,
  setQuantity,
} from '@dona-linna/shared/cart'
import { formatBRL } from '@dona-linna/shared/format'
import type { QuoteLine, QuoteResponse } from '@dona-linna/shared'
import Link from 'next/link'
import { useEffect, useId, useState, type FormEvent } from 'react'
import { updateCart, useCart } from '@/lib/cart-store'
import { useQuote } from '@/lib/quote'
import { setShippingSelection, useShippingSelection } from '@/lib/shipping-store'
import { deliveryLabel } from '@dona-linna/shared/shipping-format'
import { ProductImage } from '../catalog/ProductImage'
import { Button, ButtonLink } from '../ui/Button'
import { Input } from '../ui/Field'
import { Ornament, Skeleton } from '../ui/primitives'
import { ShippingEstimator } from './ShippingEstimator'

/** Imagem da cotação no formato que o componente de foto espera. */
export const lineImage = (l: QuoteLine) =>
  l.image ? { ...l.image, storageKey: l.image.url ?? l.sku, variantSku: l.sku } : null

export function CartView() {
  const cart = useCart()
  const selection = useShippingSelection()
  const { state, retry } = useQuote(cart, 250, selection)
  const [announce, setAnnounce] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  useClearInvalidShipping(state.status === 'ok' ? state.data : null)

  if (cart === null) return <CartSkeleton />
  if (cart.items.length === 0)
    return (
      <div className="flex flex-col items-center gap-5 rounded-card border border-line bg-white/70 px-6 py-16 text-center">
        <Ornament />
        <h2 className="font-serif text-2xl italic text-ink">Sua sacola está vazia</h2>
        <p className="max-w-sm text-sm text-muted">
          Escolha uma bolsa e a cor que preferir. Ela fica guardada aqui, neste navegador.
        </p>
        <ButtonLink href="/bolsas">Ver bolsas</ButtonLink>
        <p role="status" className="sr-only">
          {announce}
        </p>
      </div>
    )

  const quote: QuoteResponse | null =
    state.status === 'ok' ? state.data : 'previous' in state ? state.previous : null
  const loading = state.status === 'loading' || state.status === 'idle'
  const linesBySku = new Map(quote?.lines.map((l) => [l.sku, l]))
  const changed = quote?.lines.filter((l) => l.priceChanged) ?? []

  function change(sku: string, quantity: number, label: string) {
    updateCart((s) => setQuantity(s, sku, quantity))
    setAnnounce(`Quantidade de ${label} alterada para ${quantity}.`)
  }
  function remove(sku: string, label: string) {
    updateCart((s) => removeItem(s, sku))
    setAnnounce(`${label} removida da sacola.`)
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:gap-12">
      <section aria-labelledby="itens-sacola" className="flex flex-col gap-4">
        <h2 id="itens-sacola" className="sr-only">
          Itens da sacola
        </h2>
        {state.status === 'error' && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-control border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger sm:flex-row sm:items-center sm:justify-between"
          >
            <span>{state.message}</span>
            <Button variant="secondary" size="sm" onClick={retry}>
              Tentar de novo
            </Button>
          </div>
        )}
        {changed.length > 0 && (
          <div
            role="status"
            className="flex flex-col gap-3 rounded-control border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning sm:flex-row sm:items-center sm:justify-between"
          >
            <span>
              {changed.length === 1
                ? 'O preço de um item mudou desde que você o adicionou.'
                : 'O preço de alguns itens mudou desde que você os adicionou.'}{' '}
              Os valores abaixo já são os atuais.
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                updateCart((s) =>
                  acknowledgePrices(
                    s,
                    Object.fromEntries(changed.map((l) => [l.sku, l.priceChanged!.currentCents])),
                  ),
                )
              }
            >
              Entendi
            </Button>
          </div>
        )}
        <ul className="flex flex-col divide-y divide-line rounded-card border border-line bg-white">
          {cart.items.map((item) => (
            <CartLine
              key={item.sku}
              quantity={item.quantity}
              line={linesBySku.get(item.sku) ?? null}
              loading={loading && !linesBySku.has(item.sku)}
              onQuantity={(q, label) => change(item.sku, q, label)}
              onRemove={(label) => remove(item.sku, label)}
            />
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <ButtonLink href="/bolsas" variant="ghost" size="sm">
            Continuar comprando
          </ButtonLink>
          {confirmClear ? (
            <span className="flex flex-wrap items-center gap-2 text-sm text-ink">
              Remover todos os itens?
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  updateCart((s) => ({ ...s, items: [], couponCode: null }))
                  setConfirmClear(false)
                  setAnnounce('Sacola esvaziada.')
                }}
              >
                Sim, esvaziar
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmClear(false)}>
                Cancelar
              </Button>
            </span>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>
              Esvaziar sacola
            </Button>
          )}
        </div>
        <p role="status" className="sr-only">
          {announce}
        </p>
      </section>

      <aside
        aria-labelledby="resumo"
        className="flex flex-col gap-4 lg:sticky lg:top-28 lg:self-start"
      >
        <OrderSummary
          quote={quote}
          loading={loading}
          footer={
            quote?.readyForCheckout && state.status !== 'error' ? (
              <ButtonLink href="/checkout" className="w-full">
                Continuar para identificação
              </ButtonLink>
            ) : (
              <p className="text-sm text-muted">
                {loading
                  ? 'Conferindo preços e disponibilidade…'
                  : 'Ajuste os itens com aviso para continuar.'}
              </p>
            )
          }
        >
          <CouponForm current={cart.couponCode} quote={quote} />
          {quote?.readyForCheckout && (
            <div className="border-t border-line pt-4">
              <ShippingEstimator cart={cart} selection={selection} />
            </div>
          )}
        </OrderSummary>
      </aside>
    </div>
  )
}

function CartLine({
  line,
  quantity,
  loading,
  onQuantity,
  onRemove,
}: {
  line: QuoteLine | null
  quantity: number
  loading: boolean
  onQuantity: (q: number, label: string) => void
  onRemove: (label: string) => void
}) {
  const qtyId = useId()
  if (loading || !line)
    return (
      <li className="flex gap-4 p-4" aria-busy="true">
        <Skeleton className="h-28 w-16 shrink-0" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
        </div>
      </li>
    )
  const label = line.name
    ? `${line.name}${line.color ? ` (${line.color})` : ''}`
    : 'Item indisponível'
  const href = line.name ? `/bolsas/${line.productSlug}?cor=${encodeURIComponent(line.sku)}` : null
  const max = line.maxQuantity ?? CART_LIMITS.maxQuantityPerLine
  const canEdit = line.status === 'ok' || line.status === 'insufficient_stock'

  return (
    <li className="flex gap-4 p-4" data-sku={line.sku}>
      <div className="w-16 shrink-0 sm:w-20">
        <ProductImage
          image={lineImage(line)}
          fallbackAlt={line.name ?? 'Bolsa'}
          sizes="96px"
          className="!rounded-xl"
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div className="min-w-0">
            {href ? (
              <Link
                href={href}
                className="font-serif text-lg italic leading-snug text-ink hover:text-cocoa"
              >
                {line.name}
              </Link>
            ) : (
              <p className="font-serif text-lg italic text-muted">Bolsa indisponível</p>
            )}
            {line.color && (
              <p className="text-sm text-muted">
                Cor: {line.color}
                {line.model ? ` · ${line.model}` : ''}
              </p>
            )}
          </div>
          {line.unitPriceCents !== null && (
            <div className="text-sm sm:text-right">
              <p className="text-muted">
                {formatBRL(line.unitPriceCents)} <span className="sr-only">por unidade</span>
                <span aria-hidden="true">/un.</span>
              </p>
              {line.status === 'ok' && (
                <p className="font-medium text-rose-deep">
                  <span className="sr-only">Subtotal do item: </span>
                  {formatBRL(line.lineTotalCents)}
                </p>
              )}
            </div>
          )}
        </div>

        {line.priceChanged && (
          <p className="text-[0.8rem] text-warning">
            Preço atualizado: de {formatBRL(line.priceChanged.previousCents)} para{' '}
            {formatBRL(line.priceChanged.currentCents)}.
          </p>
        )}
        {line.status === 'insufficient_stock' && (
          <p className="text-[0.85rem] text-warning" role="status">
            {line.maxQuantity === 1
              ? 'Há 1 unidade disponível'
              : `Há ${line.maxQuantity} unidades disponíveis`}{' '}
            nesta cor.{' '}
            <button
              type="button"
              className="font-medium underline underline-offset-4"
              onClick={() => onQuantity(line.maxQuantity!, label)}
            >
              Ajustar para {line.maxQuantity}
            </button>
          </p>
        )}
        {line.status === 'out_of_stock' && (
          <p className="text-[0.85rem] text-danger">
            Esgotada nesta cor. Remova o item para continuar.
          </p>
        )}
        {line.status === 'unavailable' && (
          <p className="text-[0.85rem] text-danger">
            Esta bolsa ou cor não está mais disponível na loja. Remova o item para continuar.
          </p>
        )}

        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          {canEdit ? (
            <div className="flex items-center gap-1" role="group" aria-labelledby={qtyId}>
              <span id={qtyId} className="sr-only">
                Quantidade de {label}
              </span>
              <button
                type="button"
                className="inline-flex size-10 items-center justify-center rounded-full border border-line text-ink hover:border-cocoa disabled:opacity-40"
                aria-label={`Diminuir quantidade de ${label}`}
                disabled={quantity <= 1}
                onClick={() => onQuantity(quantity - 1, label)}
              >
                −
              </button>
              <span
                className="min-w-8 text-center tabular-nums"
                aria-live="polite"
                data-testid="qty"
              >
                {quantity}
              </span>
              <button
                type="button"
                className="inline-flex size-10 items-center justify-center rounded-full border border-line text-ink hover:border-cocoa disabled:opacity-40"
                aria-label={`Aumentar quantidade de ${label}`}
                disabled={quantity >= Math.min(max, CART_LIMITS.maxQuantityPerLine)}
                onClick={() => onQuantity(quantity + 1, label)}
              >
                +
              </button>
            </div>
          ) : (
            <span className="text-sm text-muted">Quantidade: {quantity}</span>
          )}
          <button
            type="button"
            className="min-h-10 text-sm text-cocoa underline-offset-4 hover:underline"
            aria-label={`Remover ${label}`}
            onClick={() => onRemove(label)}
          >
            Remover
          </button>
        </div>
      </div>
    </li>
  )
}

function CouponForm({ current, quote }: { current: string | null; quote: QuoteResponse | null }) {
  const id = useId()
  const [value, setValue] = useState(current ?? '')
  const coupon = quote?.coupon ?? null

  function apply(e: FormEvent) {
    e.preventDefault()
    const code = normalizeCouponInput(value)
    updateCart((s) => ({ ...s, couponCode: code }))
  }

  return (
    <form onSubmit={apply} className="flex flex-col gap-2 border-t border-line pt-4">
      <label
        htmlFor={id}
        className="text-[0.78rem] font-medium uppercase tracking-[0.14em] text-cocoa"
      >
        Cupom promocional
      </label>
      {current ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3 rounded-control bg-rose-mist px-3 py-2 text-sm">
            <span className="font-medium tracking-wide text-ink">{current}</span>
            <button
              type="button"
              className="text-cocoa underline-offset-4 hover:underline"
              onClick={() => {
                setValue('')
                updateCart((s) => ({ ...s, couponCode: null }))
              }}
            >
              Remover cupom
            </button>
          </div>
          {coupon && coupon.code === current && (
            <p
              role="status"
              className={`text-[0.82rem] ${coupon.status === 'applied' ? 'text-success' : 'text-danger'}`}
            >
              {coupon.message}
            </p>
          )}
        </div>
      ) : (
        <div className="flex gap-2">
          <Input
            id={id}
            value={value}
            maxLength={CART_LIMITS.couponCodeMaxLength}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setValue(e.target.value)}
            className="uppercase"
          />
          <Button type="submit" variant="secondary" disabled={!normalizeCouponInput(value)}>
            Aplicar
          </Button>
        </div>
      )}
    </form>
  )
}

/** Resumo de valores — tudo vindo da cotação do servidor. Frete e pagamento: pendentes. */
export function OrderSummary({
  quote,
  loading,
  children,
  footer,
}: {
  quote: QuoteResponse | null
  loading: boolean
  children?: React.ReactNode
  footer?: React.ReactNode
}) {
  const discount = quote?.coupon?.status === 'applied' ? quote.coupon : null
  return (
    <div
      className="flex flex-col gap-4 rounded-card border border-line bg-white p-5 shadow-soft"
      aria-busy={loading}
    >
      <h2 id="resumo" className="font-serif text-xl italic text-ink">
        Resumo
      </h2>
      {quote ? (
        <dl className="flex flex-col gap-2 text-sm" data-testid="summary">
          <div className="flex justify-between gap-4">
            <dt className="text-muted">
              Itens ({quote.itemCount} {quote.itemCount === 1 ? 'unidade' : 'unidades'})
            </dt>
            <dd className="tabular-nums text-ink">{formatBRL(quote.subtotalCents)}</dd>
          </div>
          {discount && (
            <div className="flex justify-between gap-4">
              <dt className="text-success">Desconto do cupom (prévia)</dt>
              <dd className="tabular-nums text-success">− {formatBRL(discount.discountCents)}</dd>
            </div>
          )}
          {quote.shipping.status === 'selected' ? (
            <div className="flex justify-between gap-4" data-testid="shipping-line">
              <dt className="text-muted">
                Frete ({quote.shipping.option.carrier} · {quote.shipping.option.serviceName})
                <span className="block text-[0.75rem]">
                  {deliveryLabel(
                    quote.shipping.option.deliveryDaysMin,
                    quote.shipping.option.deliveryDaysMax,
                  )}
                </span>
              </dt>
              <dd className="tabular-nums text-ink">
                {formatBRL(quote.shipping.option.priceCents)}
              </dd>
            </div>
          ) : (
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Frete</dt>
              <dd className="text-right text-muted">
                {quote.shipping.status === 'invalid' ? 'Calcule novamente' : 'Ainda não calculado'}
              </dd>
            </div>
          )}
          <div className="mt-1 flex justify-between gap-4 border-t border-line pt-3 text-base">
            <dt className="font-medium text-ink">Total parcial, sem frete</dt>
            <dd
              className="font-medium tabular-nums text-rose-deep"
              data-testid="total-before-shipping"
            >
              {formatBRL(quote.totalBeforeShippingCents)}
            </dd>
          </div>
          {quote.totalEstimatedCents !== null && (
            <div className="flex justify-between gap-4 text-base">
              <dt className="font-medium text-ink">Total estimado com frete</dt>
              <dd className="font-medium tabular-nums text-rose-deep" data-testid="total-estimated">
                {formatBRL(quote.totalEstimatedCents)}
              </dd>
            </div>
          )}
        </dl>
      ) : (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      )}
      {children}
      <p className="text-[0.8rem] leading-relaxed text-muted">
        As formas de pagamento ainda serão disponibilizadas. O total final será confirmado ao
        finalizar a compra. {/* Na sacola a mensagem do cupom já aparece junto do código. */}
        {discount && !children ? discount.message : ''}
      </p>
      {footer}
    </div>
  )
}

function CartSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando sacola">
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-28 w-full" />
    </div>
  )
}

/**
 * Quando o servidor diz que a modalidade escolhida não vale mais (sacola, CEP ou cotação
 * mudaram/venceram), a escolha guardada nesta aba é descartada.
 */
export function useClearInvalidShipping(quote: QuoteResponse | null) {
  const invalid = quote?.shipping.status === 'invalid'
  useEffect(() => {
    if (invalid) setShippingSelection(null)
  }, [invalid])
}
