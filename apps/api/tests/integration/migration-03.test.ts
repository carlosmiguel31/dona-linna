import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { testDatabaseUrl } from './test-db.js'

/**
 * Migration 20261106120000_commercial_admin (Rodada 03): aditiva, atômica e reaplicável.
 * Roda em SCHEMA temporário dentro do banco *_test (apagado no fim), enviando cada arquivo
 * numa única mensagem — como o `prisma migrate deploy` nativo.
 */
const dir = new URL('../../prisma/migrations/', import.meta.url)
const read = (n: string) => readFileSync(new URL(`${n}/migration.sql`, dir), 'utf8')
const BEFORE = [
  '20261104193000_catalog_inventory',
  '20261104210000_admin_auth',
  '20261105120000_catalog_admin',
].map(read)
const TARGET = read('20261106120000_commercial_admin')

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

async function lab(upTo = BEFORE.length) {
  const name = `lab_m03_${randomBytes(4).toString('hex')}`
  schemas.push(name)
  await client.query(`CREATE SCHEMA "${name}"`)
  await client.query(`SET search_path TO "${name}"`)
  for (const sql of BEFORE.slice(0, upTo)) await client.query(sql)
  return name
}
async function snapshot(schema: string) {
  const r = await client.query<{ k: string }>(
    `SELECT 'tab:' || table_name || '.' || column_name AS k FROM information_schema.columns WHERE table_schema = $1
     UNION ALL SELECT 'enum:' || t.typname || '.' || e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
       JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = $1
     UNION ALL SELECT 'con:' || conname || ':' || pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = $1::regnamespace
     UNION ALL SELECT 'idx:' || indexname FROM pg_indexes WHERE schemaname = $1 ORDER BY 1`,
    [schema],
  )
  return r.rows.map((x) => x.k)
}

describe('migration 20261106120000_commercial_admin', () => {
  it('estrutura: pré-verificação primeiro e sem BEGIN/COMMIT explícitos', () => {
    expect(TARGET.replace(/--.*$/gm, '').trim().startsWith('DO $preflight$')).toBe(true)
    expect(TARGET).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im)
    expect(TARGET).not.toMatch(/\b(DROP TABLE|DROP COLUMN|TRUNCATE|DELETE FROM)\b/i) // somente aditiva
  })

  it('aplica; cria linhas-semente sem conteúdo inventado; reaplicar não muda nada', async () => {
    const s = await lab()
    await client.query(TARGET)
    const after = await snapshot(s)
    expect(after).toEqual(
      expect.arrayContaining([
        'tab:banners.cta_href',
        'tab:coupons.percent_off',
        'enum:AdminAuditEvent.banner_created',
      ]),
    )
    const pages = await client.query('SELECT key, status, body FROM content_pages ORDER BY key')
    expect(pages.rows).toHaveLength(6)
    expect(pages.rows.every((p) => p.status === 'draft' && p.body === '')).toBe(true)
    const st = await client.query(
      'SELECT public_store_name, public_email, public_address FROM store_settings',
    )
    expect(st.rows).toEqual([
      { public_store_name: 'Dona Linna', public_email: null, public_address: null },
    ])
    await client.query(TARGET)
    expect(await snapshot(s)).toEqual(after)
    expect((await client.query('SELECT count(*)::int AS n FROM content_pages')).rows[0].n).toBe(6)
  })

  it('sem a migration da 01.C: recusa com mensagem clara e não altera nada', async () => {
    const s = await lab(2)
    const before = await snapshot(s)
    await expect(client.query(TARGET)).rejects.toThrow(
      /20261105120000_catalog_admin.*não está aplicada/,
    )
    expect(await snapshot(s)).toEqual(before)
  })

  it('falha inesperada no meio desfaz tudo (inclusive ADD VALUE do enum de auditoria)', async () => {
    const s = await lab()
    const before = await snapshot(s)
    await expect(
      client.query(TARGET.replace('-- CreateTable', 'SELECT 1/0;\n-- CreateTable')),
    ).rejects.toThrow(/division by zero/)
    expect(await snapshot(s)).toEqual(before)
  })
})
