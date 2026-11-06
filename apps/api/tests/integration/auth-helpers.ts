import type { FastifyInstance, LightMyRequestResponse } from 'fastify'
import { buildApp, type AppDeps } from '../../src/app.js'
import { loadEnv } from '../../src/config/env.js'
import type { Database } from '../../src/lib/database.js'
import { hashPassword } from '../../src/modules/auth/crypto.js'
import { testDatabaseUrl } from './test-db.js'

export const ADMIN_ORIGIN = 'http://localhost:5173'
export const EVIL_ORIGIN = 'https://site-malicioso.exemplo'
export const SECRET = 'segredo-de-integracao-com-mais-de-32-caracteres'
export const COOKIE = 'dl_admin'

/** Senhas de TESTE (banco *_test), geradas por execução — não são credenciais reais. */
export const PASSWORDS = {
  owner: `Teste-Owner-${Math.random().toString(36).slice(2)}`,
  manager: `Teste-Manager-${Math.random().toString(36).slice(2)}`,
  viewer: `Teste-Viewer-${Math.random().toString(36).slice(2)}`,
}

export function testEnv(extra: Record<string, string> = {}) {
  return loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: testDatabaseUrl(),
    RATE_LIMIT_MAX: '100000',
    ADMIN_LOGIN_RATE_LIMIT_PER_MINUTE: '1000',
    ADMIN_SESSION_SECRET: SECRET,
    CORS_ORIGINS: 'http://localhost:3000',
    ADMIN_ORIGINS: `${ADMIN_ORIGIN},http://127.0.0.1:5173`,
    ...extra,
  })
}

export async function testApp(
  db: Database,
  extra: Record<string, string> = {},
  logStream?: { write(l: string): void },
  overrides: Pick<AppDeps, 'storage' | 'fetchImpl' | 'shippingFetch' | 'shippingSleep'> = {},
) {
  return buildApp({
    env: testEnv(extra),
    db: { ...db, close: async () => {} },
    ...(logStream ? { logStream } : {}),
    ...overrides,
  })
}

/** Cria administradores direto no banco de teste (o bootstrap tem teste próprio). */
export async function seedAdmins(db: Database) {
  const p = db.prisma
  const owner = await p.adminUser.create({
    data: {
      name: 'Owner Teste',
      email: 'owner@teste.local',
      role: 'OWNER',
      passwordHash: await hashPassword(PASSWORDS.owner),
    },
  })
  const manager = await p.adminUser.create({
    data: {
      name: 'Manager Teste',
      email: 'manager@teste.local',
      role: 'MANAGER',
      passwordHash: await hashPassword(PASSWORDS.manager),
    },
  })
  const viewer = await p.adminUser.create({
    data: {
      name: 'Viewer Teste',
      email: 'viewer@teste.local',
      role: 'VIEWER',
      passwordHash: await hashPassword(PASSWORDS.viewer),
    },
  })
  return { owner, manager, viewer }
}

export function sessionCookie(res: LightMyRequestResponse): string | undefined {
  return res.cookies.find((c) => c.name === COOKIE)?.value
}

export async function login(
  app: FastifyInstance,
  email: string,
  password: string,
  origin = ADMIN_ORIGIN,
) {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/admin/auth/login',
    headers: { origin, 'content-type': 'application/json' },
    payload: { email, password },
  })
  return {
    res,
    cookie: sessionCookie(res),
    csrf: res.statusCode === 200 ? (res.json().data.csrfToken as string) : undefined,
  }
}

export type Auth = { cookie: string; csrf: string }

export async function loginOk(
  app: FastifyInstance,
  email: string,
  password: string,
): Promise<Auth> {
  const r = await login(app, email, password)
  if (r.res.statusCode !== 200 || !r.cookie || !r.csrf)
    throw new Error(`login falhou: ${r.res.statusCode} ${r.res.body}`)
  return { cookie: r.cookie, csrf: r.csrf }
}

export function authed(
  app: FastifyInstance,
  auth: Auth,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  opts: {
    payload?: unknown
    origin?: string | null
    csrf?: string | null
    headers?: Record<string, string>
    multipart?: Multipart
  } = {},
) {
  const headers: Record<string, string> = { ...opts.headers }
  if (opts.origin !== null) headers.origin = opts.origin ?? ADMIN_ORIGIN
  const csrf = opts.csrf === undefined ? auth.csrf : opts.csrf
  if (csrf !== null && method !== 'GET') headers['x-csrf-token'] = csrf
  if (opts.multipart) {
    headers['content-type'] = `multipart/form-data; boundary=${opts.multipart.boundary}`
    return app.inject({
      method,
      url,
      headers,
      cookies: { [COOKIE]: auth.cookie },
      payload: opts.multipart.body,
    })
  }
  if (opts.payload !== undefined) headers['content-type'] = 'application/json'
  return app.inject({
    method,
    url,
    headers,
    cookies: { [COOKIE]: auth.cookie },
    ...(opts.payload !== undefined ? { payload: opts.payload as object } : {}),
  })
}

export type Multipart = { boundary: string; body: Buffer }

/** Monta um corpo multipart/form-data: campos de texto primeiro, depois o arquivo. */
export function multipart(
  fields: Record<string, string>,
  file?: { filename: string; contentType: string; data: Buffer },
): Multipart {
  const boundary = `----dl${Math.random().toString(16).slice(2)}`
  const parts: Buffer[] = []
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    )
  }
  if (file) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
      ),
      file.data,
      Buffer.from('\r\n'),
    )
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`))
  return { boundary, body: Buffer.concat(parts) }
}
