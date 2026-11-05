import { isAbsolute, resolve } from 'node:path'
import type { Env } from '../../config/env.js'
import { LocalDiskStorage, R2Storage, type StorageDriver } from './storage.js'

/** Escolhe o driver de armazenamento a partir do ambiente (credenciais ficam só na API). */
export function createStorage(env: Env, cwd = process.cwd()): StorageDriver {
  if (env.STORAGE_DRIVER === 'r2') {
    return new R2Storage({
      accountId: env.R2_ACCOUNT_ID!,
      accessKeyId: env.R2_ACCESS_KEY_ID!,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
      bucket: env.R2_BUCKET!,
    })
  }
  const dir = env.LOCAL_STORAGE_DIR
  return new LocalDiskStorage(isAbsolute(dir) ? dir : resolve(cwd, dir))
}

/**
 * Base pública das imagens. Com R2 é o domínio público do bucket (obrigatório).
 * Com armazenamento local e sem ASSETS_PUBLIC_BASE_URL, a própria API serve /media.
 */
export function assetsBaseUrlFor(env: Env): string {
  if (env.ASSETS_PUBLIC_BASE_URL) return env.ASSETS_PUBLIC_BASE_URL
  return `http://${env.HOST}:${env.PORT}/media`
}
