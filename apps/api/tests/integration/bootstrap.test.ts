import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createAdmin } from '../../src/modules/auth/admins.js'
import { verifyPassword } from '../../src/modules/auth/crypto.js'
import { openTestDb, resetData, testDatabaseUrl } from './test-db.js'

const db = openTestDb()
const prisma = db.prisma
const cli = fileURLToPath(new URL('../../src/cli/create-admin.ts', import.meta.url))
const apiDir = fileURLToPath(new URL('../../', import.meta.url))
const password = `Bootstrap-Teste-${Math.random().toString(36).slice(2)}`

beforeEach(() => resetData(db))
afterAll(() => db.close())

/** Executa o comando real (node + tsx), sem shell, enviando a senha pela entrada padrão. */
function runCli(args: string[], stdin: string, databaseUrl = testDatabaseUrl()) {
  return spawnSync(process.execPath, ['--import', 'tsx', cli, ...args], {
    cwd: apiDir,
    input: stdin,
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: databaseUrl },
    timeout: 60_000,
  })
}

describe('bootstrap do primeiro OWNER (serviço)', () => {
  it('o primeiro administrador precisa ser OWNER', async () => {
    await expect(
      createAdmin(prisma, { name: 'A', email: 'a@teste.local', password, role: 'VIEWER' }),
    ).rejects.toMatchObject({ statusCode: 409 })
    const owner = await createAdmin(prisma, {
      name: 'Dona',
      email: 'Dona@Teste.Local',
      password,
      role: 'OWNER',
    })
    expect(owner).toMatchObject({ email: 'dona@teste.local', role: 'OWNER', status: 'active' })
    const stored = await prisma.adminUser.findUniqueOrThrow({ where: { id: owner.id } })
    expect(stored.passwordHash).toMatch(/^\$argon2id\$/)
    expect(stored.passwordHash).not.toContain(password)
    expect(await verifyPassword(stored.passwordHash, password)).toBe(true)
  })

  it('depois do bootstrap não cria novos OWNERs', async () => {
    await createAdmin(prisma, { name: 'Dona', email: 'dona@teste.local', password, role: 'OWNER' })
    await expect(
      createAdmin(prisma, { name: 'Outra', email: 'outra@teste.local', password, role: 'OWNER' }),
    ).rejects.toMatchObject({ statusCode: 409 })
    expect(await prisma.adminUser.count({ where: { role: 'OWNER' } })).toBe(1)
  })

  it('e-mail duplicado (inclusive com maiúsculas) é recusado', async () => {
    await createAdmin(prisma, { name: 'Dona', email: 'dona@teste.local', password, role: 'OWNER' })
    await expect(
      createAdmin(prisma, { name: 'X', email: 'DONA@teste.local', password, role: 'VIEWER' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
    // O banco também exige o e-mail normalizado.
    await expect(
      prisma.$executeRaw`INSERT INTO admin_users (id, name, email, password_hash, role, updated_at)
        VALUES (gen_random_uuid(), 'X', 'Maiuscula@teste.local', '$argon2id$x', 'VIEWER', now())`,
    ).rejects.toThrow(/admin_users_email_normalized_chk/)
  })

  it('aplica a política de senha e o banco só aceita hash Argon2id', async () => {
    await expect(
      createAdmin(prisma, {
        name: 'Dona',
        email: 'dona@teste.local',
        password: 'curta',
        role: 'OWNER',
      }),
    ).rejects.toThrow()
    await expect(
      prisma.$executeRaw`INSERT INTO admin_users (id, name, email, password_hash, role, updated_at)
        VALUES (gen_random_uuid(), 'X', 'x@teste.local', 'senha-em-texto', 'OWNER', now())`,
    ).rejects.toThrow(/admin_users_password_argon2id_chk/)
  })
})

describe('comando pnpm admin:create (processo real)', () => {
  it('cria o OWNER lendo a senha da entrada padrão, sem exibi-la', async () => {
    const r = runCli(
      ['--name', 'Dona Linna Teste', '--email', 'owner-cli@teste.local', '--password-stdin'],
      `${password}\n`,
    )
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout).toContain('Bootstrap: criando o primeiro administrador (OWNER)')
    expect(r.stdout + r.stderr).not.toContain(password)
    expect(
      await prisma.adminUser.findUniqueOrThrow({ where: { email: 'owner-cli@teste.local' } }),
    ).toMatchObject({ role: 'OWNER' })
  }, 60_000)

  it('recusa criar um segundo OWNER pelo comando', async () => {
    await createAdmin(prisma, { name: 'Dona', email: 'dona@teste.local', password, role: 'OWNER' })
    const r = runCli(
      ['--name', 'X', '--email', 'x@teste.local', '--role', 'OWNER', '--password-stdin'],
      `${password}\n`,
    )
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/novos OWNERs não podem ser criados/)
    expect(await prisma.adminUser.count()).toBe(1)
  }, 60_000)

  it('recusa senha como argumento e não grava nada', async () => {
    const r = runCli(['--name', 'X', '--email', 'x@teste.local', '--password', password], '')
    expect(r.status).toBe(2)
    expect(r.stderr).toMatch(/não pode ser passada como argumento/)
    expect(await prisma.adminUser.count()).toBe(0)
  }, 60_000)

  it('falha de forma segura com banco inacessível (sem stack trace nem URL)', () => {
    const r = runCli(
      ['--name', 'X', '--email', 'x@teste.local', '--password-stdin'],
      `${password}\n`,
      'postgresql://u:senha-da-url@127.0.0.1:1/inexistente',
    )
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/Banco de dados inacessível/)
    expect(r.stderr).not.toMatch(/senha-da-url|at .*\.ts/)
  }, 60_000)
})
