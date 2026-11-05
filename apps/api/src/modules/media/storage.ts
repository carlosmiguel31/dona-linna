import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rm } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { AwsClient } from 'aws4fetch'

/**
 * Armazenamento de imagens com interface única:
 *  - LocalDiskStorage: desenvolvimento/testes (pasta local, servida pela API em /media/*)
 *  - R2Storage: Cloudflare R2 via API S3 (assinatura SigV4 com aws4fetch)
 *
 * Chaves são SEMPRE geradas pela API: "<prefixo>/<uuid>.webp". Nada vem do nome
 * do arquivo enviado → sem path traversal e sem sobrescrita acidental.
 */

export const MEDIA_PREFIXES = ['products', 'collections', 'banners'] as const
export type MediaPrefix = (typeof MEDIA_PREFIXES)[number]

export const STORAGE_KEY_PATTERN =
  /^(products|collections|banners)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/

export function newStorageKey(prefix: MediaPrefix): string {
  return `${prefix}/${randomUUID()}.webp`
}

export function assertStorageKey(key: string): void {
  if (!STORAGE_KEY_PATTERN.test(key)) throw new Error('Chave de armazenamento inválida')
}

export class ObjectExistsError extends Error {
  constructor(key: string) {
    super(`Objeto já existe: ${key}`)
    this.name = 'ObjectExistsError'
  }
}

export interface StorageDriver {
  readonly kind: 'local' | 'r2'
  /** Grava um objeto NOVO. Falha (ObjectExistsError) se a chave já existir. */
  put(key: string, body: Buffer, contentType: string): Promise<void>
  /** Lê um objeto (somente o driver local é servido pela API). */
  get(key: string): Promise<Buffer | null>
  /** Remove (idempotente). */
  delete(key: string): Promise<void>
}

export class LocalDiskStorage implements StorageDriver {
  readonly kind = 'local' as const
  private readonly root: string

  constructor(root: string) {
    this.root = resolve(root)
  }

  /** Resolve a chave dentro da pasta raiz; recusa qualquer coisa que saia dela. */
  private pathFor(key: string): string {
    assertStorageKey(key)
    const full = resolve(this.root, ...key.split('/'))
    if (!full.startsWith(this.root + sep)) throw new Error('Caminho fora do armazenamento')
    return full
  }

  async put(key: string, body: Buffer): Promise<void> {
    const file = this.pathFor(key)
    await mkdir(dirname(file), { recursive: true })
    let handle
    try {
      handle = await open(file, 'wx') // "x": falha se já existir (nunca sobrescreve)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw new ObjectExistsError(key)
      throw err
    }
    try {
      await handle.writeFile(body)
    } finally {
      await handle.close()
    }
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.pathFor(key))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw err
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true })
  }
}

export type R2Config = {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  bucket: string
  /** Somente testes: endpoint S3 alternativo (servidor falso). */
  endpoint?: string
}

/**
 * Cloudflare R2 (API compatível com S3). As credenciais ficam SÓ na API.
 * Escrita condicional (If-None-Match: *) evita sobrescrever objeto existente.
 * ATENÇÃO: validado localmente contra um servidor S3 falso (formato e assinatura
 * das requisições); a homologação com um bucket R2 real ainda está pendente.
 */
export class R2Storage implements StorageDriver {
  readonly kind = 'r2' as const
  private readonly client: AwsClient
  private readonly base: string

  constructor(cfg: R2Config) {
    this.client = new AwsClient({
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
      service: 's3',
      region: 'auto',
    })
    const endpoint = (cfg.endpoint ?? `https://${cfg.accountId}.r2.cloudflarestorage.com`).replace(
      /\/+$/,
      '',
    )
    this.base = `${endpoint}/${encodeURIComponent(cfg.bucket)}`
  }

  private url(key: string): string {
    assertStorageKey(key)
    return `${this.base}/${key}`
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const res = await this.client.fetch(this.url(key), {
      method: 'PUT',
      body: new Uint8Array(body),
      headers: {
        'content-type': contentType,
        'cache-control': 'public, max-age=31536000, immutable',
        'if-none-match': '*',
        // Conteúdo incluído na assinatura (o padrão do aws4fetch seria UNSIGNED-PAYLOAD).
        'x-amz-content-sha256': createHash('sha256').update(body).digest('hex'),
      },
    })
    if (res.status === 412) throw new ObjectExistsError(key)
    if (!res.ok) throw new Error(`R2 PUT falhou (${res.status})`)
  }

  async get(key: string): Promise<Buffer | null> {
    const res = await this.client.fetch(this.url(key), { method: 'GET' })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`R2 GET falhou (${res.status})`)
    return Buffer.from(await res.arrayBuffer())
  }

  async delete(key: string): Promise<void> {
    const res = await this.client.fetch(this.url(key), { method: 'DELETE' })
    if (!res.ok && res.status !== 404) throw new Error(`R2 DELETE falhou (${res.status})`)
  }
}
