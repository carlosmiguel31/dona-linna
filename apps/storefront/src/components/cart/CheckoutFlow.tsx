'use client'

import {
  UFS,
  checkoutAddressSchema,
  checkoutContactSchema,
  type CheckoutAddress,
  type CheckoutContact,
} from '@dona-linna/shared/checkout'
import { formatBRL } from '@dona-linna/shared/format'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useCart } from '@/lib/cart-store'
import { useQuote } from '@/lib/quote'
import {
  getShippingSelection,
  setShippingSelection,
  useShippingSelection,
} from '@/lib/shipping-store'
import { deliveryLabel, maskCep, normalizeCep } from '@dona-linna/shared/shipping-format'
import { Button, ButtonLink } from '../ui/Button'
import { Field, Input, Select } from '../ui/Field'
import { Skeleton } from '../ui/primitives'
import { OrderSummary, useClearInvalidShipping } from './CartView'
import { ShippingEstimator } from './ShippingEstimator'

/**
 * Checkout em 3 etapas. PRIVACIDADE: nome, e-mail, telefone e endereço ficam SOMENTE na
 * memória desta página (estado do React): não vão para localStorage/sessionStorage, URL,
 * logs nem para o servidor, porque nesta fase ainda não há pedido que precise deles.
 * Recarregar ou fechar a página descarta os dados (com aviso antes).
 */

type Step = 1 | 2 | 3
const STEPS: { n: Step; label: string }[] = [
  { n: 1, label: 'Identificação' },
  { n: 2, label: 'Entrega' },
  { n: 3, label: 'Revisão' },
]

const emptyContact = { name: '', email: '', phone: '' }
const emptyAddress = {
  cep: '',
  street: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  uf: '',
}
type ContactForm = typeof emptyContact
type AddressForm = typeof emptyAddress
type Errors = Record<string, string>

/** Qualquer schema com safeParse (os schemas Zod de @dona-linna/shared/checkout). */
type Schema<T> = {
  safeParse(v: unknown):
    | { success: true; data: T }
    | {
        success: false
        error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] }
      }
}

function validate<T>(schema: Schema<T>, values: object): { data: T } | { errors: Errors } {
  const r = schema.safeParse(values)
  if (r.success) return { data: r.data }
  const errors: Errors = {}
  for (const i of r.error.issues) {
    const k = String(i.path[0] ?? 'form')
    errors[k] ??= i.message
  }
  return { errors }
}

