import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.js'
import { loadEnv } from '../src/config/env.js'
import type { PrismaClient } from '../src/generated/prisma/client.js'
import { createDatabase, type Database } from '../src/lib/database.js'

const baseEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://user:pass@127.0.0.1:1/none',
  CORS_ORIGINS: 'http://localhost:3000,http://localhost:5173',
  ADMIN_SESSION_SECRET: 'segredo-de-teste-unitario-com-mais-de-32-caracteres',
}

function fakeDb(up: boolean): Database {
  return {
    // Rotas de catálogo não são exercitadas aqui (ver tests/integration).
    prisma: {} as PrismaClient,
    ping: async () => {
      if (!up) throw new Error('connection refused')
    },
    close: async () => {},
  }
}

let app: FastifyInstance | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

describe('configuração de ambiente', () => {
  it('rejeita configuração sem DATABASE_URL', () => {
    expect(() => loadEnv({ NODE_ENV: 'test' })).toThrow(/DATABASE_URL/)
  })

  it('exige CORS https em produção', () => {
    expect(() =>
      loadEnv({ ...baseEnv, NODE_ENV: 'production', CORS_ORIGINS: 'http://loja.exemplo' }),
    ).toThrow(/https/)
    expect(() => loadEnv({ ...baseEnv, NODE_ENV: 'production', CORS_ORIGINS: '' })).toThrow(
      /CORS_ORIGINS/,
    )
  })

  it('aceita configuração válida e converte tipos', () => {
    const env = loadEnv({ ...baseEnv, PORT: '4000' })
    expect(env.PORT).toBe(4000)
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:3000', 'http://localhost:5173'])
    expect(env.TRUST_PROXY).toBe(false)
  })
})

describe('API', () => {
  it('liveness responde sem depender do banco', async () => {
    app = await buildApp({ env: loadEnv(baseEnv), db: fakeDb(false) })
    const res = await app.inject({ method: 'GET', url: '/health/live' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ status: 'ok' })
    expect(res.headers['x-request-id']).toBeTruthy()
  })

  it('readiness retorna 200 com banco disponível', async () => {
    app = await buildApp({ env: loadEnv(baseEnv), db: fakeDb(true) })
    const res = await app.inject({ method: 'GET', url: '/health/ready' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ status: 'ready', checks: { database: 'up' } })
  })

  it('readiness retorna 503 com banco indisponível', async () => {
    app = await buildApp({ env: loadEnv(baseEnv), db: fakeDb(false) })
    const res = await app.inject({ method: 'GET', url: '/health/ready' })
    expect(res.statusCode).toBe(503)
    expect(res.json()).toMatchObject({ error: { code: 'SERVICE_UNAVAILABLE' } })
  })

  it('readiness com Prisma real e banco inexistente retorna 503 (sem travar)', async () => {
    const env = loadEnv(baseEnv)
    app = await buildApp({ env, db: createDatabase(env.DATABASE_URL) })
    const res = await app.inject({ method: 'GET', url: '/health/ready' })
    expect(res.statusCode).toBe(503)
  }, 10_000)

  it('rota inexistente usa o formato padrão de erro', async () => {
    app = await buildApp({ env: loadEnv(baseEnv), db: fakeDb(true) })
    const res = await app.inject({ method: 'GET', url: '/nao-existe' })
    expect(res.statusCode).toBe(404)
    expect(res.json()).toMatchObject({
      error: { code: 'NOT_FOUND', requestId: expect.any(String) },
    })
  })

  it('aplica cabeçalhos de segurança e CORS restrito', async () => {
    app = await buildApp({ env: loadEnv(baseEnv), db: fakeDb(true) })
    const allowed = await app.inject({
      method: 'GET',
      url: '/',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(allowed.headers['x-content-type-options']).toBe('nosniff')
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000')
    expect(allowed.json()).toMatchObject({ catalogScope: 'bolsas' })

    const denied = await app.inject({
      method: 'GET',
      url: '/',
      headers: { origin: 'https://site-malicioso.exemplo' },
    })
    expect(denied.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('limita abuso de requisições com 429 no formato padrão', async () => {
    app = await buildApp({ env: loadEnv({ ...baseEnv, RATE_LIMIT_MAX: '2' }), db: fakeDb(true) })
    await app.inject({ method: 'GET', url: '/' })
    await app.inject({ method: 'GET', url: '/' })
    const res = await app.inject({ method: 'GET', url: '/' })
    expect(res.statusCode).toBe(429)
    expect(res.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } })
  })
})
