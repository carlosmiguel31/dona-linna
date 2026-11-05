import { z } from 'zod'
import {
  LIMITS,
  compareAtRefinement,
  priceCentsSchema,
  productBaseSchema,
  slugSchema,
  variantInputSchema,
} from './catalog-schemas.js'
import { SLUG_PATTERN } from './catalog.js'

/**
 * Schemas da gestão administrativa (Rodada 01.C). Reaproveitam as regras da
 * Rodada 01.A (catalog-schemas.ts) — preços em centavos, peso em gramas,
 * dimensões da EMBALAGEM em milímetros.
 */

const uuid = z.uuid({ error: 'Identificador inválido' })

/** Estoque inicial ao cadastrar (gera uma movimentação de entrada auditada). */
const initialStockSchema = z
  .number({ error: 'Estoque inicial deve ser um número inteiro' })
  .int('Estoque inicial deve ser inteiro')
  .min(0, 'Estoque inicial não pode ser negativo')
  .max(100_000, 'Estoque inicial fora do limite')
  .default(0)

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined))

/** Nova bolsa: dados do produto + a primeira variação (cor), para já poder publicar. */
export const adminProductCreateSchema = productBaseSchema
  .omit({ status: true })
  .extend({
    shortDescription: optionalText(300),
    collectionIds: z.array(uuid).max(50).default([]),
    firstVariant: variantInputSchema,
    initialStock: initialStockSchema,
  })
  .strict()
  .refine(...compareAtRefinement)

export type AdminProductCreateInput = z.infer<typeof adminProductCreateSchema>

/** Edição: todos os campos opcionais; null limpa campos opcionais. Status muda por ações próprias. */
export const adminProductUpdateSchema = z
  .object({
    name: z.string().trim().min(1, 'Nome obrigatório').max(160).optional(),
    slug: slugSchema.optional(),
    description: z.string().trim().min(1, 'Descrição obrigatória').max(10_000).optional(),
    shortDescription: z.string().trim().max(300).nullable().optional(),
    material: z.string().trim().max(160).nullable().optional(),
    priceCents: priceCentsSchema.optional(),
    compareAtPriceCents: priceCentsSchema.nullable().optional(),
    referenceCode: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,39}$/, 'Código de referência inválido'))
      .nullable()
      .optional(),
    isFeatured: z.boolean().optional(),
    seoTitle: z.string().trim().max(70).nullable().optional(),
    seoDescription: z.string().trim().max(170).nullable().optional(),
    collectionIds: z.array(uuid).max(50).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nada a alterar')

export type AdminProductUpdateInput = z.infer<typeof adminProductUpdateSchema>

export const adminVariantCreateSchema = variantInputSchema
  .extend({ initialStock: initialStockSchema })
  .strict()
