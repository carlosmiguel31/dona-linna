import { describe, expect, it } from 'vitest'
import { parseArgs } from '../src/cli/create-admin.js'
import { loadEnv } from '../src/config/env.js'
import { sanitizeMetadata } from '../src/modules/auth/audit.js'
import {
  ARGON2_OPTIONS,
  SESSION_TOKEN_PATTERN,
  csrfTokenFor,
  generateSessionToken,
  hashPassword,
  needsRehash,
  safeEqual,
  sha256Hex,
  verifyPassword,
} from '../src/modules/auth/crypto.js'
import { cookieName, cookieOptions } from '../src/modules/auth/plugin.js'

const base = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x',
  ADMIN_SESSION_SECRET: 'x'.repeat(40),
}

describe('Argon2id', () => {
  it('gera hash Argon2id com os parâmetros da RFC 9106 e verifica a senha', async () => {
    const h = await hashPassword('uma senha longa e segura')
    expect(h).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=4\$/)
    expect(await verifyPassword(h, 'uma senha longa e segura')).toBe(true)
    expect(await verifyPassword(h, 'uma senha longa e segurA')).toBe(false)
    expect(needsRehash(h)).toBe(false)
  })

  it('detecta hash com parâmetros antigos e hash inválido', () => {
    expect(needsRehash('$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA')).toBe(
      true,
    )
    expect(needsRehash('não é hash')).toBe(true)
    expect(ARGON2_OPTIONS.algorithm).toBe(2)
  })

  it('verificação contra hash inválido falha sem lançar erro', async () => {
    expect(await verifyPassword('lixo', 'x')).toBe(false)
  })
})

describe('tokens de sessão e CSRF', () => {
  it('tokens têm 256 bits, formato fixo e não se repetem', () => {
    const tokens = new Set(Array.from({ length: 200 }, generateSessionToken))
    expect(tokens.size).toBe(200)
    for (const t of tokens) expect(t).toMatch(SESSION_TOKEN_PATTERN)
  })

  it('o banco guarda só o SHA-256 (64 hex), não o token', () => {
    const t = generateSessionToken()
    expect(sha256Hex(t)).toMatch(/^[0-9a-f]{64}$/)
    expect(sha256Hex(t)).not.toContain(t)
  })

  it('token CSRF é derivado da sessão e do segredo', () => {
    const t = generateSessionToken()
    expect(csrfTokenFor('a'.repeat(32), t)).toBe(csrfTokenFor('a'.repeat(32), t))
    expect(csrfTokenFor('a'.repeat(32), t)).not.toBe(csrfTokenFor('b'.repeat(32), t))
    expect(csrfTokenFor('a'.repeat(32), t)).not.toBe(
      csrfTokenFor('a'.repeat(32), generateSessionToken()),
    )
    expect(safeEqual('abc', 'abc')).toBe(true)
    expect(safeEqual('abc', 'abd')).toBe(false)
    expect(safeEqual('abc', 'abcd')).toBe(false)
  })
})

describe('cookie da sessão', () => {
  it('produção usa __Host-, Secure, HttpOnly e SameSite=Strict', () => {
    expect(cookieName(true)).toBe('__Host-dl_admin')
    expect(cookieOptions(true, 60)).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/',
      maxAge: 60,
    })
  })
  it('desenvolvimento (http://localhost) não usa Secure, mas mantém HttpOnly e Strict', () => {
    expect(cookieName(false)).toBe('dl_admin')
    expect(cookieOptions(false)).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: 'strict',
    })
  })
})

describe('configuração de autenticação', () => {
  it('exige ADMIN_SESSION_SECRET forte e não aceita o valor de exemplo', () => {
    expect(() => loadEnv({ ...base, ADMIN_SESSION_SECRET: undefined })).toThrow(
      /ADMIN_SESSION_SECRET/,
    )
    expect(() => loadEnv({ ...base, ADMIN_SESSION_SECRET: 'curto' })).toThrow(/32/)
    expect(() =>
      loadEnv({ ...base, ADMIN_SESSION_SECRET: 'TROQUE_POR_UM_SEGREDO_ALEATORIO_LONGO' }),
    ).toThrow(/exemplo/)
  })

  it('proíbe curinga e origens malformadas no CORS/admin', () => {
    expect(() => loadEnv({ ...base, CORS_ORIGINS: '*' })).toThrow(/origem inválida/)
    expect(() => loadEnv({ ...base, ADMIN_ORIGINS: 'http://localhost:5173/' })).toThrow(
      /origem inválida/,
    )
    expect(() => loadEnv({ ...base, ADMIN_ORIGINS: 'https://*.exemplo' })).toThrow(
      /origem inválida/,
    )
  })

  it('em produção exige origens do admin em https', () => {
    expect(() =>
      loadEnv({
        ...base,
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://loja.exemplo',
        ADMIN_ORIGINS: 'http://admin.exemplo',
      }),
    ).toThrow(/ADMIN_ORIGINS/)
  })

  it('inatividade não pode exceder a expiração absoluta', () => {
    expect(() =>
      loadEnv({ ...base, ADMIN_SESSION_IDLE_MINUTES: '120', ADMIN_SESSION_ABSOLUTE_HOURS: '1' }),
    ).toThrow()
    expect(loadEnv(base)).toMatchObject({
      ADMIN_SESSION_IDLE_MINUTES: 30,
      ADMIN_SESSION_ABSOLUTE_HOURS: 12,
    })
  })
})

describe('auditoria', () => {
  it('recusa metadados sensíveis e trunca textos longos', () => {
    for (const key of [
      'password',
      'senha',
      'token',
      'sessionToken',
      'cookie',
      'passwordHash',
      'csrf',
      'secret',
    ]) {
      expect(() => sanitizeMetadata({ [key]: 'x' }), key).toThrow(/proibido/)
    }
    expect(sanitizeMetadata({ reason: 'x'.repeat(500) }).reason).toHaveLength(200)
  })
})

describe('comando admin:create', () => {
  it('recusa senha passada como argumento (histórico do terminal)', () => {
    for (const argv of [['--password', 'x'], ['--password=x'], ['--pass', 'x']]) {
      expect(() => parseArgs(argv), argv.join(' ')).toThrow(/não pode ser passada como argumento/)
    }
  })
  it('aceita papel, e-mail, nome e --password-stdin', () => {
    expect(
      parseArgs([
        '--',
        '--role',
        'viewer',
        '--email',
        'a@b.co',
        '--name',
        'Ana',
        '--password-stdin',
      ]),
    ).toEqual({
      role: 'VIEWER',
      email: 'a@b.co',
      name: 'Ana',
      passwordStdin: true,
    })
    expect(() => parseArgs(['--role', 'ADMIN'])).toThrow(/Papel inválido/)
  })
})
