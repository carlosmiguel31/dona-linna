import type { FastifyInstance } from 'fastify'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { sha256Hex } from '../../src/modules/auth/crypto.js'
import { THROTTLE_POLICY, throttleKey } from '../../src/modules/auth/throttle.js'
import {
  ADMIN_ORIGIN,
  COOKIE,
  EVIL_ORIGIN,
  PASSWORDS,
  authed,
  login,
  loginOk,
  seedAdmins,
  sessionCookie,
  testApp,
} from './auth-helpers.js'
import { openTestDb, resetData } from './test-db.js'

const db = openTestDb()
const prisma = db.prisma
let app: FastifyInstance
let admins: Awaited<ReturnType<typeof seedAdmins>>

beforeEach(async () => {
  await app?.close()
  await resetData(db)
  admins = await seedAdmins(db)
  app = await testApp(db)
})
afterAll(async () => {
  await app?.close()
  await db.close()
})

const lastAudit = (event: string) =>
  prisma.adminAuditLog.findFirst({
    where: { event: event as never },
    orderBy: { createdAt: 'desc' },
  })

describe('login', () => {
  it('login correto cria sessão opaca em cookie HttpOnly/Strict e guarda só o hash do token', async () => {
    const { res, cookie } = await login(app, 'owner@teste.local', PASSWORDS.owner)
    expect(res.statusCode).toBe(200)
    const c = res.cookies.find((x) => x.name === COOKIE)!
    expect(c).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/' })
    expect(c.maxAge).toBeGreaterThan(0)
    expect(res.headers['cache-control']).toBe('no-store')

    const body = res.json().data
    expect(body.admin).toMatchObject({ email: 'owner@teste.local', role: 'OWNER' })
    expect(body.admin.permissions).toContain('admins:manage')
    expect(body.csrfToken).toMatch(/^[A-Za-z0-9_-]{43}$/)

    const stored = await prisma.adminSession.findMany()
    expect(stored).toHaveLength(1)
    expect(stored[0]!.tokenHash).toBe(sha256Hex(cookie!))
    expect(JSON.stringify(stored)).not.toContain(cookie!)
    expect(
      (await prisma.adminUser.findUnique({ where: { id: admins.owner.id } }))!.lastLoginAt,
    ).not.toBeNull()
    expect(await lastAudit('login_succeeded')).toMatchObject({
      adminUserId: admins.owner.id,
      result: 'success',
    })
  })

  it('normaliza o e-mail digitado (maiúsculas e espaços)', async () => {
    expect((await login(app, '  OWNER@Teste.Local ', PASSWORDS.owner)).res.statusCode).toBe(200)
  })

  it('senha incorreta, usuário inexistente e usuário desativado recebem a MESMA resposta', async () => {
    await prisma.adminUser.update({ where: { id: admins.viewer.id }, data: { status: 'disabled' } })
    const cases = [
      ['owner@teste.local', 'senha-errada-123'],
      ['ninguem@teste.local', 'qualquer-senha-123'],
      ['viewer@teste.local', PASSWORDS.viewer], // desativado, senha CORRETA
    ] as const
    const bodies = []
    for (const [email, password] of cases) {
      const { res, cookie } = await login(app, email, password)
      expect(res.statusCode, email).toBe(401)
      expect(cookie).toBeUndefined()
      const { requestId: _r, ...error } = res.json().error
      bodies.push(error)
    }
    expect(bodies[0]).toEqual({
      code: 'INVALID_CREDENTIALS',
      message: 'E-mail ou senha incorretos',
    })
    expect(bodies[1]).toEqual(bodies[0])
    expect(bodies[2]).toEqual(bodies[0])

    const reasons = (
      await prisma.adminAuditLog.findMany({
        where: { event: 'login_failed' },
        orderBy: { createdAt: 'asc' },
      })
    ).map((a) => (a.metadata as { reason: string }).reason)
    expect(reasons).toEqual(['wrong_password', 'unknown_account', 'account_disabled'])
    expect(await prisma.adminSession.count()).toBe(0)
  })

  it('rejeita corpo inválido ou com campos extras (ex.: tentar enviar papel)', async () => {
    for (const payload of [
      { email: 'owner@teste.local' },
      { email: 'x', password: 'y' },
      { email: 'owner@teste.local', password: PASSWORDS.owner, role: 'OWNER' },
    ]) {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/admin/auth/login',
        headers: { origin: ADMIN_ORIGIN },
        payload,
      })
      expect(res.statusCode).toBe(400)
    }
  })

  it('novo login revoga a sessão anterior trazida no cookie (fixação de sessão)', async () => {
    const first = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    const res = await app.inject({
      method: 'POST',
      url: '/v1/admin/auth/login',
      headers: { origin: ADMIN_ORIGIN },
      cookies: { [COOKIE]: first.cookie },
      payload: { email: 'owner@teste.local', password: PASSWORDS.owner },
    })
    expect(res.statusCode).toBe(200)
    expect(sessionCookie(res)).not.toBe(first.cookie)
    expect((await authed(app, first, 'GET', '/v1/admin/auth/session')).statusCode).toBe(401)
    expect(
      (await prisma.adminSession.findFirst({ where: { tokenHash: sha256Hex(first.cookie) } }))!
        .revokedReason,
    ).toBe('rotated_on_login')
  })
})

