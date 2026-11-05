/**
 * Ambiente dos scripts E2E e de dados de teste. SOMENTE banco *_test.
 *
 * Proteção: a administradora de teste é criada (com senha aleatória, só em memória) direto no
 * banco de TEST_DATABASE_URL. Se a API em execução estiver ligada a outro banco (ex.: o de
 * desenvolvimento), o login falha e o script para — nada é gravado fora do banco de teste.
 */
import { createHash, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const apiRequire = createRequire(`${root}apps/api/package.json`)

try {
  process.loadEnvFile(`${root}apps/api/.env`)
} catch {
  // sem .env: usa o ambiente
}

export const ADMIN = (process.env.E2E_ADMIN_URL ?? 'http://localhost:4173').replace(/\/+$/, '')
export const STORE = (process.env.E2E_STORE_URL ?? 'http://localhost:3000').replace(/\/+$/, '')
export const TEST_ADMIN_EMAIL = 'e2e-owner@teste.local'

export function testDatabaseUrl() {
  const url = process.env.TEST_DATABASE_URL
  if (!url) throw new Error('TEST_DATABASE_URL não definida (apps/api/.env).')
  const db = new URL(url).pathname.replace(/^\//, '')
  if (!db.endsWith('_test')) throw new Error(`Recusado: "${db}" não termina em _test.`)
  return url
}

/** Cria/atualiza a administradora de teste com senha nova e devolve as credenciais (memória). */
export async function ensureTestAdmin() {
  const pg = apiRequire('pg')
  const { hash } = apiRequire('@node-rs/argon2')
  const password = randomBytes(24).toString('base64url')
  // Mesmos parâmetros de apps/api/src/modules/auth/crypto.ts (Argon2id).
  const passwordHash = await hash(password, {
    algorithm: 2,
    memoryCost: 65_536,
    timeCost: 3,
    parallelism: 4,
  })
  const client = new pg.Client({ connectionString: testDatabaseUrl() })
  await client.connect()
  try {
    const { rows } = await client.query('SELECT current_database() AS db')
    if (!rows[0].db.endsWith('_test')) throw new Error('banco conectado não é *_test')
    await client.query(
      `INSERT INTO admin_users (id, name, email, role, password_hash, status, updated_at)
       VALUES (gen_random_uuid(), 'Owner E2E Teste', $1, 'OWNER', $2, 'active', now())
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, status = 'active',
         updated_at = now()`,
      [TEST_ADMIN_EMAIL, passwordHash],
    )
    // Zera um eventual bloqueio por tentativas desta conta de teste (chave = SHA-256 do e-mail).
    const keyHash = createHash('sha256').update(`admin-login:${TEST_ADMIN_EMAIL}`).digest('hex')
    await client.query('DELETE FROM admin_login_throttles WHERE key_hash = $1', [keyHash])
  } finally {
    await client.end()
  }
  return { email: TEST_ADMIN_EMAIL, password }
}

/** Cliente da API administrativa pelo proxy do painel (mesma origem, cookie + CSRF). */
export async function adminApi() {
  const creds = await ensureTestAdmin()
  const res = await fetch(`${ADMIN}/api/v1/admin/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ADMIN },
    body: JSON.stringify(creds),
  })
  if (res.status !== 200) {
    throw new Error(
      `Login da administradora de teste falhou (${res.status}). A API está ligada ao banco de TESTE? ` +
        'Inicie a API com DATABASE_URL apontando para o mesmo banco de TEST_DATABASE_URL.',
    )
  }
  const cookie = res.headers.get('set-cookie').split(';')[0]
  const { data } = await res.json()
  const csrf = data.csrfToken
  async function call(method, path, body, extraHeaders = {}) {
    const headers = { origin: ADMIN, cookie, 'x-csrf-token': csrf, ...extraHeaders }
    let payload
    if (body instanceof FormData) payload = body
    else if (body !== undefined) {
      headers['content-type'] = 'application/json'
      payload = JSON.stringify(body)
    }
    const r = await fetch(`${ADMIN}/api${path}`, { method, headers, body: payload })
    const json = r.status === 204 ? null : await r.json().catch(() => null)
    return { status: r.status, json }
  }
  return { creds, call }
}

/** Foto de TESTE gerada na hora (não é foto de produto real). */
export async function testPhoto(rgb, label = 'FOTO DE TESTE') {
  const sharp = apiRequire('sharp')
  const [r, g, b] = rgb
  const dark = `rgb(${Math.round(r * 0.45)},${Math.round(g * 0.45)},${Math.round(b * 0.45)})`
  const svg = `<svg width="900" height="1200" xmlns="http://www.w3.org/2000/svg">
    <rect x="210" y="430" width="480" height="400" rx="56" fill="${dark}"/>
    <path d="M330 440 C330 300 570 300 570 440" stroke="${dark}" stroke-width="22" fill="none"/>
    <text x="450" y="1010" font-family="sans-serif" font-size="46" text-anchor="middle" fill="#fff">${label}</text>
  </svg>`
  return sharp({ create: { width: 900, height: 1200, channels: 3, background: { r, g, b } } })
    .composite([{ input: Buffer.from(svg) }])
    .jpeg({ quality: 85 })
    .toBuffer()
}
