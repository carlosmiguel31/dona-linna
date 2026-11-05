import { describe, expect, it, vi } from 'vitest'
import { handleRevalidate } from '../src/lib/revalidate'

const SECRET = 'segredo-de-revalidacao-de-teste-com-32+'
const req = (body: unknown, secret: string | null = SECRET) =>
  new Request('http://loja/api/revalidate', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(secret ? { 'x-revalidate-secret': secret } : {}),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

describe('POST /api/revalidate', () => {
  it('revalida a tag do catálogo com o segredo correto', async () => {
    const fn = vi.fn()
    const r = await handleRevalidate(req({ tags: ['catalog'] }), SECRET, fn)
    expect(r.status).toBe(200)
    expect(fn).toHaveBeenCalledExactlyOnceWith('catalog')
  })

  it.each([
    ['sem segredo', req({ tags: ['catalog'] }, null), 401],
    ['segredo errado', req({ tags: ['catalog'] }, `${SECRET}x`), 401],
    ['tag fora da lista', req({ tags: ['admin'] }), 400],
    ['lista vazia', req({ tags: [] }), 400],
    ['corpo inválido', req('nao-json'), 400],
  ])('recusa %s', async (_l, request, status) => {
    const fn = vi.fn()
    expect((await handleRevalidate(request, SECRET, fn)).status).toBe(status)
    expect(fn).not.toHaveBeenCalled()
  })

  it('fica desligada (404) sem REVALIDATE_SECRET configurado', async () => {
    const fn = vi.fn()
    expect((await handleRevalidate(req({ tags: ['catalog'] }), undefined, fn)).status).toBe(404)
    expect(fn).not.toHaveBeenCalled()
  })
})
