import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { openTestDb, testDatabaseUrl } from './test-db.js'

const apiDir = fileURLToPath(new URL('../../', import.meta.url))

/**
 * Aplica as migrations versionadas no banco de teste com `prisma migrate deploy`
 * (nunca `db push`) e confirma que foram registradas.
 */
export default async function setup() {
  const url = testDatabaseUrl()

  if (process.env.INTEGRATION_SKIP_MIGRATE === '1') {
    console.warn('[integração] INTEGRATION_SKIP_MIGRATE=1: migrations aplicadas externamente.')
  } else {
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiDir,
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'inherit',
      shell: process.platform === 'win32',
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
