import { createServer, type IncomingMessage, type Server } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError } from '../src/lib/app-error.js'
import { mapPrismaError } from '../src/lib/prisma-errors.js'
import { createStorefrontNotifier } from '../src/lib/revalidate.js'
import { detectImageFormat, processUploadedImage } from '../src/modules/media/images.js'
import {
  LocalDiskStorage,
  ObjectExistsError,
  R2Storage,
  newStorageKey,
  type StorageDriver,
} from '../src/modules/media/storage.js'

const img = (w: number, h: number, fmt: 'jpeg' | 'png' | 'webp' | 'avif') => {
  const base = sharp({ create: { width: w, height: h, channels: 3, background: '#7a5030' } })
  return base.toFormat(fmt).toBuffer()
}

describe('LocalDiskStorage', () => {
  let dir: string
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'dl-local-'))
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it('grava, lê e remove; nunca sobrescreve', async () => {
    const s: StorageDriver = new LocalDiskStorage(dir)
    const key = newStorageKey('products')
    await s.put(key, Buffer.from('a'), 'image/webp')
    await expect(s.put(key, Buffer.from('b'), 'image/webp')).rejects.toBeInstanceOf(
      ObjectExistsError,
    )
    expect((await s.get(key))?.toString()).toBe('a')
    await s.delete(key)
    expect(await s.get(key)).toBeNull()
    await s.delete(key) // idempotente
  })

  it.each([
    '../fora.webp',
    'products/../../x.webp',
    'products/nao-uuid.webp',
    '/etc/passwd',
    'products/abc.webp\0',
  ])('recusa chave insegura %j', async (key) => {
    const s: StorageDriver = new LocalDiskStorage(dir)
    await expect(s.put(key, Buffer.from('x'), 'image/webp')).rejects.toThrow(/inválida|fora/)
    await expect(s.get(key)).rejects.toThrow()
  })

  it('chaves geradas são UUID v4 sem relação com o nome do arquivo', () => {
    expect(newStorageKey('collections')).toMatch(/^collections\/[0-9a-f-]{36}\.webp$/)
    expect(newStorageKey('products')).not.toBe(newStorageKey('products'))
  })
})

describe('R2Storage (servidor S3 falso — NÃO é o R2 real)', () => {
  let server: Server
  let endpoint: string
  const objects = new Map<string, Buffer>()
  const seen: { method: string; url: string; headers: IncomingMessage['headers'] }[] = []

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => {
        seen.push({ method: req.method!, url: req.url!, headers: req.headers })
        const url = req.url!
        if (
          !/^AWS4-HMAC-SHA256 Credential=AKTESTE\/\d{8}\/auto\/s3\/aws4_request/.test(
            req.headers.authorization ?? '',
          )
        ) {
          res.writeHead(403).end()
          return
        }
        if (req.method === 'PUT') {
          if (req.headers['if-none-match'] === '*' && objects.has(url))
            return void res.writeHead(412).end()
          objects.set(url, Buffer.concat(chunks))
          return void res.writeHead(200).end()
        }
        if (req.method === 'GET') {
          const o = objects.get(url)
          return void (o ? res.writeHead(200).end(o) : res.writeHead(404).end())
        }
        if (req.method === 'DELETE') {
          objects.delete(url)
          return void res.writeHead(204).end()
        }
        res.writeHead(405).end()
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => new Promise<void>((r) => server.close(() => r())))

  const r2 = () =>
    new R2Storage({
      accountId: 'conta-teste',
      accessKeyId: 'AKTESTE',
      secretAccessKey: 'segredo-teste',
      bucket: 'bucket-teste',
      endpoint,
    })

  it('assina com SigV4, usa If-None-Match e trata 412 como objeto existente', async () => {
    const s = r2()
    const key = newStorageKey('products')
    await s.put(key, Buffer.from('webp'), 'image/webp')
    const put = seen.find((r) => r.method === 'PUT')!
    expect(put.url).toBe(`/bucket-teste/${key}`)
    expect(put.headers['if-none-match']).toBe('*')
    expect(put.headers['content-type']).toBe('image/webp')
    expect(put.headers['x-amz-content-sha256']).toMatch(/^[0-9a-f]{64}$/)
    await expect(s.put(key, Buffer.from('outro'), 'image/webp')).rejects.toBeInstanceOf(
      ObjectExistsError,
    )
    expect((await s.get(key))?.toString()).toBe('webp')
    await s.delete(key)
    expect(await s.get(key)).toBeNull()
  })

  it('credencial errada vira erro genérico (sem vazar segredo)', async () => {
    const s = new R2Storage({
      accountId: 'x',
      accessKeyId: 'OUTRA',
      secretAccessKey: 'segredo-teste',
      bucket: 'b',
      endpoint,
    })
    const err = await s
      .put(newStorageKey('products'), Buffer.from('x'), 'image/webp')
      .catch((e: Error) => e)
    expect((err as Error).message).toBe('R2 PUT falhou (403)')
    expect((err as Error).message).not.toContain('segredo')
  })

  it('recusa chave insegura antes de qualquer requisição', async () => {
    const before = seen.length
    await expect(r2().delete('products/../../outro-bucket/x.webp')).rejects.toThrow(/inválida/)
    expect(seen.length).toBe(before)
  })
})

