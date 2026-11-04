import { BRAND, CATALOG_SCOPE } from '@dona-linna/shared'

/**
 * Tela mínima de identificação da Rodada 00. Não há catálogo, preços ou
 * carrinho aqui de propósito: nada é simulado antes das rodadas comerciais.
 */
export default function HomePage() {
  return (
    <main className="foundation">
      <p className="eyebrow">{BRAND.name}</p>
      <h1>Loja virtual em construção</h1>
      <p className="lead">Bolsas femininas</p>
      <dl className="status" aria-label="Status técnico">
        <div>
          <dt>Aplicação</dt>
          <dd>storefront</dd>
        </div>
        <div>
          <dt>Catálogo</dt>
          <dd>exclusivamente {CATALOG_SCOPE}</dd>
        </div>
        <div>
          <dt>Fase</dt>
          <dd>Rodada 00 — fundação técnica</dd>
        </div>
      </dl>
    </main>
  )
}