describe('bloqueio por tentativas abusivas', () => {
  it(`após ${THROTTLE_POLICY.maxFailures} falhas bloqueia a conta — até com a senha correta`, async () => {
    for (let i = 0; i < THROTTLE_POLICY.maxFailures; i++) {
      expect((await login(app, 'owner@teste.local', `errada-${i}-xxxxxxxx`)).res.statusCode).toBe(
        401,
      )
    }
    const blocked = await login(app, 'owner@teste.local', PASSWORDS.owner)
    expect(blocked.res.statusCode).toBe(429)
    expect(blocked.res.json().error.code).toBe('TOO_MANY_ATTEMPTS')
    expect(blocked.cookie).toBeUndefined()
    expect(await lastAudit('login_locked')).not.toBeNull()
  })

  it('e-mail inexistente é bloqueado do mesmo jeito (sem enumeração)', async () => {
    for (let i = 0; i < THROTTLE_POLICY.maxFailures; i++)
      await login(app, 'fantasma@teste.local', `errada-${i}-xxxxxxxx`)
    expect((await login(app, 'fantasma@teste.local', 'qualquer')).res.statusCode).toBe(429)
  })

  it('bloqueio expira, é progressivo e o sucesso zera as falhas', async () => {
    const key = throttleKey('owner@teste.local')
    for (let i = 0; i < THROTTLE_POLICY.maxFailures; i++)
      await login(app, 'owner@teste.local', `errada-${i}-xxxxxxxx`)
    const t1 = await prisma.adminLoginThrottle.findUniqueOrThrow({ where: { keyHash: key } })
    expect(t1.lockCount).toBe(1)
    const firstLock = t1.lockedUntil!.getTime() - t1.windowStartedAt.getTime()

    // Simula o fim do bloqueio (somente no banco de teste).
    await prisma.adminLoginThrottle.update({
      where: { keyHash: key },
      data: { lockedUntil: new Date(Date.now() - 1000) },
    })
    for (let i = 0; i < THROTTLE_POLICY.maxFailures; i++)
      await login(app, 'owner@teste.local', `errada2-${i}-xxxxxxxx`)
    const t2 = await prisma.adminLoginThrottle.findUniqueOrThrow({ where: { keyHash: key } })
    expect(t2.lockCount).toBe(2)
    expect(t2.lockedUntil!.getTime() - t2.windowStartedAt.getTime()).toBeGreaterThan(
      firstLock * 1.9,
    )

    await prisma.adminLoginThrottle.update({
      where: { keyHash: key },
      data: { lockedUntil: new Date(Date.now() - 1000) },
    })
    expect((await login(app, 'owner@teste.local', PASSWORDS.owner)).res.statusCode).toBe(200)
    expect(await prisma.adminLoginThrottle.count({ where: { keyHash: key } })).toBe(0)
  })

  it('limite por IP na rota de login', async () => {
    const limited = await testApp(db, { ADMIN_LOGIN_RATE_LIMIT_PER_MINUTE: '3' })
    const codes = []
    for (let i = 0; i < 4; i++) {
      const r = await limited.inject({
        method: 'POST',
        url: '/v1/admin/auth/login',
        headers: { origin: ADMIN_ORIGIN },
        payload: { email: `ip${i}@teste.local`, password: 'x' },
      })
      codes.push(r.statusCode)
    }
    expect(codes).toEqual([401, 401, 401, 429])
    await limited.close()
  })
})

