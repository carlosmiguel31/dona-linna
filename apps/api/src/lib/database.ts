import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../generated/prisma/client.js'

/** Contrato que as rotas usam. `ping` e `close` permitem testar health sem banco real. */
export type Database = {
  prisma: PrismaClient
  ping(): Promise<void>
  close(): Promise<void>
}

export function createDatabase(databaseUrl: string): Database {
  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    // Evita que o readiness check fique pendurado se o banco estiver fora.
    connectionTimeoutMillis: 3_000,
    // OBRIGATÓRIO: o adapter pg do Prisma 7 descarta o fuso dos valores timestamptz
    // lidos. Com a sessão em outro fuso (ex.: TZ=America/Sao_Paulo do container),
    // datas vindas de now() ficariam 3 h erradas — quebrando expiração de sessões,
    // bloqueios e reservas. Sessão em UTC = leitura e escrita corretas.
    options: '-c TimeZone=UTC',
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
