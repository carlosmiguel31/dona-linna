import type { MetadataRoute } from 'next'
import { buildRobots, readSiteConfig } from '@/lib/site'

// Dinâmico: a política vem do ambiente em execução (não fica congelada no build).
export const dynamic = 'force-dynamic'

export default function robots(): MetadataRoute.Robots {
  return buildRobots(readSiteConfig())
}
