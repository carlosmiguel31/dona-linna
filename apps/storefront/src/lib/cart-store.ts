'use client'

import {
  CART_STORAGE_KEY,
  emptyCart,
  parseStoredCart,
  type CartState,
} from '@dona-linna/shared/cart'
import { useSyncExternalStore } from 'react'

/**
 * Sacola no navegador. Guarda apenas slug, SKU, quantidade, preço visto (só para aviso)
 * e código promocional — nunca dados pessoais. Sincroniza entre abas pelo evento `storage`.
 * Sem acesso ao localStorage (bloqueado/modo privado restrito): funciona só na aba atual.
 */

const listeners = new Set<() => void>()
let memoryFallback: string | null = null
let cacheText: string | null | undefined
let cache: CartState = emptyCart()

function readText(): string | null {
  try {
    return window.localStorage.getItem(CART_STORAGE_KEY)
  } catch {
    return memoryFallback
  }
}

function writeText(text: string) {
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, text)
  } catch {
    memoryFallback = text
  }
}

export function getCartSnapshot(): CartState {
  const text = readText()
  if (text !== cacheText) {
    cacheText = text
    cache = parseStoredCart(text)
  }
  return cache
}

const emit = () => listeners.forEach((l) => l())

function onStorage(e: StorageEvent) {
  if (e.key === CART_STORAGE_KEY || e.key === null) emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener('storage', onStorage)
  }
}

/** Aplica uma alteração (funções puras de @dona-linna/shared/cart) e avisa os componentes. */
export function updateCart(change: (state: CartState) => CartState): CartState {
  const next = change(getCartSnapshot())
  const text = JSON.stringify(next)
  writeText(text)
  cacheText = text
  cache = next
  emit()
  return next
}

/** Durante a renderização no servidor e a hidratação: null (sacola ainda não lida). */
export function useCart(): CartState | null {
  return useSyncExternalStore(subscribe, getCartSnapshot, () => null)
}

/** Somente testes. */
export function __resetCartStoreForTests() {
  memoryFallback = null
  cacheText = undefined
  cache = emptyCart()
}
