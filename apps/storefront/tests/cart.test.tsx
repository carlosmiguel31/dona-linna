import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CART_STORAGE_KEY, type CartState } from '@dona-linna/shared/cart'
import type { PublicVariant, QuoteLine, QuoteResponse } from '@dona-linna/shared'
import { AddToBag } from '../src/components/cart/AddToBag'
import { CartLink } from '../src/components/cart/CartLink'
import { CartView } from '../src/components/cart/CartView'
import { CheckoutFlow } from '../src/components/cart/CheckoutFlow'
import { __resetCartStoreForTests, getCartSnapshot } from '../src/lib/cart-store'

/**
 * Sacola e checkout no navegador (dados de TESTE). A API de cotação é simulada aqui; o
 * comportamento real (preços, estoque, cupom) tem testes de integração no PostgreSQL.
 */

const variant = (over: Partial<PublicVariant> = {}): PublicVariant => ({
  sku: 'AT-PRETO',
  color: 'Preto',
  colorHex: '#111111',
  model: null,
  priceCents: 28990,
  available: true,
  ...over,
})

const line = (over: Partial<QuoteLine> = {}): QuoteLine => ({
  productSlug: 'agata-teste',
  sku: 'AT-PRETO',
  status: 'ok',
  name: 'Ágata Teste',
  color: 'Preto',
  model: null,
  image: null,
  quantity: 1,
  unitPriceCents: 28990,
  compareAtPriceCents: null,
  lineTotalCents: 28990,
  maxQuantity: null,
  priceChanged: null,
  ...over,
})

/** Cotação simulada a partir do pedido: preço SEMPRE da "API", nunca do pedido. */
type Body = {
  items: { sku: string; quantity: number; seenPriceCents?: number | null }[]
  couponCode?: string | null
}
let serverLines: Record<string, Partial<QuoteLine>> = {}
let couponReply: QuoteResponse['coupon'] = null
let requests: Body[] = []
let fail: number | null = null

function fakeQuote(body: Body): QuoteResponse {
  const lines = body.items.map((i) => {
    const base = line({ sku: i.sku, quantity: i.quantity, ...serverLines[i.sku] })
    const ok = base.status === 'ok'
    return {
      ...base,
      lineTotalCents: ok ? base.unitPriceCents! * i.quantity : 0,
      priceChanged:
        base.unitPriceCents !== null &&
        i.seenPriceCents != null &&
        i.seenPriceCents !== base.unitPriceCents
          ? { previousCents: i.seenPriceCents, currentCents: base.unitPriceCents! }
          : null,
    }
  })
  const okLines = lines.filter((l) => l.status === 'ok')
  const subtotal = okLines.reduce((s, l) => s + l.lineTotalCents, 0)
  const discount = couponReply?.status === 'applied' ? couponReply.discountCents : 0
  return {
    lines,
    itemCount: okLines.reduce((s, l) => s + l.quantity, 0),
    subtotalCents: subtotal,
    coupon: body.couponCode ? couponReply : null,
    discountCents: body.couponCode ? discount : 0,
    totalBeforeShippingCents: subtotal - (body.couponCode ? discount : 0),
    readyForCheckout: lines.length > 0 && okLines.length === lines.length,
    shipping: { status: 'pending_integration' },
    payment: { status: 'pending_integration' },
    canPlaceOrder: false,
    warnings: [],
    quotedAt: '2026-11-06T12:00:00.000Z',
  }
}

