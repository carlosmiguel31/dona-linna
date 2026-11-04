import { defineConfig } from 'vitest/config'

// Testes unitários: não precisam de banco. Integração: vitest.integration.config.ts
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/integration/**', 'node_modules/**'],
  },
})
