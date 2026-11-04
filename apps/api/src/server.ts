import { buildApp } from './app.js'
import { loadEnv } from './config/env.js'
import { createDatabase } from './lib/database.js'

const env = loadEnv()
const db = createDatabase(env.DATABASE_URL)
const app = await buildApp({ env, db })

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'encerrando API')
  try {
    await app.close()
    process.exit(0)
  } catch (err) {
    app.log.error({ err }, 'falha ao encerrar')
    process.exit(1)
  }
}
process.once('SIGINT', () => void shutdown('SIGINT'))
process.once('SIGTERM', () => void shutdown('SIGTERM'))

try {
  await app.listen({ host: env.HOST, port: env.PORT })
} catch (err) {
  app.log.error({ err }, 'falha ao iniciar API')
  process.exit(1)
}
