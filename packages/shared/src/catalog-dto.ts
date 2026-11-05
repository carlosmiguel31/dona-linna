/**
 * Contratos públicos da API do catálogo (o que o storefront recebe).
 * Não expõem quantidades de estoque: apenas se há disponibilidade.
 */

export type Pagination = {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export type Paginated<T> = { data: T[]; pagination: Pagination }
export type Single<T> = { data: T }

export type PublicImage = {
  url: string | null
  storageKey: string
  alt: string
  width: number | null
  height: number | null
  /** SKU da cor a que a foto pertence (null = foto geral da bolsa). */
  variantSku?: string | null
}

export type PublicColor = { name: string; hex: string | null }

export type PublicProductSummary = {
  slug: string
  name: string
  /** Menor preço entre as variações ativas ("a partir de"). */
  priceCents: number
  /** true quando as variações têm preços diferentes (exibir "a partir de"). */
  priceVaries: boolean
  /** Preço "de", só quando maior que o preço exibido. */
  compareAtPriceCents: number | null
  /** true se ao menos uma variação ativa tem estoque disponível. */
  available: boolean
  isFeatured: boolean
  primaryImage: PublicImage | null
  colors: PublicColor[]
}

export type PublicVariant = {
  sku: string
  color: string
  colorHex: string | null
  model: string | null
  priceCents: number
  available: boolean
}

export type PublicCollectionRef = { slug: string; name: string }

export type PublicProductDetail = PublicProductSummary & {
  description: string
  shortDescription: string | null
  material: string | null
  referenceCode: string | null
  seoTitle: string | null
  seoDescription: string | null
  publishedAt: string | null
  images: PublicImage[]
  variants: PublicVariant[]
  collections: PublicCollectionRef[]
}

export type PublicCollection = {
  slug: string
  name: string
  description: string | null
  seoTitle: string | null
  seoDescription: string | null
  /** Quantidade de bolsas visíveis na loja. */
  productCount: number
  /** Imagem de capa (opcional). */
  cover: PublicImage | null
}

export type PublicCatalogFacets = {
  /** Cores das bolsas visíveis, com a quantidade de bolsas em cada uma. */
  colors: { name: string; hex: string | null; count: number }[]
  /** Faixa de preço exibido ("a partir de"); null sem bolsas. */
  price: { minCents: number; maxCents: number } | null
  total: number
}
