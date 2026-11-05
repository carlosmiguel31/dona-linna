import { afterAll, describe, expect, it } from 'vitest'
import { openTestDb } from './test-db.js'

/**
 * Regressão: o adapter pg do Prisma 7 descarta o fuso de timestamptz. A conexão
 * precisa estar em UTC (lib/database.ts), senão now() do banco é lido com o
 * deslocamento do fuso do servidor (3 h em America/Sao_Paulo).
 */
const db = openTestDb()
afterAll(() => db.close())

describe('fuso horário da conexão', () => {
  it('a sessão do banco usa UTC', async () => {
    const [r] = await db.prisma.$queryRaw<
      { tz: string }[]
    >`SELECT current_setting('TimeZone') AS tz`
    expect(r!.tz).toBe('UTC')
  })

  it('now() do banco é lido igual ao relógio da aplicação', async () => {
    const [r] = await db.prisma.$queryRaw<{ now: Date }[]>`SELECT now() AS now`
    expect(Math.abs(r!.now.getTime() - Date.now())).toBeLessThan(5_000)
  })
})
