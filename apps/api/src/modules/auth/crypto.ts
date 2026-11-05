import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { hash, parseOptions, verify } from '@node-rs/argon2'

/**
 * Argon2id — segundo perfil recomendado da RFC 9106 (§4): m = 64 MiB, t = 3, p = 4.
 * Medido em ~50 ms por verificação num servidor de 2 vCPUs; resistente a ataques
 * por GPU. O login tem limitação de tentativas, então o custo de memória por
 * requisição (64 MiB) fica controlado. Hashes com parâmetros antigos são
 * atualizados no próximo login bem-sucedido (needsRehash).
 */
export const ARGON2_OPTIONS = {
  algorithm: 2, // Algorithm.Argon2id (const enum do pacote; valor fixo)
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 4,
} as const

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS)
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password)
  } catch {
    return false
  }
}

export function needsRehash(passwordHash: string): boolean {
  try {
    const o = parseOptions(passwordHash)
    return (
      o.algorithm !== ARGON2_OPTIONS.algorithm ||
      o.memoryCost !== ARGON2_OPTIONS.memoryCost ||
      o.timeCost !== ARGON2_OPTIONS.timeCost ||
      o.parallelism !== ARGON2_OPTIONS.parallelism
    )
  } catch {
    return true
  }
}

/**
 * Hash usado quando o e-mail não existe: a verificação custa o mesmo tempo,
 * para que a resposta não revele se o administrador existe.
 */
let dummyHash: Promise<string> | undefined
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(32).toString('base64url'))
  return dummyHash
}

/** Token de sessão: 256 bits aleatórios (CSPRNG), em base64url (43 caracteres). */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url')
}

export const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

/** Verificador armazenado no banco: SHA-256 do token (o token bruto nunca é salvo). */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/**
 * Token CSRF derivado da sessão: HMAC-SHA256(segredo, token da sessão).
 * Não precisa ser armazenado e muda a cada sessão (rotação no login).
 */
export function csrfTokenFor(secret: string, sessionToken: string): string {
  return createHmac('sha256', secret).update(`csrf:${sessionToken}`).digest('base64url')
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  return ba.length === bb.length && timingSafeEqual(ba, bb)
}
