import { createDatabase, type Database } from '../../src/lib/database.js'

// Carrega apps/api/.env (se existir) sem sobrescrever variáveis já definidas no ambiente.
if (!process.env.TEST_DATABASE_URL) {
  try {
    process.loadEnvFile(new URL('../../.env', import.meta.url))
  } catch {
    // sem .env: a variável precisa vir do ambiente
  }
}

/** Lê e valida TEST_DATABASE_URL. Só aceita bancos cujo nome termina em "_test". */
export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL não definida. Veja docs/LOCAL_DATABASE.md (ex.: ...@127.0.0.1:5433/donalinna_test).',
    )
  }
  const name = new URL(url).pathname.replace(/^\//, '')
  if (!name.endsWith('_test')) {
    throw new Error(`Recusado: o banco "${name}" não termina em "_test". Testes apagam dados.`)
  }
  return url
}

export function openTestDb(): Database {
  return createDatabase(testDatabaseUrl())
}

const TABLES = [
  'admin_audit_logs',
  'admin_sessions',
  'admin_login_throttles',
  'admin_users',
  'stock_reservations',
  'inventory_movements',
  'inventory',
  'collection_products',
  'collections',
  'product_images',
  'product_variants',
  'products',
]

/** Limpa os dados do banco de TESTE (confirma o nome do banco antes). */
export async function resetData(db: Database): Promise<void> {
  const [row] = await db.prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`
  if (!row?.db.endsWith('_test'))
    throw new Error(`Recusado: banco atual "${row?.db}" não é de teste`)
  await db.prisma.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(', ')} CASCADE`)
}
