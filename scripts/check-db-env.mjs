// Verifica a coerência do ambiente de banco LOCAL antes de subir o Docker,
// aplicar migrations ou rodar testes de integração. NUNCA imprime senhas.
//
// Garante que Docker (infra/.env), Prisma/API (DATABASE_URL) e testes
// (TEST_DATABASE_URL) apontam para o MESMO PostgreSQL da Dona Linna, e que os
// bancos de desenvolvimento e de teste são distintos.
//
// Uso: pnpm db:check-env   (executado automaticamente por db:up, db:migrate:deploy,
//      db:status e test:integration)
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const files = { infra: join(root, 'infra/.env'), api: join(root, 'apps/api/.env') }
const PLACEHOLDER = 'TROQUE_ESTA_SENHA'
const LOOPBACK = new Set(['127.0.0.1', 'localhost'])

const errors = []
const ok = []

function parseEnv(path) {
  const out = {}
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const i = line.indexOf('=')
    if (i === -1) continue
    out[line.slice(0, i).trim()] = line
      .slice(i + 1)
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2')
  }
  return out
}

function parseUrl(name, value) {
  if (!value) {
    errors.push(`${name} não definida em apps/api/.env`)
    return null
  }
  try {
    const u = new URL(value)
    return {
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      host: u.hostname,
      port: u.port ? Number(u.port) : 5432,
      db: u.pathname.replace(/^\//, ''),
    }
  } catch {
    errors.push(`${name} não é uma URL válida`)
    return null
  }
}

for (const [k, p] of Object.entries(files)) {
  if (!existsSync(p))
    errors.push(
      `arquivo ausente: ${k === 'infra' ? 'infra/.env' : 'apps/api/.env'} (copie do .env.example)`,
    )
}

if (errors.length === 0) {
  const infra = parseEnv(files.infra)
  const api = parseEnv(files.api)
  const port = Number(infra.POSTGRES_PORT || 5433)
  const user = infra.POSTGRES_USER || 'donalinna'
  const devDbName = infra.POSTGRES_DB || 'donalinna_dev'
  const password = infra.POSTGRES_PASSWORD || ''

  if (!password) errors.push('POSTGRES_PASSWORD vazia em infra/.env')
  else if (password === PLACEHOLDER)
    errors.push(
      'POSTGRES_PASSWORD ainda é o valor de exemplo; defina uma senha própria (docs/LOCAL_DATABASE.md §2)',
    )

  const dev = parseUrl('DATABASE_URL', api.DATABASE_URL)
  const test = parseUrl('TEST_DATABASE_URL', api.TEST_DATABASE_URL)

  for (const [name, c] of [
    ['DATABASE_URL', dev],
    ['TEST_DATABASE_URL', test],
  ]) {
    if (!c) continue
    if (!LOOPBACK.has(c.host))
      errors.push(`${name}: host "${c.host}" não é local (esperado 127.0.0.1)`)
    if (c.port !== port)
      errors.push(`${name}: porta ${c.port} diferente de POSTGRES_PORT=${port} (infra/.env)`)
    if (c.user !== user) errors.push(`${name}: usuário diferente de POSTGRES_USER (infra/.env)`)
    if (password && c.password !== password)
      errors.push(`${name}: senha diferente de POSTGRES_PASSWORD (infra/.env)`)
  }
  if (dev) {
    if (dev.db !== devDbName)
      errors.push(`DATABASE_URL: banco "${dev.db}" diferente de POSTGRES_DB="${devDbName}"`)
    if (dev.db.endsWith('_test')) errors.push('DATABASE_URL não pode apontar para um banco *_test')
  }
  if (test) {
    if (!test.db.endsWith('_test'))
      errors.push(`TEST_DATABASE_URL: banco "${test.db}" precisa terminar em _test`)
    if (dev && test.db === dev.db)
      errors.push('DATABASE_URL e TEST_DATABASE_URL apontam para o MESMO banco')
  }

  if (errors.length === 0) {
    ok.push(`PostgreSQL da Dona Linna: 127.0.0.1:${port} (container: 5432)`)
    ok.push(`usuário: ${user} · senha: definida e igual nos dois arquivos (não exibida)`)
    ok.push(`desenvolvimento: ${dev.db} · teste: ${test.db} (bancos distintos)`)
  }
}

if (errors.length > 0) {
  console.error(
    'Ambiente de banco INCOERENTE — nada foi executado:\n' +
      errors.map((e) => `  - ${e}`).join('\n'),
  )
  process.exit(1)
}
console.log('Ambiente de banco coerente:\n' + ok.map((l) => `  - ${l}`).join('\n'))
