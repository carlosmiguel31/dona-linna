import { formatBRL, parseBRLToCents } from '@dona-linna/shared'

export const money = (cents: number) => formatBRL(cents)

/** "259,90" → 25990; vazio → null; inválido → undefined. */
export function parseMoney(text: string): number | null | undefined {
  if (text.trim() === '') return null
  try {
    return parseBRLToCents(text)
  } catch {
    return undefined
  }
}

/** 25990 → "259,90" (para preencher campos de edição). */
export const moneyInput = (cents: number | null) =>
  cents === null ? '' : (cents / 100).toFixed(2).replace('.', ',')

export const dateTime = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso))

export const PRODUCT_STATUS: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'neutral' }
> = {
  active: { label: 'Publicada', tone: 'success' },
  draft: { label: 'Rascunho', tone: 'warning' },
  inactive: { label: 'Inativa', tone: 'neutral' },
}

export const COLLECTION_STATUS: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'neutral' }
> = {
  published: { label: 'Publicada', tone: 'success' },
  draft: { label: 'Rascunho', tone: 'warning' },
  archived: { label: 'Arquivada', tone: 'neutral' },
}

export const MOVEMENT_LABEL: Record<string, string> = {
  inbound: 'Entrada',
  adjustment: 'Ajuste',
  return: 'Devolução',
  loss: 'Perda/avaria',
  sale: 'Venda',
}
