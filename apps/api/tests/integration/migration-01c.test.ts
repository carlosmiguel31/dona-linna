import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { testDatabaseUrl } from './test-db.js'

/**
 * Atomicidade da migration 20261105120000_catalog_admin (Rodada 01.C).
 *
 * Cada caso cria um SCHEMA temporário dentro do banco *_test (nunca outro banco), aplica as
 * migrations como o `prisma migrate deploy` nativo faz — o arquivo inteiro numa única mensagem
 * do protocolo simples, ou seja, uma transação implícita — e apaga o schema no fim.
 */
const MIGRATIONS = new URL('../../prisma/migrations/', import.meta.url)
const read = (name: string) => readFileSync(new URL(`${name}/migration.sql`, MIGRATIONS), 'utf8')
const BEFORE = ['20261104193000_catalog_inventory', '20261104210000_admin_auth'].map(read)
const TARGET = read('20261105120000_catalog_admin')

let client: pg.Client
const schemas: string[] = []

beforeAll(async () => {
  client = new pg.Client({ connectionString: testDatabaseUrl() })
  await client.connect()
})

afterAll(async () => {
  for (const s of schemas) await client.query(`DROP SCHEMA IF EXISTS "${s}" CASCADE`)
  await client.end()
})

/** Schema isolado com as migrations anteriores aplicadas. */
async function labSchema(): Promise<string> {
  const name = `lab_mig_${randomBytes(4).toString('hex')}`
  schemas.push(name)
  await client.query(`CREATE SCHEMA "${name}"`)
  await client.query(`SET search_path TO "${name}"`)
  for (const sql of BEFORE) await client.query(sql)
  return name
}

/** Envia o script inteiro de uma vez (sem parâmetros → protocolo simples). */
const apply = (sql: string) => client.query(sql)

async function snapshot(schema: string) {
  const r = await client.query<{ k: string }>(
    `SELECT 'col:' || table_name || '.' || column_name AS k FROM information_schema.columns WHERE table_schema = $1
     UNION ALL SELECT 'enum:' || t.typname || '.' || e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
       JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = $1
     UNION ALL SELECT 'con:' || conname FROM pg_constraint WHERE connamespace = $1::regnamespace
     UNION ALL SELECT 'idx:' || indexname FROM pg_indexes WHERE schemaname = $1
     ORDER BY 1`,
    [schema],
  )
  return r.rows.map((x) => x.k)
}

async function seedDuplicateVariants() {
  await client.query(`
    INSERT INTO products (id, slug, name, description, price_cents, updated_at)
    VALUES ('11111111-1111-4111-8111-111111111111', 'bolsa-teste-dup', 'Bolsa Teste Dup', 'Teste', 10000, now());
    INSERT INTO product_variants (id, product_id, sku, color, weight_g, height_mm, width_mm, length_mm, updated_at) VALUES
      (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'TST-DUP-1', 'Preto', 500, 100, 100, 100, now()),
      (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'TST-DUP-2', 'preto', 500, 100, 100, 100, now());`)
}

describe('migration 20261105120000_catalog_admin', () => {
  it('estrutura: pré-verificação antes de qualquer alteração e sem BEGIN/COMMIT explícitos', () => {
    const statements = TARGET.replace(/--.*$/gm, '').trim()
    expect(statements.startsWith('DO $preflight$')).toBe(true)
    expect(TARGET).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
    // Valores novos de enum não podem ser usados na mesma transação em que são criados.
    expect(TARGET).not.toMatch(/'archived'::|::"CollectionStatus"|::"AdminAuditEvent"/)
  })

  it('banco sem conflitos: aplica tudo; reaplicar não muda nada (idempotente)', async () => {
    const s = await labSchema()
    await apply(TARGET)
    const after = await snapshot(s)
    expect(after).toEqual(
      expect.arrayContaining([
        'col:products.short_description',
        'col:inventory_movements.idempotency_key',
        'enum:CollectionStatus.archived',
        'enum:AdminAuditEvent.inventory_movement_recorded',
        'idx:product_variants_identity_idx',
        'con:product_images_storage_key_format_chk',
      ]),
    )
    await apply(TARGET)
    expect(await snapshot(s)).toEqual(after)
    // Após o commit, os novos valores de enum já podem ser usados.
    await client.query(`SELECT 'archived'::"CollectionStatus"`)
  })

  it('variações duplicadas: falha com mensagem clara e NADA é alterado', async () => {
    const s = await labSchema()
    await seedDuplicateVariants()
    const before = await snapshot(s)
    await expect(apply(TARGET)).rejects.toThrow(
      /mesma cor e modelo na mesma bolsa: bolsa-teste-dup \[TST-DUP-1, TST-DUP-2\]/,
    )
    expect(await snapshot(s)).toEqual(before)
    // A conexão segue utilizável (o Prisma consegue registrar a falha em _prisma_migrations).
    expect((await client.query('SELECT 1 AS ok')).rows[0]).toEqual({ ok: 1 })

    // Recuperação documentada: corrigir o dado e aplicar de novo.
    await client.query(`UPDATE product_variants SET model = 'Média' WHERE sku = 'TST-DUP-2'`)
    await apply(TARGET)
    expect(await snapshot(s)).toContain('idx:product_variants_identity_idx')
  })

  it('foto com chave fora do formato: falha antes de alterar o schema', async () => {
    const s = await labSchema()
    await client.query(`
      INSERT INTO products (id, slug, name, description, price_cents, updated_at)
      VALUES ('22222222-2222-4222-8222-222222222222', 'bolsa-teste-foto', 'Bolsa Teste Foto', 'Teste', 100, now());
      INSERT INTO product_images (id, product_id, storage_key, alt)
      VALUES (gen_random_uuid(), '22222222-2222-4222-8222-222222222222', 'products/gisa/01.webp', 'Teste');`)
    const before = await snapshot(s)
    await expect(apply(TARGET)).rejects.toThrow(/chave de armazenamento fora do formato/)
    expect(await snapshot(s)).toEqual(before)
  })

  it('falha inesperada no meio do script desfaz também os ALTER TYPE ... ADD VALUE', async () => {
    const s = await labSchema()
    const before = await snapshot(s)
    const broken = TARGET.replace('-- AlterTable', 'SELECT 1/0;\n-- AlterTable')
    await expect(apply(broken)).rejects.toThrow(/division by zero/)
    expect(await snapshot(s)).toEqual(before)
  })

  it('estado parcial (ex.: execução interrompida fora de transação) é concluído ao reaplicar', async () => {
    const s = await labSchema()
    // Simula metade aplicada: enums e colunas, sem restrições nem índice.
    const half = TARGET.slice(0, TARGET.indexOf('-- CreateIndex'))
      .replace(/DO \$preflight\$[\s\S]*?\$preflight\$;/, '')
      .replace(/--.*$/gm, '')
    for (const stmt of half.split(';')) if (stmt.trim()) await client.query(stmt)
    await apply(TARGET)
    const clean = await labSchema()
    await apply(TARGET)
    const strip = (xs: string[]) => xs.sort()
    expect(strip(await snapshot(s))).toEqual(strip(await snapshot(clean)))
  })
})
