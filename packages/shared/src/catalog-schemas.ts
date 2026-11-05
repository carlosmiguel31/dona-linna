import { z } from 'zod'
import { PRODUCT_STATUSES, SLUG_PATTERN } from './catalog.js'
import { LIMITS } from './limits.js'

/**
 * Schemas de validação do catálogo. Espelham as restrições do banco
 * (apps/api/prisma/migrations/*): o Zod dá mensagens claras na borda e o banco
 * é a última linha de defesa.
 */

export { LIMITS } from './limits.js'

export const slugSchema = z
  .string()
  .trim()
  .min(1, 'Slug obrigatório')
  .max(120, 'Slug muito longo')
  .regex(SLUG_PATTERN, 'Use letras minúsculas, números e hífens (ex.: bolsa-gisa)')

export const skuSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .pipe(
    z
      .string()
      .regex(/^[A-Z0-9][A-Z0-9-]{1,63}$/, 'SKU: 2 a 64 caracteres, letras, números e hífens'),
  )

/** Preço em centavos: inteiro, positivo e dentro do teto. */
export const priceCentsSchema = z
  .number({ error: 'Preço deve ser um número inteiro de centavos' })
  .int('Preço deve estar em centavos inteiros')
  .positive('Preço deve ser maior que zero')
  .max(LIMITS.priceCentsMax, 'Preço acima do limite permitido')

const nonBlank = (max: number, label: string) =>
  z.string().trim().min(1, `${label} obrigatório`).max(max, `${label} muito longo`)

const dimensionMm = (label: string) =>
  z
    .number({ error: `${label} deve ser um número inteiro de milímetros` })
    .int(`${label} deve estar em milímetros inteiros`)
    .min(LIMITS.dimensionMm.min, `${label} deve ser maior que zero`)
    .max(LIMITS.dimensionMm.max, `${label} acima de ${LIMITS.dimensionMm.max} mm`)

/** Campos da bolsa sem a regra cruzada de preço (para compor outros schemas). */
export const productBaseSchema = z.object({
  name: nonBlank(160, 'Nome'),
  slug: slugSchema,
  description: nonBlank(10_000, 'Descrição'),
  material: z.string().trim().max(160).optional(),
  status: z.enum(PRODUCT_STATUSES).default('draft'),
  priceCents: priceCentsSchema,
  compareAtPriceCents: priceCentsSchema.optional(),
  referenceCode: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,39}$/, 'Código de referência inválido'))
    .optional(),
  isFeatured: z.boolean().default(false),
  seoTitle: z.string().trim().max(70).optional(),
  seoDescription: z.string().trim().max(170).optional(),
})

/** Regra: preço "de" (riscado), quando houver, maior que o preço de venda. */
export const compareAtRefinement: [
  (p: { priceCents: number; compareAtPriceCents?: number | undefined }) => boolean,
  { path: PropertyKey[]; message: string },
] = [
  (p) => p.compareAtPriceCents === undefined || p.compareAtPriceCents > p.priceCents,
  { path: ['compareAtPriceCents'], message: 'O preço "de" precisa ser maior que o preço de venda' },
]

export const productInputSchema = productBaseSchema.refine(...compareAtRefinement)

export type ProductInput = z.infer<typeof productInputSchema>