describe('pipeline de imagens', () => {
  it('detecta formatos pela assinatura, não pela extensão', async () => {
    expect(detectImageFormat(await img(10, 10, 'jpeg'))).toBe('jpeg')
    expect(detectImageFormat(await img(10, 10, 'png'))).toBe('png')
    expect(detectImageFormat(await img(10, 10, 'webp'))).toBe('webp')
    expect(detectImageFormat(await img(10, 10, 'avif'))).toBe('avif')
    expect(detectImageFormat(Buffer.from('GIF89a......'))).toBeNull()
    expect(detectImageFormat(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
  })

  it('aceita PNG/WebP/AVIF válidos e sempre devolve WebP ≤ 1600 px sem metadados', async () => {
    const withExif = await sharp(await img(3000, 2000, 'jpeg'))
      .withMetadata({ exif: { IFD0: { Copyright: 'teste', Artist: 'Fulana' } } })
      .jpeg()
      .toBuffer()
    const out = await processUploadedImage('foto.JPEG', withExif)
    expect(out).toMatchObject({ width: 1600, height: 1067, mimeType: 'image/webp' })
    const meta = await sharp(out.body).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.exif).toBeUndefined()
    for (const [fmt, name] of [
      ['png', 'a.png'],
      ['webp', 'a.webp'],
      ['avif', 'a.avif'],
      ['jpeg', 'Foto do WhatsApp.jfif'], // JPEG salvo pelo Windows
    ] as const) {
      expect((await processUploadedImage(name, await img(500, 500, fmt))).mimeType).toBe(
        'image/webp',
      )
    }
  })

  it.each([
    [
      'HTML disfarçado de JPG',
      'x.jpg',
      async () => Buffer.from('<html><script>alert(1)</script></html>'.repeat(20)),
    ],
    ['PNG com extensão .jpg', 'x.jpg', () => img(500, 500, 'png')],
    ['PNG com extensão .jfif', 'x.jfif', () => img(500, 500, 'png')],
    ['sem extensão', 'arquivo', () => img(500, 500, 'jpeg')],
    ['SVG', 'x.svg', async () => Buffer.from('<svg/>')],
    ['pequena demais', 'x.jpg', () => img(300, 800, 'jpeg')],
    ['arquivo truncado', 'x.jpg', async () => (await img(800, 800, 'jpeg')).subarray(0, 200)],
    ['vazio', 'x.jpg', async () => Buffer.alloc(0)],
  ])('rejeita %s com erro 400 amigável', async (_l, name, make) => {
    const err = await processUploadedImage(name, await make()).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AppError)
    expect((err as AppError).statusCode).toBe(400)
  })

  it('rejeita GIF/WebP animado', async () => {
    const frames = await sharp({
      create: { width: 500, height: 500 * 2, channels: 3, background: '#000' },
    })
      .webp()
      .toBuffer()
    const animated = await sharp(frames, { pageHeight: 500 } as never)
      .webp({ loop: 0 })
      .toBuffer()
      .catch(() => null)
    if (!animated) return // build do sharp sem suporte a animação: coberto pelo teste de formato
    const meta = await sharp(animated, { animated: true }).metadata()
    if ((meta.pages ?? 1) < 2) return
    await expect(processUploadedImage('a.webp', animated)).rejects.toBeInstanceOf(AppError)
  })
})

describe('mapPrismaError', () => {
  it('traduz unicidade, inexistência e CHECK sem expor detalhes internos', () => {
    const sku = mapPrismaError({ code: 'P2002', message: 'x', meta: { target: ['sku'] } })
    expect(sku).toMatchObject({ statusCode: 409, message: 'Já existe uma variação com este SKU.' })
    const viaAdapter = mapPrismaError({
      code: 'P2002',
      meta: { driverAdapterError: { cause: { constraint: { fields: ['slug'] } } } },
    })
    expect(viaAdapter?.message).toContain('slug')
    expect(mapPrismaError({ code: 'P2025' })?.statusCode).toBe(404)
    const check = mapPrismaError({
      message: 'new row violates check constraint "products_price_chk"',
    })
    expect(check).toMatchObject({ statusCode: 400 })
    expect(check?.message).not.toContain('products_price_chk')
    expect(mapPrismaError(new Error('qualquer outro'))).toBeNull()
  })
})

describe('createStorefrontNotifier', () => {
  it('envia segredo e tag; falha vira aviso e não lança', async () => {
    const warn = vi.fn()
    const log = { warn } as never
    const calls: RequestInit[] = []
    const ok = createStorefrontNotifier(
      'http://loja/api/revalidate',
      's'.repeat(32),
      log,
      async (_u, init) => {
        calls.push(init!)
        return new Response('', { status: 200 })
      },
    )
    ok('teste')
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(new Headers(calls[0]!.headers).get('x-revalidate-secret')).toBe('s'.repeat(32))
    expect(calls[0]!.body).toBe('{"tags":["catalog"]}')

    const down = createStorefrontNotifier(
      'http://loja/api/revalidate',
      's'.repeat(32),
      log,
      async () => {
        throw new Error('ECONNREFUSED')
      },
    )
    expect(() => down('teste')).not.toThrow()
    await vi.waitFor(() => expect(warn).toHaveBeenCalled())
    expect(JSON.stringify(warn.mock.calls)).not.toContain('s'.repeat(32))
  })

  it('sem URL/segredo não faz nada', () => {
    const f = vi.fn()
    createStorefrontNotifier(undefined, undefined, {} as never, f)('x')
    expect(f).not.toHaveBeenCalled()
  })
})
