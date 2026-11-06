'use client'

import { cartItemCount } from '@dona-linna/shared/cart'
import Link from 'next/link'
import { useCart } from '@/lib/cart-store'
import { BagIcon } from './AddToBag'

/** Acesso à sacola no cabeçalho, com a quantidade de itens (lida do navegador). */
export function CartLink() {
  const cart = useCart()
  const count = cart ? cartItemCount(cart) : 0
  const label = count === 0 ? 'Sacola vazia' : `Sacola: ${count} ${count === 1 ? 'item' : 'itens'}`
  return (
    <Link
      href="/sacola"
      aria-label={label}
      data-testid="cart-link"
      className="relative inline-flex size-11 items-center justify-center rounded-full text-ink hover:bg-rose-mist"
    >
      <BagIcon className="size-6" />
      {count > 0 && (
        <span
          aria-hidden="true"
          className="absolute right-0.5 top-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-cocoa px-1 text-[0.68rem] font-medium leading-5 text-white tabular-nums"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  )
}
