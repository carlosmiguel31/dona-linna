import type { PublicProductDetail } from '@dona-linna/shared'

/** JSON-LD schema.org/Product para a página da bolsa (SEO). */
export function productJsonLd(product: PublicProductDetail, siteUrl: string | null) {
  const url = siteUrl ? `${siteUrl}/bolsas/${product.slug}` : undefined
  const images = product.images.map((i) => i.url).filter((u): u is string => Boolean(u))
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.seoDescription ?? product.description.slice(0, 300),
    ...(images.length > 0 ? { image: images } : {}),
    ...(product.referenceCode ? { sku: product.referenceCode } : {}),
    brand: { '@type': 'Brand', name: 'Dona Linna' },
    ...(product.material ? { material: product.material } : {}),
    offers: product.variants.map((v) => ({
      '@type': 'Offer',
      sku: v.sku,
      priceCurrency: 'BRL',
      // schema.org espera o valor em reais com ponto decimal, sem float: centavos → "189.90"
      price: `${Math.trunc(v.priceCents / 100)}.${String(v.priceCents % 100).padStart(2, '0')}`,
      availability: v.available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      ...(url ? { url: `${url}?cor=${encodeURIComponent(v.sku)}` } : {}),
    })),
  }
}

/** BreadcrumbList (schema.org). Exige URLs absolutas: sem URL definitiva do site, não é gerado. */
export function breadcrumbJsonLd(items: { href: string; label: string }[], siteUrl: string | null) {
  if (!siteUrl || items.length === 0) return null
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.label,
      item: `${siteUrl}${c.href === '/' ? '' : c.href}`,
    })),
  }
}

/** Serializa JSON-LD com segurança para <script> (impede fechar a tag com "</script>"). */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
