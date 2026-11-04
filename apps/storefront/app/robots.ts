import type { MetadataRoute } from 'next'
import { buildRobots, readSiteConfig } from '@/lib/site'

export const dynamic = 'force-static'

export default function robots(): MetadataRoute.Robots {
  return buildRobots(readSiteConfig())
}
