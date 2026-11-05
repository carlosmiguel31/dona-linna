import type {
  BannerPlacement,
  ContentPageKey,
  Paginated,
  PublicBanner,
  PublicCampaign,
  PublicCatalogFacets,
  PublicContentPage,
  PublicSettings,
  PublicCollection,
  PublicProductDetail,
  PublicProductSummary,
  Single,
} from '@dona-linna/shared'

/**
 * Cliente da API usado SOMENTE no servidor (Server Components).
 * O storefront nunca calcula preço ou estoque: apenas exibe o que a API devolve.
 */

export class ApiUnavailableError extends Error {
  constructor(
    message: string,
    override readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'ApiUnavailableError'
  }
}

export type FetchLike = (
  input: string,
  init?: RequestInit & { next?: { revalidate?: number; tags?: string[] } },
) => Promise<Response>

const DEFAULT_REVALIDATE_SECONDS = 60

/**
 * Tag de cache de todo o catálogo. O painel administrativo, via API, chama
 * POST /api/revalidate após alterações; sem o aviso, o cache expira em 60 s.
 */
export const CATALOG_CACHE_TAG = 'catalog'

export function apiBaseUrl(env: Record<string, string | undefined> = process.env): string {
  return (env.API_URL ?? 'http://127.0.0.1:3333').replace(/\/+$/, '')
}

export function createApiClient(baseUrl = apiBaseUrl(), fetchImpl: FetchLike = fetch) {
  async function request<T>(
    path: string,
    opts: { allowNotFound?: boolean } = {},
  ): Promise<T | null> {
    let res: Response
    try {
      res = await fetchImpl(`${baseUrl}${path}`, {
        headers: { accept: 'application/json' },
        next: { revalidate: DEFAULT_REVALIDATE_SECONDS, tags: [CATALOG_CACHE_TAG] },
        signal: AbortSignal.timeout(8_000),
      })
    } catch (err) {
      throw new ApiUnavailableError('Não foi possível conectar à API do catálogo', err)
    }
    if (res.status === 404 && opts.allowNotFound) return null
    if (!res.ok) throw new ApiUnavailableError(`API respondeu ${res.status} em ${path}`)
    try {
      return (await res.json()) as T
    } catch (err) {
      throw new ApiUnavailableError('Resposta inválida da API', err)
    }
  }

  return {
    async listProducts(query: URLSearchParams): Promise<Paginated<PublicProductSummary>> {
      const qs = query.toString()
      return (await request<Paginated<PublicProductSummary>>(
        `/v1/store/products${qs ? `?${qs}` : ''}`,
      ))!
    },
    async getProduct(slug: string): Promise<PublicProductDetail | null> {
      const body = await request<Single<PublicProductDetail>>(
        `/v1/store/products/${encodeURIComponent(slug)}`,
        { allowNotFound: true },
      )
      return body?.data ?? null
    },
    async listCollections(): Promise<PublicCollection[]> {
      return (await request<{ data: PublicCollection[] }>('/v1/store/collections'))!.data
    },
    async getCollection(slug: string): Promise<PublicCollection | null> {
      const body = await request<Single<PublicCollection>>(
        `/v1/store/collections/${encodeURIComponent(slug)}`,
        { allowNotFound: true },
      )
      return body?.data ?? null
    },
    async getBanners(placement: BannerPlacement): Promise<PublicBanner[]> {
      return (await request<{ data: PublicBanner[] }>(`/v1/store/banners?placement=${placement}`))!
        .data
    },
    async getSettings(): Promise<PublicSettings> {
      return (await request<Single<PublicSettings>>('/v1/store/settings'))!.data
    },
    async getPage(key: ContentPageKey): Promise<PublicContentPage | null> {
      const body = await request<Single<PublicContentPage>>(`/v1/store/pages/${key}`, {
        allowNotFound: true,
      })
      return body?.data ?? null
    },
    async getCampaign(slug: string): Promise<PublicCampaign | null> {
      const body = await request<Single<PublicCampaign>>(
        `/v1/store/campaigns/${encodeURIComponent(slug)}`,
        {
          allowNotFound: true,
        },
      )
      return body?.data ?? null
    },
    async getCampaignProducts(slug: string): Promise<PublicProductSummary[]> {
      const body = await request<{ data: PublicProductSummary[] }>(
        `/v1/store/campaigns/${encodeURIComponent(slug)}/products`,
        { allowNotFound: true },
      )
      return body?.data ?? []
    },
    async getFacets(collection?: string): Promise<PublicCatalogFacets> {
      const qs = collection ? `?collection=${encodeURIComponent(collection)}` : ''
      return (await request<Single<PublicCatalogFacets>>(`/v1/store/facets${qs}`))!.data
    },
    async getRelated(slug: string): Promise<PublicProductSummary[]> {
      const body = await request<{ data: PublicProductSummary[] }>(
        `/v1/store/products/${encodeURIComponent(slug)}/related`,
        { allowNotFound: true },
      )
      return body?.data ?? []
    },
    async listCollectionProducts(slug: string, query: URLSearchParams) {
      const qs = query.toString()
      return request<Paginated<PublicProductSummary>>(
        `/v1/store/collections/${encodeURIComponent(slug)}/products${qs ? `?${qs}` : ''}`,
        { allowNotFound: true },
      )
    },
  }
}

export type ApiClient = ReturnType<typeof createApiClient>

let client: ApiClient | undefined
export function api(): ApiClient {
  client ??= createApiClient()
  return client
}

/** Executa a chamada e devolve o erro de indisponibilidade como valor (para estados de erro na UI). */
export async function safe<T>(
  fn: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    return { ok: true, value: await fn() }
  } catch (err) {
    if (err instanceof ApiUnavailableError) {
      console.error(`[storefront] ${err.message}`)
      return { ok: false }
    }
    throw err
  }
}
