'use client'

import { useSyncExternalStore } from 'react'

/**
 * Modalidade de frete escolhida (Rodada 05). Guarda SÓ o CEP e o vale assinado pelo servidor,
 * no sessionStorage desta aba (some ao fechar a aba). Preço, prazo e serviço exibidos vêm
 * sempre da cotação do servidor, que confere o vale — nada daqui é fonte de verdade.
 */
export type ShippingSelection = { cep: string; selectionToken: string; serviceId: string }

const KEY = 'donalinna:frete:v1'
const listeners = new Set<() => void>()
let memory: string | null = null
let cacheText: string | null | undefined
let cache: ShippingSelection | null = null

function read(): string | null {
  try {
    return window.sessionStorage.getItem(KEY)
  } catch {
    return memory
  }
}

function write(text: string | null) {
  try {
    if (text === null) window.sessionStorage.removeItem(KEY)
    else window.sessionStorage.setItem(KEY, text)
  } catch {
    memory = text
  }
}

function parse(text: string | null): ShippingSelection | null {
  if (!text) return null
  try {
    const v = JSON.parse(text) as Partial<ShippingSelection>
    if (
      typeof v.cep === 'string' &&
      /^\d{8}$/.test(v.cep) &&
      typeof v.selectionToken === 'string' &&
      v.selectionToken.length > 10 &&
      v.selectionToken.length < 2048 &&
      typeof v.serviceId === 'string'
    )
      return { cep: v.cep, selectionToken: v.selectionToken, serviceId: v.serviceId }
  } catch {
    // conteúdo inválido: ignorado
  }
  return null
}

export function getShippingSelection(): ShippingSelection | null {
  const text = read()
  if (text !== cacheText) {
    cacheText = text
    cache = parse(text)
  }
  return cache
}

export function setShippingSelection(sel: ShippingSelection | null) {
  const text = sel ? JSON.stringify(sel) : null
  write(text)
  cacheText = text
  cache = sel
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** null durante a renderização no servidor e quando não há escolha. */
export function useShippingSelection(): ShippingSelection | null {
  return useSyncExternalStore(subscribe, getShippingSelection, () => null)
}

/** Somente testes. */
export function __resetShippingStoreForTests() {
  memory = null
  cacheText = undefined
  cache = null
}