export const adminVariantUpdateSchema = z
  .object({
    sku: variantInputSchema.shape.sku.optional(),
    color: z.string().trim().min(1, 'Cor obrigatória').max(60).optional(),
    colorHex: variantInputSchema.shape.colorHex.unwrap().nullable().optional(),
    model: z.string().trim().max(60).nullable().optional(),
    priceCents: priceCentsSchema.nullable().optional(),
    status: z.enum(['active', 'inactive']).optional(),
    weightG: variantInputSchema.shape.weightG.optional(),
    heightMm: variantInputSchema.shape.heightMm.optional(),
    widthMm: variantInputSchema.shape.widthMm.optional(),
    lengthMm: variantInputSchema.shape.lengthMm.optional(),
    position: z.number().int().min(0).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nada a alterar')

export type AdminVariantUpdateInput = z.infer<typeof adminVariantUpdateSchema>

export const adminImageUpdateSchema = z
  .object({
    alt: z.string().trim().min(1, 'Descreva a foto (texto alternativo)').max(250).optional(),
    /** Associa a foto a uma variação (cor) da MESMA bolsa; null = foto geral. */
    variantId: uuid.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nada a alterar')

export const imageOrderSchema = z.object({ imageIds: z.array(uuid).min(1).max(50) }).strict()

export const adminCollectionCreateSchema = z
  .object({
    name: z.string().trim().min(1, 'Nome obrigatório').max(120),
    slug: slugSchema,
    description: optionalText(5_000),
    seoTitle: optionalText(70),
    seoDescription: optionalText(170),
  })
  .strict()

export const adminCollectionUpdateSchema = z
  .object({
    name: z.string().trim().min(1, 'Nome obrigatório').max(120).optional(),
    slug: slugSchema.optional(),
    description: z.string().trim().max(5_000).nullable().optional(),
    seoTitle: z.string().trim().max(70).nullable().optional(),
    seoDescription: z.string().trim().max(170).nullable().optional(),
    coverImageAlt: z.string().trim().min(1).max(250).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nada a alterar')

export const collectionOrderSchema = z
  .object({ collectionIds: z.array(uuid).min(1).max(200) })
  .strict()
export const collectionProductsSchema = z.object({ productIds: z.array(uuid).max(500) }).strict()

/** Movimentações manuais. "sale" fica reservado aos pedidos (rodada de pagamentos). */
export const MANUAL_MOVEMENT_TYPES = ['inbound', 'adjustment', 'return', 'loss'] as const

export const adminMovementSchema = z
  .object({
    variantId: uuid,
    type: z.enum(MANUAL_MOVEMENT_TYPES, { error: 'Tipo de movimentação inválido' }),
    quantityDelta: z
      .number({ error: 'Informe a quantidade' })
      .int('Quantidade deve ser inteira')
      .refine((v) => v !== 0, 'Quantidade não pode ser zero')
      .refine((v) => Math.abs(v) <= 100_000, 'Quantidade fora do limite'),
    reason: z.string().trim().min(3, 'Explique o motivo (mínimo 3 caracteres)').max(500),
  })
  .strict()

export type AdminMovementInput = z.infer<typeof adminMovementSchema>

export const IDEMPOTENCY_HEADER = 'idempotency-key'
export const idempotencyKeySchema = z
  .string({ error: 'Cabeçalho Idempotency-Key obrigatório' })
  .regex(
    /^[A-Za-z0-9_-]{16,80}$/,
    'Idempotency-Key inválida (16 a 80 caracteres: letras, números, - ou _)',
  )

const pageParams = {
  page: z.coerce.number().int().min(1).max(LIMITS.pageMax).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}

export const adminProductListQuerySchema = z
  .object({
    ...pageParams,
    q: optionalText(80),
    status: z.enum(['draft', 'active', 'inactive']).optional(),
    collectionId: uuid.optional(),
  })
  .strict()

export const adminInventoryQuerySchema = z
  .object({
    ...pageParams,
    q: optionalText(80),
    productId: uuid.optional(),
    onlyAvailableBelow: z.coerce.number().int().min(0).max(100_000).optional(),
  })
  .strict()

export const adminMovementListQuerySchema = z
  .object({
    ...pageParams,
    productId: uuid.optional(),
    variantId: uuid.optional(),
    type: z.enum(['inbound', 'adjustment', 'sale', 'return', 'loss']).optional(),
  })
  .strict()

// --- Contratos ---------------------------------------------------------------

export type AdminImage = {
  id: string
  url: string | null
  storageKey: string
  alt: string
  width: number | null
  height: number | null
  position: number
  isPrimary: boolean
  variantId: string | null
}

export type AdminStock = { onHand: number; reserved: number; available: number }

export type AdminVariant = {
  id: string
  sku: string
  color: string
  colorHex: string | null
  model: string | null
  priceCents: number | null
  effectivePriceCents: number
  status: 'active' | 'inactive'
  weightG: number
  heightMm: number
  widthMm: number
  lengthMm: number
  position: number
  stock: AdminStock
}

export type AdminProductStatus = 'draft' | 'active' | 'inactive'

export type AdminProductListItem = {
  id: string
  slug: string
  name: string
  status: AdminProductStatus
  priceCents: number
  compareAtPriceCents: number | null
  isFeatured: boolean
  referenceCode: string | null
  variantCount: number
  activeVariantCount: number
  skus: string[]
  available: number
  primaryImage: { url: string | null; alt: string } | null
  updatedAt: string
}

export type AdminProductDetail = {
  id: string
  slug: string
  name: string
  description: string
  shortDescription: string | null
  material: string | null
  status: AdminProductStatus
  priceCents: number
  compareAtPriceCents: number | null
  referenceCode: string | null
  isFeatured: boolean
  seoTitle: string | null
  seoDescription: string | null
  publishedAt: string | null
  createdAt: string
  updatedAt: string
  variants: AdminVariant[]
  images: AdminImage[]
  collections: {
    id: string
    slug: string
    name: string
    status: 'draft' | 'published' | 'archived'
  }[]
}

export type AdminCollection = {
  id: string
  slug: string
  name: string
  description: string | null
  status: 'draft' | 'published' | 'archived'
  position: number
  seoTitle: string | null
  seoDescription: string | null
  cover: { url: string | null; storageKey: string; alt: string } | null
  productCount: number
  createdAt: string
  updatedAt: string
}

export type AdminCollectionDetail = AdminCollection & {
  products: {
    id: string
    slug: string
    name: string
    status: AdminProductStatus
    position: number
  }[]
}

export type AdminInventoryRow = {
  variantId: string
  sku: string
  color: string
  model: string | null
  variantStatus: 'active' | 'inactive'
  product: { id: string; name: string; slug: string; status: AdminProductStatus }
  stock: AdminStock
}

export type AdminMovement = {
  id: string
  createdAt: string
  type: 'inbound' | 'adjustment' | 'sale' | 'return' | 'loss'
  quantityDelta: number
  onHandAfter: number
  reason: string
  source: 'admin' | 'system'
  actor: { id: string; name: string } | null
  variant: { id: string; sku: string; color: string; model: string | null }
  product: { id: string; name: string }
}

export function isValidSlug(value: string): boolean {
  return SLUG_PATTERN.test(value)
}
