'use client'

import { CART_LIMITS, addItem, cartItemCount } from '@dona-linna/shared/cart'
import type { PublicVariant } from '@dona-linna/shared'
import Link from 'next/link'
import { useState } from 'react'
import { updateCart } from '@/lib/cart-store'
import { Button } from '../ui/Button'

type Feedback = { tone: 'success' | 'warning' | 'danger'; text: string; showLink: boolean }

/**
 * Adiciona a cor escolhida à sacola. Não reserva estoque e não fixa preço: o servidor
 * confere tudo de novo na sacola. Cor esgotada não pode ser adicionada.
 */
export function AddToBag({
  productSlug,
  productName,
  variant,
  variantLabel,
}: {
  productSlug: string
  productName: string
  variant: PublicVariant | undefined
  variantLabel: string | null
}) {
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  function add() {
    if (!variant) {
      setFeedback({ tone: 'danger', text: 'Escolha uma cor antes de adicionar.', showLink: false })
      return
    }
    if (!variant.available) return
    let result: ReturnType<typeof addItem> | undefined
    const next = updateCart((s) => {
      result = addItem(s, {
        productSlug,
        sku: variant.sku,
        quantity: 1,
        seenPriceCents: variant.priceCents,
      })
      return result.state
    })
    const total = cartItemCount(next)
    const bag = `${total} ${total === 1 ? 'item' : 'itens'} na sacola.`
    if (result?.outcome === 'full')
      setFeedback({
        tone: 'warning',
        text: `A sacola aceita até ${CART_LIMITS.maxLines} cores diferentes. Remova algum item para adicionar esta.`,
        showLink: true,
      })
    else if (result?.outcome === 'limited')
      setFeedback({
        tone: 'warning',
        text: `Você já tem o máximo de ${CART_LIMITS.maxQuantityPerLine} unidades desta cor na sacola.`,
        showLink: true,
      })
    else
      setFeedback({
        tone: 'success',
        text: `${productName}${variantLabel ? ` (${variantLabel})` : ''} adicionada à sacola. ${bag}`,
        showLink: true,
      })
  }

  const disabled = variant !== undefined && !variant.available
  const toneClass = {
    success: 'border-success/30 bg-success-soft text-success',
    warning: 'border-warning/30 bg-warning-soft text-warning',
    danger: 'border-danger/30 bg-danger-soft text-danger',
  }

  return (
    <div className="flex flex-col gap-3">
      <Button onClick={add} disabled={disabled} className="w-full sm:w-auto">
        <BagIcon />
        {disabled ? 'Indisponível nesta cor' : 'Adicionar à sacola'}
      </Button>
      <div aria-live="polite">
        {feedback && (
          <div
            className={`flex flex-col gap-2 rounded-control border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between ${toneClass[feedback.tone]}`}
          >
            <span>{feedback.text}</span>
            {feedback.showLink && (
              <Link
                href="/sacola"
                className="shrink-0 whitespace-nowrap font-medium text-cocoa underline underline-offset-4"
              >
                Ver sacola
              </Link>
            )}
          </div>
        )}
      </div>
      <p className="text-[0.8rem] leading-relaxed text-muted">
        Adicionar à sacola não reserva a bolsa. Preço e disponibilidade são conferidos de novo na
        sacola.
      </p>
    </div>
  )
}

export function BagIcon({ className = 'size-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <path d="M8 9V7a4 4 0 0 1 8 0v2" strokeLinecap="round" />
      <path
        d="M5 9h14l-1.2 10.2A2 2 0 0 1 15.8 21H8.2a2 2 0 0 1-2-1.8L5 9Z"
        strokeLinejoin="round"
      />
    </svg>
  )
}
