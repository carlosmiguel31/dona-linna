import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../generated/prisma/client.js'

/** Contrato mínimo que as rotas usam; permite testar sem banco real. */
export type Database = {
  ping(): Promise<void>
  close(): Promise<void>
}

export function createDatabase(databaseUrl: string): Database & { prisma: PrismaClient } {
  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    // Evita que o readiness check fique pendurado se o banco estiver fora.
    connectionTimeoutMillis: 3_000,
  })
  const prisma = new PrismaClient({ adapter })

  return {
    prisma,
    async ping() {
      await prisma.$queryRaw`SELECT 1`
    },
    async close() {
      await prisma.$disconnect()
    },
  }
}
