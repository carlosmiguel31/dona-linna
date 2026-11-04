import { defineConfig } from 'vitest/config'

/**
 * Testes de integração com PostgreSQL REAL.
 * Requer TEST_DATABASE_URL apontando para um banco cujo nome termina em "_test"
 * (proteção contra rodar em banco de desenvolvimento ou produção).
 * Uso: pnpm --filter @dona-linna/api test:integration   (ver docs/LOCAL_DATABASE.md)
 */
export default defineConfig({
  test: {
    include: ['tests/integration/**/*.test.ts'],
    globalSetup: ['tests/integration/global-setup.ts'],
    // Um único banco compartilhado: arquivos rodam em sequência.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
})