describe('validação de sessão', () => {
  it('sessão válida retorna administrador, papel e permissões', async () => {
    const a = await loginOk(app, 'manager@teste.local', PASSWORDS.manager)
    const res = await authed(app, a, 'GET', '/v1/admin/auth/session')
    expect(res.statusCode).toBe(200)
    expect(res.json().data.admin).toMatchObject({ name: 'Manager Teste', role: 'MANAGER' })
    expect(res.json().data.csrfToken).toBe(a.csrf)
  })

  it('requisição sem cookie → 401', async () => {
    for (const url of [
      '/v1/admin/auth/session',
      '/v1/admin/catalog/summary',
      '/v1/admin/admins',
      '/v1/admin/auth/sessions',
    ]) {
      const res = await app.inject({ method: 'GET', url })
      expect(res.statusCode, url).toBe(401)
      expect(res.json().error.code).toBe('UNAUTHORIZED')
    }
  })

  it('cookie adulterado, malformado ou inventado → 401 e cookie limpo', async () => {
    const a = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    const flip = a.cookie.slice(0, -1) + (a.cookie.endsWith('A') ? 'B' : 'A')
    for (const value of [flip, 'abc', a.cookie + 'x', 'A'.repeat(43), '../../etc/passwd']) {
      const res = await app.inject({
        method: 'GET',
        url: '/v1/admin/auth/session',
        cookies: { [COOKIE]: value },
      })
      expect(res.statusCode, value).toBe(401)
      expect(res.cookies.find((c) => c.name === COOKIE)?.value).toBe('')
    }
  })

  it('expiração por inatividade → 401 SESSION_EXPIRED e sessão revogada', async () => {
    const a = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    await prisma.adminSession.updateMany({ data: { idleExpiresAt: new Date(Date.now() - 1000) } })
    const res = await authed(app, a, 'GET', '/v1/admin/auth/session')
    expect(res.statusCode).toBe(401)
    expect(res.json().error.code).toBe('SESSION_EXPIRED')
    expect((await prisma.adminSession.findFirstOrThrow()).revokedReason).toBe('expired_idle')
    expect((await authed(app, a, 'GET', '/v1/admin/auth/session')).json().error.code).toBe(
      'UNAUTHORIZED',
    )
  })

  it('expiração absoluta → 401 SESSION_EXPIRED, mesmo com atividade recente', async () => {
    const a = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    await prisma.$executeRaw`UPDATE admin_sessions SET created_at = now() - interval '13 hours',
      expires_at = now() - interval '1 second', idle_expires_at = now() - interval '1 second', last_activity_at = now()`
    const res = await authed(app, a, 'GET', '/v1/admin/auth/session')
    expect(res.json().error.code).toBe('SESSION_EXPIRED')
    expect((await prisma.adminSession.findFirstOrThrow()).revokedReason).toBe('expired_absolute')
  })

  it('atividade renova a inatividade sem ultrapassar a expiração absoluta', async () => {
    const a = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    const s0 = await prisma.adminSession.findFirstOrThrow()
    await prisma.$executeRaw`UPDATE admin_sessions SET last_activity_at = now() - interval '10 minutes',
      idle_expires_at = now() + interval '20 minutes'`
    await authed(app, a, 'GET', '/v1/admin/auth/session')
    const s1 = await prisma.adminSession.findFirstOrThrow()
    expect(s1.idleExpiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000)
    expect(s1.idleExpiresAt.getTime()).toBeLessThanOrEqual(s0.expiresAt.getTime())
  })

  it('administrador desativado perde a sessão imediatamente', async () => {
    const a = await loginOk(app, 'viewer@teste.local', PASSWORDS.viewer)
    await prisma.adminUser.update({ where: { id: admins.viewer.id }, data: { status: 'disabled' } })
    expect((await authed(app, a, 'GET', '/v1/admin/auth/session')).statusCode).toBe(401)
  })
})

