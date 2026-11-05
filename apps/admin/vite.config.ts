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

type ProxyLike = { on(event: 'error', cb: (err: Error, req: unknown, res: unknown) => void): void }
type ResLike = {
  headersSent?: boolean
  writeHead?: (status: number, headers: Record<string, string>) => void
  end?: (body?: string) => void
}

/**
 * API fora do ar (ex.: ainda iniciando no `pnpm dev`): responde 503 com JSON
 * explícito em vez de erro opaco, e registra UMA linha curta por surto.
 * Erro permanente continua visível: o painel desiste após ~30 s e mostra o aviso.
 */
export function handleProxyError(log: (msg: string) => void = console.warn) {
  let lastLog = 0
  return (err: Error & { code?: string }, _req: unknown, res: unknown) => {
    const now = Date.now()
    if (now - lastLog > 5000) {
      lastLog = now
      log(`[admin] API indisponível em ${apiTarget} (${err.code ?? err.message}) — aguardando…`)
    }
    const r = res as ResLike
    if (typeof r.writeHead !== 'function' || r.headersSent) return
    r.writeHead(503, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'retry-after': '2',
    })
    r.end?.(
      JSON.stringify({
        error: {
          code: 'API_UNAVAILABLE',
          message: 'O servidor ainda está iniciando ou indisponível. Tente novamente em instantes.',
        },
      }),
    )
  }
}

const proxy = {
  '/api': {
    target: apiTarget,
    changeOrigin: false, // preserva Host/Origin do navegador para a verificação de origem
    rewrite: (path: string) => path.replace(/^\/api/, ''),
    configure: (p: ProxyLike) => p.on('error', handleProxyError()),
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
