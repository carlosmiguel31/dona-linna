// Verificação SOMENTE LEITURA antes de aplicar a migration da Rodada 01.C.
// Não altera nada (transação READ ONLY) e nunca imprime senhas.
//
// Uso:  pnpm db:preflight:01c          (banco de desenvolvimento: DATABASE_URL)
//       pnpm db:preflight:01c -- test  (banco de teste: TEST_DATABASE_URL)
//
// Saída 0 = pode aplicar; 1 = há bloqueios (a migration recusaria SEM alterar nada).
import { createRequire } from 'node:module'
import { join } from 'node:path'

const root = process.cwd()
const target = process.argv.includes('test') ? 'TEST_DATABASE_URL' : 'DATABASE_URL'
try {
  process.loadEnvFile(join(root, 'apps/api/.env'))
} catch {
  // sem .env: usa o ambiente
}
const url = process.env[target]
if (!url) {
  console.error(`${target} não definida em apps/api/.env`)
  process.exit(2)
}
const pg = createRequire(join(root, 'apps/api/package.json'))('pg')
const MIGRATION = '20261105120000_catalog_admin'
const KEY_RE = '^products/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.webp$'

const client = new pg.Client({ connectionString: url })
let blockers = 0
try {
  await client.connect()
  await client.query('BEGIN READ ONLY')
  const {
    rows: [id],
  } = await client.query(
    `SELECT current_database() AS db, current_setting('server_version') AS version, inet_server_port() AS port`,
  )
  const u = new URL(url)
  console.log(`Banco: ${id.db} em ${u.hostname}:${u.port || 5432} · PostgreSQL ${id.version}`)
  if (!id.version.startsWith('17.')) console.log('  ⚠ esperado PostgreSQL 17.x')

  const { rows: hasTable } = await client.query(
    `SELECT to_regclass('_prisma_migrations') IS NOT NULL AS ok`,
  )
  if (hasTable[0].ok) {
    const { rows } = await client.query(
      `SELECT migration_name, finished_at IS NOT NULL AS done, rolled_back_at IS NOT NULL AS rolled_back
         FROM _prisma_migrations ORDER BY started_at`,
    )
    for (const r of rows)
      console.log(
        `  migration ${r.migration_name}: ${r.done ? 'aplicada' : r.rolled_back ? 'marcada como revertida' : 'FALHOU (pendente de resolve)'}`,
      )
    const mine = rows.filter((r) => r.migration_name === MIGRATION)
    if (mine.some((r) => r.done)) {
      console.log(`\n${MIGRATION} já está aplicada neste banco. Nada a verificar.`)
      process.exit(0)
    }
    if (mine.some((r) => !r.done && !r.rolled_back))
      console.log(`  ⚠ ${MIGRATION} consta como FALHA: veja docs/MIGRATION_01C.md (recuperação)`)
  } else {
    console.log('  ⚠ tabela _prisma_migrations não existe (banco sem migrations)')
  }

  const { rows: dups } = await client.query(
    `SELECT p.slug, string_agg(v.sku, ', ' ORDER BY v.sku) AS skus, min(v.color) AS color, min(coalesce(v.model, '')) AS model
       FROM product_variants v JOIN products p ON p.id = v.product_id
      GROUP BY v.product_id, p.slug, lower(v.color), lower(coalesce(v.model, ''))
     HAVING count(*) > 1 ORDER BY p.slug`,
  )
  if (dups.length) {
    blockers += dups.length
    console.log(`\n✖ ${dups.length} grupo(s) de variações com a mesma cor e modelo na mesma bolsa:`)
    for (const d of dups)
      console.log(`   - ${d.slug}: SKUs ${d.skus} (cor "${d.color}", modelo "${d.model}")`)
  } else console.log('✔ nenhuma variação repetida por cor e modelo')

  const { rows: keys } = await client.query(
    `SELECT i.id, p.slug, i.storage_key FROM product_images i JOIN products p ON p.id = i.product_id
      WHERE i.storage_key !~ $1 ORDER BY p.slug LIMIT 50`,
    [KEY_RE],
  )
  if (keys.length) {
    blockers += keys.length
    console.log(`\n✖ ${keys.length} foto(s) com chave fora do formato products/<uuid>.webp:`)
    for (const k of keys) console.log(`   - ${k.slug}: ${k.storage_key} (id ${k.id})`)
  } else console.log('✔ todas as chaves de foto no formato esperado')

  await client.query('ROLLBACK')
} catch (err) {
  console.error(`Falha na verificação: ${err.message}`)
  process.exit(2)
} finally {
  await client.end().catch(() => {})
}

if (blockers) {
  console.log(
    '\nA migration recusaria a aplicação SEM alterar nada. Corrija os itens acima (docs/MIGRATION_01C.md).',
  )
  process.exit(1)
}
console.log('\nPronto para aplicar: pnpm db:migrate:deploy')
