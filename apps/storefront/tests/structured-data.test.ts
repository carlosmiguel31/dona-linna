import { describe, expect, it } from 'vitest'
import { productJsonLd, serializeJsonLd } from '../src/lib/structured-data'
import { detail } from './fixtures'

describe('JSON-LD de produto', () => {
  it('gera ofertas com preço em reais e disponibilidade por variação', () => {
    const ld = productJsonLd(detail(), 'https://loja.exemplo')
    expect(ld.offers).toEqual([
      expect.objectContaining({
        sku: 'T-PRETO',
        price: '189.90',
        priceCurrency: 'BRL',
        availability: 'https://schema.org/OutOfStock',
      }),
      expect.objectContaining({
        sku: 'T-NUDE',
        price: '199.90',
        availability: 'https://schema.org/InStock',
        url: 'https://loja.exemplo/bolsas/bolsa-teste?cor=T-NUDE',
      }),
    ])
    expect(ld).not.toHaveProperty('image')
  })

  it('escapa "<" para não fechar a tag script', () => {
    expect(serializeJsonLd({ name: '</script><script>alert(1)</script>' })).not.toContain(
      '</script>',
    )
  })
})
