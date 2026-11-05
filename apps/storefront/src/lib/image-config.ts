/**
 * Origens das fotos que a loja pode OTIMIZAR (redimensionar para cada tela) via next/image.
 *
 * IMAGE_REMOTE_PREFIXES: lista separada por vírgulas de prefixos de URL das fotos, por exemplo
 *   https://fotos.donalinna.com.br/          (domínio público do bucket R2, em produção)
 * Padrão: a própria API servindo /media (armazenamento local de desenvolvimento).
 *
 * Fotos de outras origens continuam aparecendo, só que sem otimização (tag <img> simples).
 * IP local (127.0.0.1, localhost) só é liberado quando um prefixo configurado é local — o
 * otimizador continua restrito aos prefixos listados (proteção contra SSRF).
 */
export type ImageConfig = { prefixes: string[]; allowLocalIP: boolean }

const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/

export function readImageConfig(
  env: Record<string, string | undefined> = process.env,
): ImageConfig {
  const api = (env.API_URL ?? 'http://127.0.0.1:3333').replace(/\/+$/, '')
  const raw = env.IMAGE_REMOTE_PREFIXES?.trim() || `${api}/media/`
  const prefixes: string[] = []
  for (const item of raw.split(',')) {
    const value = item.trim()
    if (!value) continue
    try {
      const u = new URL(value)
      if (u.protocol !== 'https:' && u.protocol !== 'http:') continue
      prefixes.push(`${u.origin}${u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`}`)
    } catch {
      // prefixo inválido: ignorado (as fotos dele aparecem sem otimização)
    }
  }
  const allowLocalIP = prefixes.some((p) => LOCAL.test(new URL(p).hostname))
  return { prefixes, allowLocalIP }
}

/** true se a URL pode passar pelo otimizador de imagens. */
export function isOptimizable(url: string, prefixes: string[]): boolean {
  return prefixes.some((p) => url.startsWith(p))
}