/** Peso e dimensões da bolsa EMBALADA, usados na cotação de frete. */
export const variantInputSchema = z.object({
  sku: skuSchema,
  color: nonBlank(60, 'Cor'),
  colorHex: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().regex(/^#[0-9A-F]{6}$/, 'Cor hexadecimal no formato #RRGGBB'))
    .optional(),
  model: z.string().trim().max(60).optional(),
  priceCents: priceCentsSchema.optional(),
  status: z.enum(['active', 'inactive']).default('active'),
  weightG: z
    .number({ error: 'Peso deve ser um número inteiro de gramas' })
    .int('Peso deve estar em gramas inteiros')
    .min(LIMITS.weightG.min, 'Peso deve ser maior que zero')
    .max(LIMITS.weightG.max, `Peso acima de ${LIMITS.weightG.max} g`),
  heightMm: dimensionMm('Altura'),
  widthMm: dimensionMm('Largura'),
  lengthMm: dimensionMm('Comprimento'),
  position: z.number().int().min(0).default(0),
})

export type VariantInput = z.infer<typeof variantInputSchema>

export const INVENTORY_MOVEMENT_TYPES = ['inbound', 'adjustment', 'sale', 'return', 'loss'] as const
export type InventoryMovementType = (typeof INVENTORY_MOVEMENT_TYPES)[number]

/** Sinal esperado de cada tipo de movimentação de estoque. */
const MOVEMENT_SIGN: Record<InventoryMovementType, 'positive' | 'negative' | 'any'> = {
  inbound: 'positive',
  return: 'positive',
  sale: 'negative',
  loss: 'negative',
  adjustment: 'any',
}

export const inventoryMovementInputSchema = z
  .object({
    type: z.enum(INVENTORY_MOVEMENT_TYPES),
    quantityDelta: z
      .number()
      .int('Quantidade deve ser inteira')
      .refine((v) => v !== 0, 'Quantidade não pode ser zero')
      .refine((v) => Math.abs(v) <= 100_000, 'Quantidade fora do limite'),
    reason: nonBlank(500, 'Motivo'),
    source: z.enum(['admin', 'system']),
    actorId: z.uuid().optional(),
    referenceType: z.string().trim().max(40).optional(),
    referenceId: z.string().trim().max(80).optional(),
  })
  .refine(
    (m) => {
      const sign = MOVEMENT_SIGN[m.type]
      return sign === 'any' || (sign === 'positive' ? m.quantityDelta > 0 : m.quantityDelta < 0)
    },
    { path: ['quantityDelta'], message: 'Sinal da quantidade incompatível com o tipo' },
  )

export type InventoryMovementInput = z.infer<typeof inventoryMovementInputSchema>

export const reservationInputSchema = z.object({
  quantity: z.number().int().min(1, 'Reserva mínima de 1 unidade').max(100),
  ttlMinutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60),
  referenceType: nonBlank(40, 'Tipo de referência'),
  referenceId: nonBlank(80, 'Referência'),
})

export type ReservationInput = z.infer<typeof reservationInputSchema>

// --- Consulta pública do catálogo -------------------------------------------

/** "collection" = ordem definida no painel para a coleção (só faz sentido com uma coleção). */
export const CATALOG_SORTS = [
  'featured',
  'newest',
  'price_asc',
  'price_desc',
  'name_asc',
  'collection',
] as const
export type CatalogSort = (typeof CATALOG_SORTS)[number]

const optionalInt = (schema: z.ZodNumber) =>
  z.preprocess(
    (v) => (v === '' || v === undefined ? undefined : v),
    z.coerce.number().pipe(schema).optional(),
  )

/** Query string de listagem (valores chegam como texto). */
export const catalogQuerySchema = z
  .object({
    page: optionalInt(
      z.number().int('Página inválida').min(1, 'Página inválida').max(LIMITS.pageMax),
    ).default(1),
    pageSize: optionalInt(
      z.number().int('Tamanho de página inválido').min(1).max(LIMITS.pageSize.max),
    ).default(LIMITS.pageSize.default),
    q: z
      .string()
      .trim()
      .max(LIMITS.searchMaxLength, 'Busca muito longa')
      .optional()
      .transform((v) => (v ? v : undefined)),
    collection: slugSchema.optional(),
    /** Nome da cor (sem diferenciar maiúsculas e acentos). */
    color: z
      .string()
      .trim()
      .max(LIMITS.colorMaxLength, 'Cor inválida')
      .optional()
      .transform((v) => (v ? v : undefined)),
    minPriceCents: optionalInt(z.number().int().min(0).max(LIMITS.priceCentsMax)),
    maxPriceCents: optionalInt(z.number().int().min(0).max(LIMITS.priceCentsMax)),
    sort: z.enum(CATALOG_SORTS).default('featured'),
    availability: z.enum(['all', 'in_stock']).default('all'),
    featured: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => v === 'true'),
  })
  .strict()
  .refine(
    (q) =>
      q.minPriceCents === undefined ||
      q.maxPriceCents === undefined ||
      q.minPriceCents <= q.maxPriceCents,
    { path: ['minPriceCents'], message: 'Preço mínimo maior que o máximo' },
  )

export type CatalogQuery = z.infer<typeof catalogQuerySchema>

/** Facetas do catálogo (cores e faixa de preço das bolsas visíveis). */
export const catalogFacetsQuerySchema = z.object({ collection: slugSchema.optional() }).strict()

/**
 * Normalização para busca: minúsculas e sem acentos ("Média" → "media").
 * A mesma regra é aplicada no SQL (ver apps/api/src/modules/catalog/queries.ts).
 */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}
