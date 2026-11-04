import { defineConfig } from 'prisma/config'

/**
 * Prisma 7: a URL do banco sai do schema e fica aqui.
 * `prisma generate` não precisa de banco; migrate/studio precisam de DATABASE_URL
 * (carregada do arquivo apps/api/.env, que não é versionado).
 */
try {
  process.loadEnvFile('.env')
} catch {
  // Sem .env local: usa as variáveis já presentes no ambiente.
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? '' },
})
