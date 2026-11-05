import { describe, expect, it, vi } from 'vitest'
import { ApiUnavailableError, apiBaseUrl, createApiClient, safe } from '../src/lib/api'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('cliente da API do catálogo', () => {
  it('usa API_URL sem barra final', () => {
    expect(apiBaseUrl({ API_URL: 'http://api.local:3333/' })).toBe('http://api.local:3333')
    expect(apiBaseUrl({})).toBe('http://127.0.0.1:3333')
  })

  it('lista produtos com a query repassada', async () => {
    const fetchMock = vi.fn(async () =>
      json(200, { data: [], pagination: { page: 1, pageSize: 12, total: 0, totalPages: 0 } }),
    )
    const client = createApiClient('http://api', fetchMock)
    const res = await client.listProducts(new URLSearchParams({ page: '2' }))
    expect(res.pagination.total).toBe(0)
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api/v1/store/products?page=2',
      expect.objectContaining({ next: { revalidate: 60, tags: ['catalog'] } }),
    )
  })

  it('devolve null para bolsa inexistente (404)', async () => {
    const client = createApiClient('http://api', async () =>
      json(404, { error: { code: 'NOT_FOUND' } }),
    )
    expect(await client.getProduct('nao-existe')).toBeNull()
  })

  it('trata falha de rede, erro 5xx e JSON inválido como indisponibilidade', async () => {
    const down = createApiClient('http://api', async () => {
      throw new TypeError('fetch failed')
    })
    await expect(down.listCollections()).rejects.toBeInstanceOf(ApiUnavailableError)
    const err500 = createApiClient('http://api', async () => json(500, {}))
    await expect(err500.listCollections()).rejects.toBeInstanceOf(ApiUnavailableError)
    const badJson = createApiClient(
      'http://api',
      async () => new Response('<html>', { status: 200 }),
    )
    await expect(badJson.listCollections()).rejects.toBeInstanceOf(ApiUnavailableError)
  })

  it('safe() converte indisponibilidade em estado de erro e repassa outros erros', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(
      await safe(async () => {
        throw new ApiUnavailableError('x')
      }),
    ).toEqual({ ok: false })
    await expect(
      safe(async () => {
        throw new Error('bug')
      }),
    ).rejects.toThrow('bug')
  })
})