describe('logout e revogação', () => {
  it('logout revoga a sessão; o mesmo cookie não pode ser reutilizado', async () => {
    const a = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    const out = await authed(app, a, 'POST', '/v1/admin/auth/logout')
    expect(out.statusCode).toBe(204)
    expect(out.cookies.find((c) => c.name === COOKIE)?.value).toBe('')
    expect((await authed(app, a, 'GET', '/v1/admin/auth/session')).statusCode).toBe(401)
    expect((await authed(app, a, 'POST', '/v1/admin/auth/logout')).statusCode).toBe(401)
    expect(await lastAudit('logout')).toMatchObject({ adminUserId: admins.owner.id })
  })

  it('sessão revogada no banco é recusada', async () => {
    const a = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    await prisma.adminSession.updateMany({
      data: { revokedAt: new Date(), revokedReason: 'teste' },
    })
    expect((await authed(app, a, 'GET', '/v1/admin/auth/session')).statusCode).toBe(401)
  })

  it('revogar as outras sessões mantém só a atual', async () => {
    const s1 = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    const s2 = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    expect((await authed(app, s1, 'GET', '/v1/admin/auth/sessions')).json().data).toHaveLength(2)
    const res = await authed(app, s1, 'POST', '/v1/admin/auth/sessions/revoke-others')
    expect(res.json().data.revoked).toBe(1)
    expect((await authed(app, s2, 'GET', '/v1/admin/auth/session')).statusCode).toBe(401)
    expect((await authed(app, s1, 'GET', '/v1/admin/auth/session')).statusCode).toBe(200)
    expect(await lastAudit('sessions_revoked')).not.toBeNull()
  })

  it('não é possível revogar sessão de outro administrador', async () => {
    const owner = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    await loginOk(app, 'viewer@teste.local', PASSWORDS.viewer)
    const viewerSession = await prisma.adminSession.findFirstOrThrow({
      where: { adminUserId: admins.viewer.id },
    })
    expect(
      (await authed(app, owner, 'DELETE', `/v1/admin/auth/sessions/${viewerSession.id}`))
        .statusCode,
    ).toBe(404)
    expect(
      (await prisma.adminSession.findUniqueOrThrow({ where: { id: viewerSession.id } })).revokedAt,
    ).toBeNull()
  })
})

describe('CSRF e origem', () => {
  it('requisição que altera estado sem token CSRF → 403', async () => {
    const a = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    for (const csrf of [null, 'token-errado', 'A'.repeat(43)]) {
      const res = await authed(app, a, 'POST', '/v1/admin/auth/logout', { csrf })
      expect(res.statusCode).toBe(403)
      expect(res.json().error.code).toBe('CSRF_REJECTED')
    }
    expect((await authed(app, a, 'GET', '/v1/admin/auth/session')).statusCode).toBe(200) // sessão intacta
    expect(await lastAudit('csrf_rejected')).toMatchObject({ result: 'denied' })
  })

  it('token CSRF de outra sessão não serve', async () => {
    const a = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    const b = await loginOk(app, 'manager@teste.local', PASSWORDS.manager)
    expect(
      (await authed(app, a, 'POST', '/v1/admin/auth/logout', { csrf: b.csrf })).statusCode,
    ).toBe(403)
  })

  it('origem ausente ou não autorizada → 403, mesmo com cookie e token válidos', async () => {
    const a = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    expect(
      (await authed(app, a, 'POST', '/v1/admin/auth/logout', { origin: null })).statusCode,
    ).toBe(403)
    expect(
      (await authed(app, a, 'POST', '/v1/admin/auth/logout', { origin: EVIL_ORIGIN })).statusCode,
    ).toBe(403)
    expect(
      (await authed(app, a, 'POST', '/v1/admin/auth/logout', { origin: 'http://localhost:3000' }))
        .statusCode,
    ).toBe(403)
  })

  it('Referer da origem autorizada é aceito na falta de Origin', async () => {
    const a = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    const res = await app.inject({
      method: 'POST',
      url: '/v1/admin/auth/logout',
      headers: { referer: `${ADMIN_ORIGIN}/painel`, 'x-csrf-token': a.csrf },
      cookies: { [COOKIE]: a.cookie },
    })
    expect(res.statusCode).toBe(204)
  })

  it('login a partir de origem maliciosa é recusado antes de verificar credenciais', async () => {
    const { res } = await login(app, 'owner@teste.local', PASSWORDS.owner, EVIL_ORIGIN)
    expect(res.statusCode).toBe(403)
    expect(await prisma.adminSession.count()).toBe(0)
    expect(await prisma.adminAuditLog.count({ where: { event: 'login_failed' } })).toBe(0)
  })
})