const saveCart = (state: Partial<CartState>) =>
  localStorage.setItem(
    CART_STORAGE_KEY,
    JSON.stringify({ version: 1, items: [], couponCode: null, ...state }),
  )

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  __resetCartStoreForTests()
  serverLines = {}
  couponReply = null
  requests = []
  fail = null
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as Body
      requests.push(body)
      if (fail) return new Response('{}', { status: fail })
      return new Response(JSON.stringify({ data: fakeQuote(body) }), { status: 200 })
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('adicionar à sacola', () => {
  const renderAdd = (v: PublicVariant | undefined = variant()) =>
    render(
      <>
        <CartLink />
        <AddToBag
          productSlug="agata-teste"
          productName="Ágata Teste"
          variant={v}
          variantLabel={v?.color ?? null}
        />
      </>,
    )

  it('adiciona uma bolsa, mostra confirmação e atualiza o contador do cabeçalho', () => {
    renderAdd()
    expect(screen.getByTestId('cart-link')).toHaveAccessibleName('Sacola vazia')
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar à sacola' }))
    expect(
      screen.getByText(/Ágata Teste \(Preto\) adicionada à sacola\. 1 item na sacola\./),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver sacola' })).toHaveAttribute('href', '/sacola')
    expect(screen.getByTestId('cart-link')).toHaveAccessibleName('Sacola: 1 item')
    // Guardado no navegador: só identificadores, quantidade e preço visto.
    expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!)).toEqual({
      version: 1,
      items: [{ productSlug: 'agata-teste', sku: 'AT-PRETO', quantity: 1, seenPriceCents: 28990 }],
      couponCode: null,
    })
  })

  it('a mesma cor duas vezes soma; cores diferentes viram itens separados', () => {
    const { rerender } = renderAdd()
    const add = () => fireEvent.click(screen.getByRole('button', { name: 'Adicionar à sacola' }))
    add()
    add()
    expect(getCartSnapshot().items).toEqual([
      expect.objectContaining({ sku: 'AT-PRETO', quantity: 2 }),
    ])
    rerender(
      <>
        <CartLink />
        <AddToBag
          productSlug="agata-teste"
          productName="Ágata Teste"
          variant={variant({ sku: 'AT-NUDE', color: 'Nude' })}
          variantLabel="Nude"
        />
      </>,
    )
    add()
    expect(getCartSnapshot().items.map((i) => [i.sku, i.quantity])).toEqual([
      ['AT-PRETO', 2],
      ['AT-NUDE', 1],
    ])
    expect(screen.getByTestId('cart-link')).toHaveAccessibleName('Sacola: 3 itens')
  })

  it('cor esgotada não pode ser adicionada; sem cor escolhida pede a escolha', () => {
    const { unmount } = renderAdd(variant({ available: false }))
    expect(screen.getByRole('button', { name: 'Indisponível nesta cor' })).toBeDisabled()
    unmount()
    render(
      <AddToBag
        productSlug="agata-teste"
        productName="Ágata Teste"
        variant={undefined}
        variantLabel={null}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar à sacola' }))
    expect(screen.getByText('Escolha uma cor antes de adicionar.')).toBeInTheDocument()
    expect(getCartSnapshot().items).toEqual([])
  })

  it('limite por cor informado com clareza', () => {
    saveCart({
      items: [{ productSlug: 'agata-teste', sku: 'AT-PRETO', quantity: 10, seenPriceCents: 28990 }],
    })
    renderAdd()
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar à sacola' }))
    expect(screen.getByText(/já tem o máximo de 10 unidades desta cor/)).toBeInTheDocument()
  })

  it('sincroniza entre abas (evento storage)', () => {
    renderAdd()
    act(() => {
      saveCart({
        items: [{ productSlug: 'agata-teste', sku: 'AT-PRETO', quantity: 4, seenPriceCents: null }],
      })
      window.dispatchEvent(new StorageEvent('storage', { key: CART_STORAGE_KEY }))
    })
    expect(screen.getByTestId('cart-link')).toHaveAccessibleName('Sacola: 4 itens')
  })
})

