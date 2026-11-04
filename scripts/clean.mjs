// Remove artefatos de build de forma multiplataforma (Windows/Linux/macOS).
import { rmSync } from 'node:fs'
import { join } from 'node:path'

const targets = [
  'apps/storefront/.next',
  'apps/admin/dist',
  'apps/api/dist',
  'apps/api/src/generated',
  'packages/shared/dist',
]

for (const target of targets) {
  rmSync(join(process.cwd(), target), { recursive: true, force: true })
  console.log(`removido: ${target}`)
}