export function CheckoutFlow() {
  const cart = useCart()
  const selection = useShippingSelection()
  const { state, retry } = useQuote(cart, 250, selection)
  useClearInvalidShipping(state.status === 'ok' ? state.data : null)
  const [step, setStep] = useState<Step>(1)
  const [contactForm, setContactForm] = useState<ContactForm>(emptyContact)
  // CEP já cotado na sacola (só o CEP fica guardado na aba; o resto do endereço, não).
  const [addressForm, setAddressForm] = useState<AddressForm>(() => ({
    ...emptyAddress,
    cep: typeof window === 'undefined' ? '' : maskCep(getShippingSelection()?.cep ?? ''),
  }))
  const [contact, setContact] = useState<CheckoutContact | null>(null)
  const [address, setAddress] = useState<CheckoutAddress | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const headingRef = useRef<HTMLHeadingElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const firstRender = useRef(true)

  const dirty = Object.values(contactForm).some(Boolean) || Object.values(addressForm).some(Boolean)

  // Proteção contra perda acidental: recarregar/fechar com dados preenchidos pede confirmação.
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  // Etapas no histórico: "voltar" do navegador volta uma etapa (sem dados na URL).
  useEffect(() => {
    window.history.replaceState({ ...window.history.state, checkoutStep: 1 }, '')
    const onPop = (e: PopStateEvent) => {
      const s = (e.state as { checkoutStep?: Step } | null)?.checkoutStep
      if (s) setStep(s)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    headingRef.current?.focus()
  }, [step])

  function go(next: Step) {
    setErrors({})
    setStep(next)
    window.history.pushState({ ...window.history.state, checkoutStep: next }, '')
  }

  function focusFirstError(errs: Errors) {
    const first = Object.keys(errs)[0]
    if (first) formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus()
  }

  function submitContact(e: FormEvent) {
    e.preventDefault()
    const r = validate(checkoutContactSchema, contactForm)
    if ('errors' in r) {
      setErrors(r.errors)
      focusFirstError(r.errors)
      return
    }
    setContact(r.data)
    go(2)
  }

  function submitAddress(e: FormEvent) {
    e.preventDefault()
    const r = validate(checkoutAddressSchema, addressForm)
    if ('errors' in r) {
      setErrors(r.errors)
      focusFirstError(r.errors)
      return
    }
    // Só segue com modalidade escolhida para ESTE CEP (o servidor confere na revisão).
    if (!selection || selection.cep !== r.data.cep) {
      const errs = { shipping: 'Calcule o frete e escolha uma modalidade de entrega.' }
      setErrors(errs)
      return
    }
    setAddress(r.data)
    go(3)
  }

  if (cart === null) return <Skeleton className="h-64 w-full" />
  if (cart.items.length === 0)
    return (
      <Notice title="Sua sacola está vazia">
        <p>Adicione uma bolsa à sacola para iniciar o checkout.</p>
        <ButtonLink href="/bolsas" variant="secondary">
          Ver bolsas
        </ButtonLink>
      </Notice>
    )

  const quote = state.status === 'ok' ? state.data : 'previous' in state ? state.previous : null
  if (state.status === 'error' && !quote)
    return (
      <Notice title="Não foi possível conferir a sacola">
        <p>{state.message}</p>
        <Button variant="secondary" onClick={retry}>
          Tentar de novo
        </Button>
      </Notice>
    )
  if (quote && !quote.readyForCheckout)
    return (
      <Notice title="A sacola precisa de ajustes">
        <p>Algum item mudou de disponibilidade. Confira a sacola antes de continuar.</p>
        <ButtonLink href="/sacola" variant="secondary">
          Voltar à sacola
        </ButtonLink>
      </Notice>
    )

  const e = (k: string) => (errors[k] ? { error: errors[k]! } : {})
  const invalid = (k: string) => ({
    'aria-invalid': errors[k] ? true : undefined,
    'aria-describedby': errors[k] ? `co-${k}-error` : undefined,
  })
  const setC = (k: keyof ContactForm, v: string) => setContactForm((f) => ({ ...f, [k]: v }))
  const setA = (k: keyof AddressForm, v: string) => {
    setAddressForm((f) => ({ ...f, [k]: v }))
    // Trocar o CEP descarta a modalidade escolhida para o CEP anterior.
    if (k === 'cep' && selection && normalizeCep(v) !== selection.cep) setShippingSelection(null)
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-12">
      <div className="flex flex-col gap-6">
        <nav aria-label="Etapas do checkout">
          <ol className="flex flex-wrap items-center gap-2 text-sm">
            {STEPS.map((s, i) => (
              <li key={s.n} className="flex items-center gap-2">
                <span
                  aria-current={s.n === step ? 'step' : undefined}
                  className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 ${
                    s.n === step
                      ? 'bg-cocoa text-white'
                      : s.n < step
                        ? 'bg-rose-mist text-cocoa'
                        : 'border border-line text-muted'
                  }`}
                >
                  <span aria-hidden="true">{s.n}</span>
                  {s.label}
                  {s.n < step && <span className="sr-only"> (concluída)</span>}
                </span>
                {i < STEPS.length - 1 && (
                  <span aria-hidden="true" className="text-line">
                    —
                  </span>
                )}
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[0.8rem] text-muted">
            Etapa {step} de {STEPS.length}
          </p>
        </nav>

        <h2
          ref={headingRef}
          tabIndex={-1}
          className="font-serif text-2xl italic text-ink focus:outline-none"
        >
          {STEPS[step - 1]!.label}
        </h2>

        {step === 1 && (
          <form ref={formRef} noValidate onSubmit={submitContact} className="flex flex-col gap-5">
            <Field id="co-name" label="Nome completo" {...e('name')}>
              <Input
                id="co-name"
                name="name"
                autoComplete="name"
                value={contactForm.name}
                onChange={(ev) => setC('name', ev.target.value)}
                {...invalid('name')}
              />
            </Field>
            <Field
              id="co-email"
              label="E-mail"
              hint="Para o contato sobre a compra."
              {...e('email')}
            >
              <Input
                id="co-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={contactForm.email}
                onChange={(ev) => setC('email', ev.target.value)}
                {...invalid('email')}
              />
            </Field>
            <Field id="co-phone" label="Telefone com DDD (opcional)" {...e('phone')}>
              <Input
                id="co-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                value={contactForm.phone}
                onChange={(ev) => setC('phone', ev.target.value)}
                {...invalid('phone')}
              />
            </Field>
            <PrivacyNote />
            <div className="flex flex-wrap gap-3">
              <Button type="submit">Continuar para entrega</Button>
              <ButtonLink href="/sacola" variant="ghost">
                Voltar à sacola
              </ButtonLink>
            </div>
          </form>
        )}

        {step === 2 && (
          <form ref={formRef} noValidate onSubmit={submitAddress} className="flex flex-col gap-5">
            <div className="grid gap-5 sm:grid-cols-[minmax(0,12rem)_1fr]">
              <Field id="co-cep" label="CEP" {...e('cep')}>
                <Input
                  id="co-cep"
                  name="cep"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  placeholder="00000-000"
                  value={addressForm.cep}
                  onChange={(ev) => setA('cep', maskCep(ev.target.value))}
                  {...invalid('cep')}
                />
              </Field>
              <Field id="co-street" label="Logradouro" {...e('street')}>
                <Input
                  id="co-street"
                  name="street"
                  autoComplete="address-line1"
                  value={addressForm.street}
                  onChange={(ev) => setA('street', ev.target.value)}
                  {...invalid('street')}
                />
              </Field>
            </div>
            <div className="grid gap-5 sm:grid-cols-[minmax(0,10rem)_1fr]">
              <Field id="co-number" label="Número" hint='Ou "S/N".' {...e('number')}>
                <Input
                  id="co-number"
                  name="number"
                  value={addressForm.number}
                  onChange={(ev) => setA('number', ev.target.value)}
                  {...invalid('number')}
                />
              </Field>
              <Field id="co-complement" label="Complemento (opcional)" {...e('complement')}>
                <Input
                  id="co-complement"
                  name="complement"
                  autoComplete="address-line2"
                  value={addressForm.complement}
                  onChange={(ev) => setA('complement', ev.target.value)}
                  {...invalid('complement')}
                />
              </Field>
            </div>
            <Field id="co-district" label="Bairro" {...e('district')}>
              <Input
                id="co-district"
                name="district"
                value={addressForm.district}
                onChange={(ev) => setA('district', ev.target.value)}
                {...invalid('district')}
              />
            </Field>
            <div className="grid gap-5 sm:grid-cols-[1fr_minmax(0,8rem)]">
              <Field id="co-city" label="Cidade" {...e('city')}>
                <Input
                  id="co-city"
                  name="city"
                  autoComplete="address-level2"
                  value={addressForm.city}
                  onChange={(ev) => setA('city', ev.target.value)}
                  {...invalid('city')}
                />
              </Field>
              <Field id="co-uf" label="UF" {...e('uf')}>
                <Select
                  id="co-uf"
                  name="uf"
                  autoComplete="address-level1"
                  value={addressForm.uf}
                  onChange={(ev) => setA('uf', ev.target.value)}
                  {...invalid('uf')}
                >
                  <option value="">Selecione</option>
                  {UFS.map((uf) => (
                    <option key={uf} value={uf}>
                      {uf}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="flex flex-col gap-3 rounded-card border border-line bg-white p-4">
              {quote?.shipping.status === 'selected' &&
                quote.shipping.cep === normalizeCep(addressForm.cep) && (
                  <p className="text-sm text-ink" data-testid="chosen-shipping">
                    Escolhida: {quote.shipping.option.carrier} · {quote.shipping.option.serviceName}{' '}
                    — {formatBRL(quote.shipping.option.priceCents)} (
                    {deliveryLabel(
                      quote.shipping.option.deliveryDaysMin,
                      quote.shipping.option.deliveryDaysMax,
                    )}
                    )
                  </p>
                )}
              <ShippingEstimator
                cart={cart}
                selection={selection}
                cep={addressForm.cep}
                hideCepInput
                heading="Modalidade de entrega"
              />
              {errors.shipping && (
                <p role="alert" className="mt-2 text-[0.82rem] text-danger">
                  {errors.shipping}
                </p>
              )}
            </div>
            <PrivacyNote />
            <div className="flex flex-wrap gap-3">
              <Button type="submit">Continuar para revisão</Button>
              <Button variant="ghost" onClick={() => go(1)}>
                Voltar
              </Button>
            </div>
          </form>
        )}

        {step === 3 && contact && address && (
          <div className="flex flex-col gap-5">
            <ReviewBlock title="Identificação" onEdit={() => go(1)}>
              <p>{contact.name}</p>
              <p>{contact.email}</p>
              {contact.phone && <p>{formatPhone(contact.phone)}</p>}
            </ReviewBlock>
            <ReviewBlock title="Entrega" onEdit={() => go(2)}>
              <p>
                {address.street}, {address.number}
                {address.complement ? ` — ${address.complement}` : ''}
              </p>
              <p>
                {address.district} · {address.city}/{address.uf}
              </p>
              <p>
                CEP {address.cep.slice(0, 5)}-{address.cep.slice(5)}
              </p>
            </ReviewBlock>
            <ReviewBlock title="Itens">
              {quote ? (
                <ul className="flex flex-col gap-1">
                  {quote.lines.map((l) => (
                    <li key={l.sku} className="flex justify-between gap-4">
                      <span>
                        {l.quantity}× {l.name} ({l.color}
                        {l.model ? ` · ${l.model}` : ''})
                      </span>
                      <span className="tabular-nums">{formatBRL(l.lineTotalCents)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Skeleton className="h-10 w-full" />
              )}
            </ReviewBlock>
            <ReviewBlock title="Frete" onEdit={() => go(2)}>
              {quote?.shipping.status === 'selected' ? (
                <div data-testid="review-shipping" className="flex justify-between gap-4">
                  <span>
                    {quote.shipping.option.carrier} · {quote.shipping.option.serviceName}
                    <span className="block text-muted">
                      {deliveryLabel(
                        quote.shipping.option.deliveryDaysMin,
                        quote.shipping.option.deliveryDaysMax,
                      )}
                    </span>
                    {quote.shipping.option.simulated && (
                      <span className="block text-[0.72rem] font-medium uppercase text-warning">
                        Simulação de teste — não é preço real
                      </span>
                    )}
                  </span>
                  <span className="tabular-nums">
                    {formatBRL(quote.shipping.option.priceCents)}
                  </span>
                </div>
              ) : quote?.shipping.status === 'invalid' ? (
                <div className="flex flex-col items-start gap-2" role="alert">
                  <p className="text-warning">{quote.shipping.message}</p>
                  <Button variant="secondary" size="sm" onClick={() => go(2)}>
                    Calcular o frete novamente
                  </Button>
                </div>
              ) : (
                <Skeleton className="h-10 w-full" />
              )}
            </ReviewBlock>
            <ReviewBlock title="Pagamento">
              <p>Os meios de pagamento ainda serão disponibilizados.</p>
            </ReviewBlock>
            <div
              role="status"
              data-testid="no-order-notice"
              className="flex flex-col gap-2 rounded-card border border-warning/30 bg-warning-soft p-5 text-sm text-warning"
            >
              <p className="font-medium">A compra ainda não pode ser finalizada pelo site.</p>
              <p>
                Nenhum pedido foi criado e nenhum valor foi cobrado. O total exibido é uma
                estimativa; a finalização estará disponível quando os pagamentos forem integrados.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" onClick={() => go(2)}>
                Voltar
              </Button>
              <ButtonLink href="/sacola" variant="ghost">
                Voltar à sacola
              </ButtonLink>
            </div>
          </div>
        )}
      </div>

      <aside className="lg:sticky lg:top-28 lg:self-start">
        <OrderSummary quote={quote} loading={state.status === 'loading'} />
      </aside>
    </div>
  )
}

const formatPhone = (p: string) =>
  p.length === 11
    ? `(${p.slice(0, 2)}) ${p.slice(2, 7)}-${p.slice(7)}`
    : `(${p.slice(0, 2)}) ${p.slice(2, 6)}-${p.slice(6)}`

function PrivacyNote() {
  return (
    <p className="text-[0.8rem] leading-relaxed text-muted">
      Nome, contato e endereço ficam apenas nesta página enquanto você preenche: não são salvos no
      navegador nem enviados à loja nesta fase. Só o CEP vai ao servidor, para calcular o frete, e
      fica guardado nesta aba com a modalidade escolhida.
    </p>
  )
}

function ReviewBlock({
  title,
  onEdit,
  children,
}: {
  title: string
  onEdit?: () => void
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2 rounded-card border border-line bg-white p-5 text-sm text-ink">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[0.78rem] font-medium uppercase tracking-[0.14em] text-cocoa">
          {title}
        </h3>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="text-sm text-cocoa underline-offset-4 hover:underline"
            aria-label={`Alterar ${title.toLowerCase()}`}
          >
            Alterar
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-card border border-line bg-white p-6 text-sm text-ink">
      <h2 className="font-serif text-2xl italic">{title}</h2>
      {children}
    </div>
  )
}
