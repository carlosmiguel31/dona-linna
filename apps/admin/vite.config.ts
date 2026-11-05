/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * Em desenvolvimento o painel fala com a API pelo proxy /api → 127.0.0.1:3333.
 * Para o navegador tudo é a MESMA origem (http://localhost:5173): o cookie de
 * sessão é primário (SameSite=Strict funciona) e não há CORS com credenciais.
 * Em produção, use o mesmo desenho com o proxy reverso (docs/SECURITY.md §Admin).
 */
const apiTarget = process.env.ADMIN_API_PROXY_TARGET ?? 'http://127.0.0.1:3333'
const proxy = {
  '/api': {
    target: apiTarget,
    changeOrigin: false, // preserva Host/Origin do navegador para a verificação de origem
    rewrite: (path: string) => path.replace(/^\/api/, ''),
  },
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { host: '127.0.0.1', proxy },
  preview: { host: '127.0.0.1', proxy },
  build: { sourcemap: false },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
  },
})
