import type { NextConfig } from 'next'
import { readImageConfig } from './src/lib/image-config'
import { readSiteConfig } from './src/lib/site'

const images = readImageConfig()
const site = readSiteConfig()

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
]

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@dona-linna/shared'],
  // Prefixos das fotos otimizáveis, também conhecidos pelo navegador (componentes cliente).
  env: {
    NEXT_PUBLIC_IMAGE_PREFIXES: images.prefixes.join(','),
    // Endereço da API usado PELO NAVEGADOR (cotação da sacola). Em produção, defina
    // NEXT_PUBLIC_API_URL com o endereço público https da API; sem ele, usa API_URL.
    NEXT_PUBLIC_API_URL: (
      process.env.NEXT_PUBLIC_API_URL ||
      process.env.API_URL ||
      'http://127.0.0.1:3333'
    ).replace(/\/+$/, ''),
  },
  images: {
    remotePatterns: images.prefixes.map((p) => new URL(`${p}**`)),
    dangerouslyAllowLocalIP: images.allowLocalIP,
    // Fotos verticais 9:16; larguras para cards (2 colunas no celular) e página da bolsa.
    deviceSizes: [390, 640, 828, 1080, 1280, 1600],
    imageSizes: [96, 160, 256],
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 60 * 60 * 24 * 30, // chaves das fotos são únicas e imutáveis
  },
  async headers() {
    // Política de indexação também por cabeçalho (vale para HTML, imagens e JSON):
    // sem SITE_INDEXING=true e URL https definitiva, nada é indexado.
    const robots = site.indexing ? [] : [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]
    return [{ source: '/:path*', headers: [...securityHeaders, ...robots] }]
  },
}

export default nextConfig
