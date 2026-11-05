/** Descrição para buscadores/redes: SEO > descrição curta > descrição, em uma linha, até 160. */
export function metaDescription(p: {
  seoDescription: string | null
  shortDescription?: string | null
  description: string | null
}): string | undefined {
  const text = p.seoDescription ?? p.shortDescription ?? p.description
  if (!text) return undefined
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > 160 ? `${flat.slice(0, 157).trimEnd()}…` : flat
}
