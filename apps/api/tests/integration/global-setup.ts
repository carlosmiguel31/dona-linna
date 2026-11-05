import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openTestDb, testDatabaseUrl } from './test-db.js'

const apiDir = fileURLToPath(new URL('../../', import.meta.url))

/**
 * Caminho do CLI do Prisma (campo "bin"), executado com o próprio Node — sem shell.
 * Evita o DEP0190 do Node 24 (argumentos + shell: true) e funciona em Windows e Linux.
 */
function prismaCli(): string {
  const pkgPath = createRequire(join(apiDir, 'package.json')).resolve('prisma/package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { bin: string | Record<string, string> }
  const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin.prisma!
  return join(dirname(pkgPath), bin)
}

/**
 * Aplica as migrations versionadas no banco de teste com `prisma migrate deploy`
 * (nunca `db push`) e confirma que foram registradas.
 */
export default async function setup() {
  const url = testDatabaseUrl()

  if (process.env.INTEGRATION_SKIP_MIGRATE === '1') {
    console.warn('[integração] INTEGRATION_SKIP_MIGRATE=1: migrations aplicadas externamente.')
  } else {
    execFileSync(process.execPath, [prismaCli(), 'migrate', 'deploy'], {
      cwd: apiDir,
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'inherit',
    })
  }

  const db = openTestDb()
  try {
    const rows = await db.prisma.$queryRaw<{ migration_name: string }[]>`
      SELECT migration_name FROM _prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
      ORDER BY migration_name
    `
    if (!rows.some((r) => r.migration_name.endsWith('_catalog_inventory'))) {
      throw new Error('Migration de catálogo não aplicada no banco de teste')
    }
    console.warn(
      `[integração] migrations aplicadas: ${rows.map((r) => r.migration_name).join(', ')}`,
    )
  } finally {
    await db.close()
  }
}
