'use client'

import type { CartState } from '@dona-linna/shared/cart'
import { formatBRL } from '@dona-linna/shared/format'
import {
  deliveryLabel,
  isValidCep,
  maskCep,
  normalizeCep,
} from '@dona-linna/shared/shipping-format'
import type { ShippingQuoteOption, ShippingQuoteResponse } from '@dona-linna/shared'
import { useId, useRef, useState, type FormEvent } from 'react'
import { requestShippingQuote } from '@/lib/quote'
import { setShippingSelection, type ShippingSelection } from '@/lib/shipping-store'
import { Button } from '../ui/Button'
import { Input } from '../ui/Field'

/** Chave dos itens: se a sacola muda, as opções já mostradas deixam de valer. */
export const itemsKey = (cart: CartState) =>
  cart.items.map((i) => `${i.productSlug}|${i.sku}|${i.quantity}`).join(',')

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; result: ShippingQuoteResponse; forItems: string }
  | { status: 'error'; message: string }

/**
 * Consulta de frete por CEP. Só consulta ao clicar em "Calcular frete" (ou Enter), nunca a
 * cada tecla. Mostra apenas o que o servidor devolveu do provedor; falha nunca vira valor zero.
 * A escolha guarda só CEP + vale assinado (sessionStorage desta aba).
 */
export function ShippingEstimator({
  cart,
  selection,
  cep: controlledCep,
  onCepChange,
  heading = 'Frete',
  hideCepInput = false,
}: {
  cart: CartState
  selection: ShippingSelection | null
  /** Quando o CEP vem de outro campo (endereço do checkout). */
  cep?: string
  onCepChange?: (cep: string) => void
  heading?: string
  hideCepInput?: boolean
}) {
  const id = useId()
  const [ownCep, setOwnCep] = useState(() => (selection ? maskCep(selection.cep) : ''))
  const cep = controlledCep ?? ownCep
  const [error, setError] = useState<string | null>(null)
  const [state, setState] = useState<State>({ status: 'idle' })
  const abort = useRef<AbortController | null>(null)
  const key = itemsKey(cart)

  function changeCep(value: string) {
    const masked = maskCep(value)
    if (onCepChange) onCepChange(masked)
    else setOwnCep(masked)
    setError(null)
    // CEP diferente do cotado: a escolha anterior deixa de valer.
    if (selection && normalizeCep(masked) !== selection.cep) setShippingSelection(null)
    if (state.status === 'done' && normalizeCep(masked) !== state.result.cep)
      setState({ status: 'idle' })
  }

  async function calculate(e?: FormEvent) {
    e?.preventDefault()
    if (!isValidCep(cep)) {
      setError('Informe um CEP válido com 8 dígitos.')
      return
    }
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setError(null)
    setState({ status: 'loading' })
    try {
      const result = await requestShippingQuote(normalizeCep(cep), cart, controller.signal)
      setState({ status: 'done', result, forItems: key })
      // Escolha anterior para outro CEP/sacola não vale mais.
      if (
        selection &&
        !result.options.some(
          (o) => o.serviceId === selection.serviceId && result.cep === selection.cep,
        )
      )
        setShippingSelection(null)
    } catch (err) {
      if ((err as Error).name === 'AbortError') return
      setState({ status: 'error', message: (err as Error).message })
    }
  }

  function choose(o: ShippingQuoteOption, forCep: string) {
    setShippingSelection({ cep: forCep, selectionToken: o.selectionToken, serviceId: o.serviceId })
  }

  // Opções calculadas para outra composição da sacola não são mostradas.
  const result = state.status === 'done' && state.forItems === key ? state.result : null
  const stale = state.status === 'done' && state.forItems !== key

  return (
    <section
      aria-labelledby={`${id}-h`}
      className="flex flex-col gap-3"
      data-testid="shipping-estimator"
    >
      <h3
        id={`${id}-h`}
        className="text-[0.78rem] font-medium uppercase tracking-[0.14em] text-cocoa"
      >
        {heading}
      </h3>
      {!hideCepInput ? (
        <form onSubmit={calculate} noValidate className="flex flex-col gap-2">
          <label htmlFor={`${id}-cep`} className="text-sm text-ink">
            CEP de entrega
          </label>
          <div className="flex gap-2">
            <Input
              id={`${id}-cep`}
              inputMode="numeric"
              autoComplete="postal-code"
              placeholder="00000-000"
              value={cep}
              onChange={(e) => changeCep(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-err` : undefined}
              maxLength={9}
            />
            <Button
              type="submit"
              variant="secondary"
              className="shrink-0 whitespace-nowrap"
              disabled={state.status === 'loading'}
            >
              {state.status === 'loading' ? 'Calculando…' : 'Calcular frete'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => void calculate()}
            disabled={state.status === 'loading'}
          >
            {state.status === 'loading' ? 'Calculando…' : 'Calcular frete'}
          </Button>
          <span className="text-sm text-muted">para o CEP {cep || '—'}</span>
        </div>
      )}
      {error && (
        <p id={`${id}-err`} role="alert" className="text-[0.82rem] text-danger">
          {error}
        </p>
      )}
      <div aria-live="polite" className="flex flex-col gap-2">
        {state.status === 'loading' && (
          <p className="text-sm text-muted">Consultando transportadoras…</p>
        )}
        {state.status === 'error' && (
          <p role="alert" className="text-[0.85rem] text-danger">
            {state.message}
          </p>
        )}
        {stale && (
          <p className="text-[0.85rem] text-warning">A sacola mudou. Calcule o frete novamente.</p>
        )}
        {result && result.status !== 'ok' && (
          <p className="text-[0.85rem] text-warning" data-testid="shipping-message">
            {result.message ??
              (result.status === 'no_options'
                ? 'Não encontramos modalidades de entrega para este CEP.'
                : 'Não foi possível calcular o frete para esta sacola.')}
          </p>
        )}
        {result && result.status === 'ok' && (
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">
              Modalidades de entrega para o CEP {maskCep(result.cep)}
            </legend>
            {result.options.map((o) => {
              const checked = selection?.serviceId === o.serviceId && selection.cep === result.cep
              return (
                <label
                  key={o.serviceId}
                  className={`flex cursor-pointer items-start justify-between gap-3 rounded-control border px-3 py-2.5 text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-cocoa ${
                    checked
                      ? 'border-cocoa bg-rose-mist'
                      : 'border-line bg-white hover:border-cocoa'
                  }`}
                >
                  <span className="flex items-start gap-3">
                    <input
                      type="radio"
                      name={`${id}-servico`}
                      value={o.serviceId}
                      checked={checked}
                      onChange={() => choose(o, result.cep)}
                      className="mt-1 accent-cocoa"
                    />
                    <span className="flex flex-col">
                      <span className="font-medium text-ink">
                        {o.carrier} · {o.serviceName}
                      </span>
                      <span className="text-[0.8rem] text-muted">
                        {deliveryLabel(o.deliveryDaysMin, o.deliveryDaysMax)}
                      </span>
                      {o.simulated && (
                        <span className="text-[0.72rem] font-medium uppercase tracking-wide text-warning">
                          Simulação de teste — não é preço real
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="whitespace-nowrap font-medium tabular-nums text-rose-deep">
                    {formatBRL(o.priceCents)}
                  </span>
                </label>
              )
            })}
            <p className="text-[0.75rem] text-muted">
              Valores e prazos informados pelas transportadoras, válidos por alguns minutos. O prazo
              conta a partir da postagem.
            </p>
          </fieldset>
        )}
      </div>
    </section>
  )
}