describe('página da sacola', () => {
  const two = () =>
    saveCart({
      items: [
        { productSlug: 'agata-teste', sku: 'AT-PRETO', quantity: 2, seenPriceCents: 28990 },
        { productSlug: 'gisa-teste', sku: 'GT-NUDE', quantity: 1, seenPriceCents: 19990 },
      ],
    })

  it('sacola vazia', async () => {
    render(<CartView />)
    expect(
      await screen.findByRole('heading', { name: 'Sua sacola está vazia' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver bolsas' })).toBeInTheDocument()
    expect(requests).toHaveLength(0)
  })

  it('mostra itens, subtotais e total com os valores da API (persistência após recarregar)', async () => {
    two()
    serverLines = {
      'GT-NUDE': {
        name: 'Gisa Teste',
        color: 'Nude',
        unitPriceCents: 19990,
        productSlug: 'gisa-teste',
      },
    }
    render(<CartView />)
    expect(await screen.findByText('Gisa Teste')).toBeInTheDocument()
    const summary = screen.getByTestId('summary')
    expect(summary).toHaveTextContent(/Itens \(3 unidades\)\s*R\$\s?779,70/)
    expect(summary).toHaveTextContent(/Frete\s*Ainda não calculado/)
    expect(screen.getByTestId('total-before-shipping')).toHaveTextContent(/R\$\s?779,70/)
    expect(screen.getByText(/R\$\s?579,80/)).toBeInTheDocument() // subtotal do item
    expect(screen.getByRole('link', { name: 'Continuar para identificação' })).toHaveAttribute(
      'href',
      '/checkout',
    )
    // O navegador envia só identificadores e quantidades.
    expect(requests[0]).toEqual({
      items: [
        { productSlug: 'agata-teste', sku: 'AT-PRETO', quantity: 2, seenPriceCents: 28990 },
        { productSlug: 'gisa-teste', sku: 'GT-NUDE', quantity: 1, seenPriceCents: 19990 },
      ],
      couponCode: null,
    })
  })

  it('preço manipulado no navegador não altera valores; vira apenas aviso de mudança', async () => {
    saveCart({
      items: [{ productSlug: 'agata-teste', sku: 'AT-PRETO', quantity: 1, seenPriceCents: 1 }],
    })
    render(<CartView />)
    expect(await screen.findByText(/O preço de um item mudou/)).toBeInTheDocument()
    expect(screen.getByTestId('total-before-shipping')).toHaveTextContent(/R\$\s?289,90/)
    fireEvent.click(screen.getByRole('button', { name: 'Entendi' }))
    await waitFor(() =>
      expect(screen.queryByText(/O preço de um item mudou/)).not.toBeInTheDocument(),
    )
    expect(getCartSnapshot().items[0]!.seenPriceCents).toBe(28990)
  })

  it('altera quantidade e remove item (cotação refeita)', async () => {
    two()
    serverLines = { 'GT-NUDE': { name: 'Gisa Teste', color: 'Nude', productSlug: 'gisa-teste' } }
    render(<CartView />)
    const plus = await screen.findByRole('button', {
      name: 'Aumentar quantidade de Ágata Teste (Preto)',
    })
    fireEvent.click(plus)
    await waitFor(() => expect(requests.at(-1)!.items[0]!.quantity).toBe(3))
    expect(await screen.findByText(/Itens \(4 unidades\)/)).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole('button', { name: 'Diminuir quantidade de Ágata Teste (Preto)' }),
    )
    await waitFor(() => expect(getCartSnapshot().items[0]!.quantity).toBe(2))
    fireEvent.click(screen.getAllByRole('button', { name: /^Remover / })[1]!)
    await waitFor(() => expect(requests.at(-1)!.items).toHaveLength(1))
    expect(getCartSnapshot().items.map((i) => i.sku)).toEqual(['AT-PRETO'])
  })

  it('esvaziar pede confirmação', async () => {
    two()
    render(<CartView />)
    fireEvent.click(await screen.findByRole('button', { name: 'Esvaziar sacola' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sim, esvaziar' }))
    expect(
      await screen.findByRole('heading', { name: 'Sua sacola está vazia' }),
    ).toBeInTheDocument()
    expect(getCartSnapshot()).toEqual({ version: 1, items: [], couponCode: null })
  })

  it('estoque insuficiente: aviso e ajuste; esgotado e indisponível bloqueiam o checkout', async () => {
    two()
    serverLines = {
      'AT-PRETO': { status: 'insufficient_stock', maxQuantity: 1 },
      'GT-NUDE': { status: 'unavailable', name: null, color: null, unitPriceCents: null },
    }
    render(<CartView />)
    expect(await screen.findByText(/Há 1 unidade disponível nesta cor/)).toBeInTheDocument()
    expect(screen.getByText(/não está mais disponível na loja/)).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'Continuar para identificação' }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Ajuste os itens com aviso para continuar.')).toBeInTheDocument()
    serverLines['AT-PRETO'] = {}
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar para 1' }))
    await waitFor(() => expect(getCartSnapshot().items[0]!.quantity).toBe(1))
  })

  it('cupom: prévia do desconto vinda do servidor; recusa com mensagem', async () => {
    two()
    couponReply = {
      code: 'TESTE10',
      status: 'applied',
      discountCents: 5798,
      eligibleSubtotalCents: 57980,
      preview: true,
      usageLimitsPending: true,
      message:
        'Prévia do desconto. O valor definitivo e os limites de uso do cupom serão confirmados ao finalizar a compra.',
    }
    render(<CartView />)
    fireEvent.change(await screen.findByLabelText('Cupom promocional'), {
      target: { value: ' teste 10 ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    await waitFor(() => expect(requests.at(-1)!.couponCode).toBe('TESTE10'))
    expect(await screen.findByText(/Desconto do cupom \(prévia\)/)).toBeInTheDocument()
    expect(screen.getByTestId('summary')).toHaveTextContent(/− R\$\s?57,98/)
    expect(screen.getAllByText(/limites de uso do cupom serão confirmados/).length).toBeGreaterThan(
      0,
    )

    couponReply = {
      code: 'TESTE10',
      status: 'rejected',
      reason: 'invalid',
      message: 'Cupom inválido ou indisponível.',
    }
    fireEvent.click(screen.getByRole('button', { name: 'Remover cupom' }))
    fireEvent.change(screen.getByLabelText('Cupom promocional'), { target: { value: 'TESTE10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(await screen.findByText('Cupom inválido ou indisponível.')).toBeInTheDocument()
    expect(screen.queryByText(/Desconto do cupom/)).not.toBeInTheDocument()
  })

  it('falha da API: mensagem clara e nova tentativa', async () => {
    two()
    fail = 503
    render(<CartView />)
    expect(await screen.findByText(/Não foi possível conferir os preços agora/)).toBeInTheDocument()
    fail = null
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(
      await screen.findByRole('link', { name: 'Continuar para identificação' }),
    ).toBeInTheDocument()
  })

  it('limite de requisições da API vira mensagem amigável', async () => {
    two()
    fail = 429
    render(<CartView />)
    expect(await screen.findByText(/Muitas atualizações seguidas/)).toBeInTheDocument()
  })
})

describe('checkout', () => {
  const one = () =>
    saveCart({
      items: [{ productSlug: 'agata-teste', sku: 'AT-PRETO', quantity: 1, seenPriceCents: 28990 }],
    })

  it('sacola vazia não inicia o checkout', async () => {
    render(<CheckoutFlow />)
    expect(
      await screen.findByRole('heading', { name: 'Sua sacola está vazia' }),
    ).toBeInTheDocument()
  })

  it('sacola com problema manda de volta para a sacola', async () => {
    one()
    serverLines = { 'AT-PRETO': { status: 'out_of_stock' } }
    render(<CheckoutFlow />)
    expect(
      await screen.findByRole('heading', { name: 'A sacola precisa de ajustes' }),
    ).toBeInTheDocument()
  })

  it('identificação e entrega inválidas: mensagens acessíveis e foco no primeiro erro', async () => {
    one()
    render(<CheckoutFlow />)
    await screen.findByRole('heading', { name: 'Identificação' })
    fireEvent.change(screen.getByLabelText('Nome completo'), { target: { value: 'Maria' } })
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'maria@' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continuar para entrega' }))
    expect(await screen.findByText('Informe nome e sobrenome')).toBeInTheDocument()
    expect(screen.getByText('E-mail inválido')).toBeInTheDocument()
    expect(screen.getByLabelText('Nome completo')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Nome completo')).toHaveFocus()

    fireEvent.change(screen.getByLabelText('Nome completo'), { target: { value: 'Maria Teste' } })
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'maria@teste.local' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continuar para entrega' }))
    await screen.findByRole('heading', { name: 'Entrega' })
    fireEvent.change(screen.getByLabelText('CEP'), { target: { value: '3013' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continuar para revisão' }))
    expect(await screen.findByText('CEP deve ter 8 dígitos')).toBeInTheDocument()
    expect(screen.getByText('UF inválida')).toBeInTheDocument()
    expect(screen.getByLabelText('CEP')).toHaveFocus()
  })

  it('fluxo completo até a revisão: valores, avisos e nenhuma finalização possível', async () => {
    one()
    render(<CheckoutFlow />)
    await screen.findByRole('heading', { name: 'Identificação' })
    expect(screen.getByRole('navigation', { name: 'Etapas do checkout' })).toHaveTextContent(
      'Etapa 1 de 3',
    )
    fireEvent.change(screen.getByLabelText('Nome completo'), { target: { value: 'Maria Teste' } })
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'maria@teste.local' } })
    fireEvent.change(screen.getByLabelText('Telefone com DDD (opcional)'), {
      target: { value: '31999990000' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Continuar para entrega' }))
    await screen.findByRole('heading', { name: 'Entrega' })
    fireEvent.change(screen.getByLabelText('CEP'), { target: { value: '30130010' } })
    expect(screen.getByLabelText('CEP')).toHaveValue('30130-010')
    fireEvent.change(screen.getByLabelText('Logradouro'), { target: { value: 'Rua de Teste' } })
    fireEvent.change(screen.getByLabelText('Número'), { target: { value: '100' } })
    fireEvent.change(screen.getByLabelText('Bairro'), { target: { value: 'Centro' } })
    fireEvent.change(screen.getByLabelText('Cidade'), { target: { value: 'Cidade Teste' } })
    fireEvent.change(screen.getByLabelText('UF'), { target: { value: 'MG' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continuar para revisão' }))

    const review = await screen.findByRole('heading', { name: 'Revisão' })
    expect(review).toHaveFocus()
    expect(screen.getByText('Rua de Teste, 100')).toBeInTheDocument()
    expect(screen.getByText('Centro · Cidade Teste/MG')).toBeInTheDocument()
    expect(screen.getByText('(31) 99999-0000')).toBeInTheDocument()
    expect(screen.getByText(/frete ainda não foram calculados/)).toBeInTheDocument()
    expect(screen.getByText(/meios de pagamento ainda serão disponibilizados/)).toBeInTheDocument()
    expect(screen.getByTestId('no-order-notice')).toHaveTextContent('Nenhum pedido foi criado')
    expect(
      screen.queryByRole('button', { name: /finalizar|pagar|confirmar compra/i }),
    ).not.toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(
      /frete grátis|pagamento confirmado|pedido confirmado/i,
    )

    // Voltar e corrigir preserva o que foi preenchido.
    fireEvent.click(screen.getByRole('button', { name: 'Alterar entrega' }))
    expect(await screen.findByLabelText('Logradouro')).toHaveValue('Rua de Teste')

    // Privacidade: nada pessoal no armazenamento do navegador, na URL ou nas chamadas à API.
    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
    for (const pii of ['Maria', 'maria@teste.local', '31999990000', 'Rua de Teste', '30130'])
      expect(stored + window.location.href + JSON.stringify(requests)).not.toContain(pii)
  })

  it('pede confirmação antes de sair com dados preenchidos', async () => {
    one()
    render(<CheckoutFlow />)
    await screen.findByRole('heading', { name: 'Identificação' })
    const clean = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(clean)
    expect(clean.defaultPrevented).toBe(false)
    fireEvent.change(screen.getByLabelText('Nome completo'), { target: { value: 'M' } })
    const dirty = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirty)
    expect(dirty.defaultPrevented).toBe(true)
  })
})

describe('cabeçalho', () => {
  it('acesso à sacola com quantidade', () => {
    saveCart({
      items: [{ productSlug: 'agata-teste', sku: 'AT-PRETO', quantity: 2, seenPriceCents: null }],
    })
    render(<CartLink />)
    const link = screen.getByTestId('cart-link')
    expect(link).toHaveAttribute('href', '/sacola')
    expect(link).toHaveAccessibleName('Sacola: 2 itens')
    expect(within(link).getByText('2')).toBeInTheDocument()
  })
})
