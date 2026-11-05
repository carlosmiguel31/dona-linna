import Link from 'next/link'
import type { PublicProductDetail, PublicVariant } from '@dona-linna/shared'
import { ProductExperience } from './ProductExperience'

/** Variação escolhida pela URL (?cor=SKU); padrão: primeira disponível, senão a primeira. */
export function selectVariant(
  product: PublicProductDetail,
  sku: string | undefined,
): PublicVariant | undefined {
  return (
    product.variants.find((v) => v.sku === sku) ??
    product.variants.find((v) => v.available) ??
    product.variants[0]
  )
}

const sectionTitle = 'text-[0.78rem] font-medium uppercase tracking-[0.14em] text-cocoa'

/** Página da bolsa: experiência interativa (galeria, cor, preço) + informações estáticas. */
export function ProductDetailView({
  product,
  selected,
}: {
  product: PublicProductDetail
  selected: PublicVariant | undefined
}) {
  const colors = [...new Set(product.variants.map((v) => v.color))]
  return (
    <div className="flex flex-col gap-14">
      <ProductExperience product={product} initialSku={selected?.sku} />

      <div className="grid gap-10 border-t border-line pt-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-16">
        <section aria-labelledby="descricao" className="flex flex-col gap-3">
          <h2 id="descricao" className={sectionTitle}>
            Descrição
          </h2>
          <div className="max-w-prose whitespace-pre-line text-[0.97rem] leading-relaxed text-ink">
            {product.description}
          </div>
        </section>

        <div className="flex flex-col gap-8">
          <section aria-labelledby="caracteristicas" className="flex flex-col gap-3">
            <h2 id="caracteristicas" className={sectionTitle}>
              Características
            </h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-muted">{colors.length > 1 ? 'Cores' : 'Cor'}</dt>
              <dd className="text-ink">{colors.join(', ')}</dd>
              {product.material && (
                <>
                  <dt className="text-muted">Material</dt>
                  <dd className="text-ink">{product.material}</dd>
                </>
              )}
              {product.referenceCode && (
                <>
                  <dt className="text-muted">Referência</dt>
                  <dd className="text-ink">{product.referenceCode}</dd>
                </>
              )}
            </dl>
          </section>

          {product.collections.length > 0 && (
            <section aria-labelledby="colecoes-da-bolsa" className="flex flex-col gap-3">
              <h2 id="colecoes-da-bolsa" className={sectionTitle}>
                {product.collections.length > 1 ? 'Coleções' : 'Coleção'}
              </h2>
              <ul className="flex flex-wrap gap-2">
                {product.collections.map((c) => (
                  <li key={c.slug}>
                    <Link
                      href={`/colecoes/${c.slug}`}
                      className="inline-flex min-h-10 items-center rounded-full border border-line bg-white px-4 text-sm text-ink hover:border-cocoa"
                    >
                      {c.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
