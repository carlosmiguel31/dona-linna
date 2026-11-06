import { z } from 'zod'
import { CART_LIMITS, SKU_PATTERN } from './cart.js'
import { SLUG_PATTERN } from './catalog.js'

/**
 * Sacola e checkout (Rodada 04). A cotação é a ÚNICA fonte de preços, descontos e
 * disponibilidade: o navegador manda identificadores e quantidades, nunca valores.
 */

// ---------------------------------------------------------------------------
// Cotação
// ---------------------------------------------------------------------------

export const quoteItemSchema = z
  .object({
    productSlug: z.string().max(CART_LIMITS.slugMaxLength).regex(SLUG_PATTERN),
    sku: z.string().max(CART_LIMITS.skuMaxLength).regex(SKU_PATTERN),
    quantity: z
      .number({ error: 'Quantidade inválida' })
      .int('Quantidade deve ser um número inteiro')
      .min(1, 'Quantidade mínima: 1')
      .max(CART_LIMITS.maxQuantityPerLine, `Máximo de ${CART_LIMITS.maxQuantityPerLine} por cor`),
    /** Preço que a pessoa viu (só para avisar de mudança; nunca usado no cálculo). */
    seenPriceCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable().optional(),
  })
  .strict()

export const quoteRequestSchema = z
  .object({
    items: z
      .array(quoteItemSchema)
      .max(CART_LIMITS.maxLines, `Máximo de ${CART_LIMITS.maxLines} cores na sacola`),
    couponCode: z
      .string()
      .max(CART_LIMITS.couponCodeMaxLength + 10)
      .transform((v) => v.trim().toUpperCase().replace(/\s+/g, '')) // = normalizeCouponCode
      .pipe(z.string().max(CART_LIMITS.couponCodeMaxLength))
      .nullable()
      .optional(),
    /** Modalidade escolhida: CEP + vale assinado pelo servidor (nunca preço ou prazo). */
    shipping: z
      .object({
        cep: z.string().max(12),
        selectionToken: z.string().min(10).max(2048),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict()

export type QuoteRequest = z.infer<typeof quoteRequestSchema>

export type QuoteLineStatus =
  /** Pode seguir para o checkout. */
  | 'ok'
  /** Quantidade pedida maior que a disponível (ver maxQuantity). */
  | 'insufficient_stock'
  /** Sem unidades disponíveis nesta cor. */
  | 'out_of_stock'
  /** Bolsa retirada, cor desativada, inexistente ou que não pertence à bolsa. */
  | 'unavailable'

export type QuoteLine = {
  productSlug: string
  sku: string
  status: QuoteLineStatus
  /** Dados exibíveis (null quando a bolsa/cor não está disponível na loja). */
  name: string | null
  color: string | null
  model: string | null
  image: { url: string | null; alt: string; width: number | null; height: number | null } | null
  quantity: number
  /** Preço atual do banco. */
  unitPriceCents: number | null
  /** Preço "de" (riscado), só quando maior que o atual. */
  compareAtPriceCents: number | null
  /** unitPrice × quantidade; 0 quando a linha não pode seguir. */
  lineTotalCents: number
  /** Só quando a quantidade pedida passa do disponível: quanto pode ser escolhido. */
  maxQuantity: number | null
  /** Preço visto ao adicionar ≠ preço atual. */
  priceChanged: { previousCents: number; currentCents: number } | null
}

export type QuoteCouponReason =
  | 'invalid' // inexistente, inativo, fora do período (resposta única: não revela se existe)
  | 'min_order'
  | 'not_eligible'
  | 'usage_limit'
  | 'cart_not_ready'

export type QuoteCoupon =
  | {
      code: string
      status: 'applied'
      discountCents: number
      eligibleSubtotalCents: number
      /** Sempre true nesta rodada: o desconto definitivo só existe no pedido. */
      preview: true
      /** Há limite de uso total/por cliente que só o checkout transacional garante. */
      usageLimitsPending: boolean
      message: string
    }
  | { code: string; status: 'rejected'; reason: QuoteCouponReason; message: string }

/** Frete na cotação da sacola: só vale com vale assinado, íntegro, no prazo e coerente. */
export type QuoteShipping =
  | { status: 'not_selected' }
  | {
      status: 'selected'
      cep: string
      option: ShippingOption
      /** Até quando o valor vale para esta sacola (depois disso, cotar de novo). */
      expiresAt: string
    }
  | { status: 'invalid'; reason: ShippingSelectionInvalidReason; message: string }

export type ShippingSelectionInvalidReason =
  'expired' | 'items_changed' | 'cep_changed' | 'origin_changed' | 'tampered' | 'unavailable'

export type QuoteResponse = {
  lines: QuoteLine[]
  /** Unidades nas linhas que podem seguir. */
  itemCount: number
  /** Soma das linhas que podem seguir. */
  subtotalCents: number
  coupon: QuoteCoupon | null
  discountCents: number
  /** Subtotal − desconto (nunca negativo). Ainda SEM frete. */
  totalBeforeShippingCents: number
  /** Todas as linhas ok e sacola não vazia: pode avançar às etapas do checkout. */
  readyForCheckout: boolean
  shipping: QuoteShipping
  /** Subtotal − desconto + frete selecionado e válido; null sem frete válido. */
  totalEstimatedCents: number | null
  payment: { status: 'pending_integration' }
  /** Sempre false nesta rodada: não existe finalização de compra. */
  canPlaceOrder: false
  /** Avisos legíveis para a pessoa (preço, estoque, itens retirados). */
  warnings: string[]
  quotedAt: string
}

// ---------------------------------------------------------------------------
// Etapas do checkout (validadas no navegador nesta rodada; o servidor validará com o
// mesmo schema quando existir pedido real — dados pessoais não são enviados antes disso).
// ---------------------------------------------------------------------------

export const UFS = [
  'AC',
  'AL',
  'AM',
  'AP',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MG',
  'MS',
  'MT',
  'PA',
  'PB',
  'PE',
  'PI',
  'PR',
  'RJ',
  'RN',
  'RO',
  'RR',
  'RS',
  'SC',
  'SE',
  'SP',
  'TO',
] as const
export type Uf = (typeof UFS)[number]

const text = (label: string, min: number, max: number) =>
  z
    .string({ error: `${label} obrigatório` })
    .transform((v) => v.trim().replace(/\s+/g, ' '))
    .pipe(
      z
        .string()
        .min(min, min <= 1 ? `${label} obrigatório` : `${label}: mínimo de ${min} caracteres`)
        .max(max, `${label}: até ${max} caracteres`)
        // Sem caracteres de controle nem marcação.
        .regex(/^[^<>\p{Cc}]*$/u, `${label}: caracteres inválidos`),
    )

export const checkoutContactSchema = z
  .object({
    name: text('Nome', 3, 120).refine((v) => v.includes(' '), 'Informe nome e sobrenome'),
    email: z
      .string({ error: 'E-mail obrigatório' })
      .trim()
      .toLowerCase()
      .max(254, 'E-mail muito longo')
      .pipe(z.email('E-mail inválido')),
    /** Celular ou fixo com DDD (10 ou 11 dígitos). Opcional nesta fase. */
    phone: z
      .string()
      .transform((v) => v.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''))
      .pipe(
        z
          .string()
          .refine((v) => v === '' || /^[1-9]{2}9?\d{8}$/.test(v), 'Telefone com DDD inválido'),
      )
      .transform((v) => (v === '' ? null : v))
      .optional(),
  })
  .strict()

export const checkoutAddressSchema = z
  .object({
    cep: z
      .string({ error: 'CEP obrigatório' })
      .transform((v) => v.replace(/\D/g, ''))
      .pipe(
        z
          .string()
          .regex(/^\d{8}$/, 'CEP deve ter 8 dígitos')
          .refine((v) => !/^(\d)\1{7}$/.test(v), 'CEP inválido'),
      ),
    street: text('Logradouro', 2, 150),
    number: text('Número', 1, 10).refine(
      (v) => /^(\d+[A-Za-z]?|S\/?N)$/i.test(v),
      'Número: use apenas números ou "S/N"',
    ),
    complement: text('Complemento', 0, 80)
      .transform((v) => (v === '' ? null : v))
      .optional(),
    district: text('Bairro', 2, 80),
    city: text('Cidade', 2, 80),
    uf: z
      .string({ error: 'UF obrigatória' })
      .trim()
      .toUpperCase()
      .pipe(z.enum(UFS, { error: 'UF inválida' })),
  })
  .strict()

export type CheckoutContact = z.infer<typeof checkoutContactSchema>
export type CheckoutAddress = z.infer<typeof checkoutAddressSchema>

// ---------------------------------------------------------------------------
// Contratos para as próximas rodadas (SEM implementação nesta rodada).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Frete (Rodada 05)
// ---------------------------------------------------------------------------

export const shippingQuoteRequestSchema = z
  .object({
    /** Só o CEP de destino: a origem é configuração do servidor. */
    cep: z
      .string({ error: 'Informe o CEP' })
      .max(12)
      .transform((v) => v.replace(/\D/g, ''))
      .pipe(
        z
          .string()
          .regex(/^\d{8}$/, 'CEP deve ter 8 dígitos')
          .refine((v) => !/^(\d)\1{7}$/.test(v), 'CEP inválido'),
      ),
    items: z
      .array(quoteItemSchema.omit({ seenPriceCents: true }).strict())
      .min(1, 'A sacola está vazia')
      .max(CART_LIMITS.maxLines),
  })
  .strict()

export type ShippingQuoteRequest = z.infer<typeof shippingQuoteRequestSchema>

/** Modalidade realmente devolvida pelo provedor (valores normalizados no servidor). */
export type ShippingOption = {
  /** Id do serviço no provedor (Melhor Envio), como texto. */
  serviceId: string
  carrier: string
  serviceName: string
  priceCents: number
  /** Dias contados a partir da postagem, como informados pelo provedor. */
  deliveryDaysMin: number
  deliveryDaysMax: number
  /** true só no provedor simulado de testes (nunca em sandbox/produção). */
  simulated: boolean
}

export type ShippingQuoteStatus =
  /** Há modalidades para escolher. */
  | 'ok'
  /** O provedor respondeu, mas nenhuma modalidade atende o trecho/volumes. */
  | 'no_options'
  /** Algum item com problema (indisponível, sem estoque): ajuste a sacola antes. */
  | 'cart_not_ready'
  /** Sem embalagem validada para esta combinação (ex.: mais de uma bolsa). */
  | 'packaging_unavailable'

export type ShippingQuoteOption = ShippingOption & {
  /** Vale assinado: escolhe esta modalidade na cotação da sacola. Não contém dados pessoais. */
  selectionToken: string
}

export type ShippingQuoteResponse = {
  status: ShippingQuoteStatus
  cep: string
  options: ShippingQuoteOption[]
  /** Quando as opções deixam de valer. */
  expiresAt: string | null
  message: string | null
}

/** Estados de pagamento previstos (Mercado Pago, Rodada 06). */
export const PAYMENT_STATUSES = [
  'pending',
  'in_process',
  'approved',
  'rejected',
  'cancelled',
  'refunded',
  'charged_back',
] as const
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]

export type PaymentAttemptRequest = {
  /** Referência do pedido (gerada pelo servidor). */
  orderReference: string
  /** Identificador único da tentativa — chave de idempotência junto ao provedor. */
  attemptId: string
  /** Total calculado no servidor: itens − desconto definitivo + frete validado. */
  amountCents: number
  items: { sku: string; title: string; quantity: number; unitPriceCents: number }[]
  shippingCents: number
  discountCents: number
}

export interface PaymentProvider {
  createAttempt(
    request: PaymentAttemptRequest,
  ): Promise<{ redirectUrl: string; providerRef: string }>
  /** Webhook: assinatura verificada antes de qualquer efeito; repetição não duplica efeito. */
  verifyNotification(
    headers: Record<string, string>,
    rawBody: string,
  ): Promise<{
    providerRef: string
    status: PaymentStatus
  } | null>
}