describe('CORS', () => {
  const preflight = (origin: string) =>
    app.inject({
      method: 'OPTIONS',
      url: '/v1/admin/auth/login',
      headers: {
        origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-csrf-token',
      },
    })

  it('origem não autorizada não recebe permissão CORS', async () => {
    const res = await preflight(EVIL_ORIGIN)
    // Sem Access-Control-Allow-Origin o navegador bloqueia a leitura da resposta.
    // (@fastify/cors envia Allow-Credentials mesmo assim; sozinho não concede acesso.)
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('origem do admin recebe CORS explícito com credenciais (nunca curinga)', async () => {
    const res = await preflight(ADMIN_ORIGIN)
    expect(res.headers['access-control-allow-origin']).toBe(ADMIN_ORIGIN)
    expect(res.headers['access-control-allow-credentials']).toBe('true')
    expect(String(res.headers['access-control-allow-headers'])).toContain('x-csrf-token')
  })
})

describe('autorização por papel (RBAC no servidor)', () => {
  it('OWNER acessa resumo do catálogo e lista de administradores', async () => {
    const a = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    expect((await authed(app, a, 'GET', '/v1/admin/catalog/summary')).statusCode).toBe(200)
    const list = await authed(app, a, 'GET', '/v1/admin/admins')
    expect(list.statusCode).toBe(200)
    expect(list.json().data).toHaveLength(3)
    expect(list.body).not.toMatch(/passwordHash|password_hash|\$argon2/)
  })

  it('MANAGER acessa o catálogo, mas não administra administradores', async () => {
    const a = await loginOk(app, 'manager@teste.local', PASSWORDS.manager)
    expect((await authed(app, a, 'GET', '/v1/admin/catalog/summary')).statusCode).toBe(200)
    const res = await authed(app, a, 'GET', '/v1/admin/admins')
    expect(res.statusCode).toBe(403)
    expect(res.json().error.code).toBe('FORBIDDEN')
    expect(await lastAudit('access_denied')).toMatchObject({
      adminUserId: admins.manager.id,
      result: 'denied',
    })
  })

  it('VIEWER só lê o permitido', async () => {
    const a = await loginOk(app, 'viewer@teste.local', PASSWORDS.viewer)
    expect((await authed(app, a, 'GET', '/v1/admin/catalog/summary')).statusCode).toBe(200)
    expect((await authed(app, a, 'GET', '/v1/admin/admins')).statusCode).toBe(403)
    expect(
      (
        await authed(app, a, 'PATCH', `/v1/admin/admins/${admins.manager.id}`, {
          payload: { role: 'VIEWER' },
        })
      ).statusCode,
    ).toBe(403)
  })

  it('o papel vem do banco: cabeçalhos ou corpo do cliente são ignorados', async () => {
    const a = await loginOk(app, 'viewer@teste.local', PASSWORDS.viewer)
    const res = await app.inject({
      method: 'GET',
      url: '/v1/admin/admins',
      headers: { 'x-role': 'OWNER', 'x-admin-role': 'OWNER' },
      cookies: { [COOKIE]: a.cookie },
    })
    expect(res.statusCode).toBe(403)
  })
})

describe('escalada de privilégios e último OWNER', () => {
  it('ninguém altera o próprio papel ou status', async () => {
    const owner = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    const res = await authed(app, owner, 'PATCH', `/v1/admin/admins/${admins.owner.id}`, {
      payload: { status: 'disabled' },
    })
    expect(res.statusCode).toBe(403)
    const viewer = await loginOk(app, 'viewer@teste.local', PASSWORDS.viewer)
    expect(
      (
        await authed(app, viewer, 'PATCH', `/v1/admin/admins/${admins.viewer.id}`, {
          payload: { role: 'MANAGER' },
        })
      ).statusCode,
    ).toBe(403)
    expect(
      (await prisma.adminUser.findUniqueOrThrow({ where: { id: admins.viewer.id } })).role,
    ).toBe('VIEWER')
  })

  it('OWNER não pode ser atribuído pela API', async () => {
    const owner = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    const res = await authed(app, owner, 'PATCH', `/v1/admin/admins/${admins.manager.id}`, {
      payload: { role: 'OWNER' },
    })
    expect(res.statusCode).toBe(400)
    expect(
      (await prisma.adminUser.findUniqueOrThrow({ where: { id: admins.manager.id } })).role,
    ).toBe('MANAGER')
  })

  it('OWNER altera papel de outro admin; as sessões do alvo são revogadas e auditadas', async () => {
    const owner = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    const manager = await loginOk(app, 'manager@teste.local', PASSWORDS.manager)
    const res = await authed(app, owner, 'PATCH', `/v1/admin/admins/${admins.manager.id}`, {
      payload: { role: 'VIEWER' },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().data.role).toBe('VIEWER')
    expect((await authed(app, manager, 'GET', '/v1/admin/auth/session')).statusCode).toBe(401)
    expect(await lastAudit('admin_role_changed')).toMatchObject({
      adminUserId: admins.owner.id,
      metadata: { targetId: admins.manager.id, from: 'MANAGER', to: 'VIEWER' },
    })
  })

  it('o banco impede ficar sem OWNER ativo (trigger), mesmo por SQL direto', async () => {
    await expect(
      prisma.adminUser.update({ where: { id: admins.owner.id }, data: { status: 'disabled' } }),
    ).rejects.toThrow(/OWNER ativo/)
    await expect(
      prisma.adminUser.update({ where: { id: admins.owner.id }, data: { role: 'MANAGER' } }),
    ).rejects.toThrow(/OWNER ativo/)
    expect(
      (await prisma.adminUser.findUniqueOrThrow({ where: { id: admins.owner.id } })).status,
    ).toBe('active')
  })

  it('com dois OWNERs, um pode rebaixar o outro; o último não pode ser removido', async () => {
    const { hashPassword } = await import('../../src/modules/auth/crypto.js')
    const second = await prisma.adminUser.create({
      data: {
        name: 'Owner 2',
        email: 'owner2@teste.local',
        role: 'OWNER',
        passwordHash: await hashPassword(PASSWORDS.owner),
      },
    })
    const owner = await loginOk(app, 'owner@teste.local', PASSWORDS.owner)
    expect(
      (
        await authed(app, owner, 'PATCH', `/v1/admin/admins/${second.id}`, {
          payload: { role: 'MANAGER' },
        })
      ).statusCode,
    ).toBe(200)

    const { updateAdmin } = await import('../../src/modules/auth/admins.js')
    await expect(
      updateAdmin(prisma, admins.manager.id, admins.owner.id, { status: 'disabled' }),
    ).rejects.toMatchObject({
      code: 'LAST_OWNER',
      statusCode: 409,
    })
  })
})

describe('dados sensíveis', () => {
  it('respostas e logs não contêm senha, cookie, token CSRF nem hash', async () => {
    const lines: string[] = []
    const logged = await testApp(db, {}, { write: (l) => void lines.push(l) })
    const ok = await login(logged, 'owner@teste.local', PASSWORDS.owner)
    const bad = await login(logged, 'owner@teste.local', 'Senha-Errada-Secreta-999')
    const me = await logged.inject({
      method: 'GET',
      url: '/v1/admin/auth/session',
      cookies: { [COOKIE]: ok.cookie! },
    })
    await logged.close()

    const responses = [ok.res.body, bad.res.body, me.body].join('\n')
    const logs = lines.join('\n')
    expect(logs.length).toBeGreaterThan(0)
    for (const secret of [PASSWORDS.owner, 'Senha-Errada-Secreta-999', ok.cookie!]) {
      expect(responses).not.toContain(secret)
      expect(logs).not.toContain(secret)
    }
    expect(logs).not.toContain(ok.csrf!)
    expect(responses).not.toMatch(/\$argon2|passwordHash|tokenHash/)

    const audits = JSON.stringify(await prisma.adminAuditLog.findMany())
    for (const secret of [PASSWORDS.owner, 'Senha-Errada-Secreta-999', ok.cookie!, ok.csrf!])
      expect(audits).not.toContain(secret)
    expect(audits).not.toContain('owner@teste.local') // e-mail tentado vira hash curto
  })

  it('auditoria é imutável', async () => {
    await login(app, 'owner@teste.local', PASSWORDS.owner)
    const row = await prisma.adminAuditLog.findFirstOrThrow()
    await expect(
      prisma.adminAuditLog.update({ where: { id: row.id }, data: { result: 'failure' } }),
    ).rejects.toThrow(/somente inserção/)
    await expect(prisma.adminAuditLog.delete({ where: { id: row.id } })).rejects.toThrow(
      /somente inserção/,
    )
  })
})

describe('catálogo público sem regressão', () => {
  it('continua acessível sem autenticação e ignora cookies', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/store/products' })).statusCode).toBe(200)
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/v1/store/collections',
          cookies: { [COOKIE]: 'lixo' },
        })
      ).statusCode,
    ).toBe(200)
    expect(
      (await app.inject({ method: 'GET', url: '/v1/store/products' })).headers['cache-control'],
    ).toContain('public')
  })
})
