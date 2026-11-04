import { BRAND, CATALOG_SCOPE } from '@dona-linna/shared'

/**
 * Tela mínima de identificação da Rodada 00.
 * Sem login, sem indicadores e sem dados: autenticação administrativa segura
 * e dashboard com dados reais entram nas rodadas seguintes.
 */
export function App() {
  return (
    <main className="foundation">
      <p className="eyebrow">{BRAND.name}</p>
      <h1>Painel administrativo</h1>
      <p className="lead">Fundação técnica — Rodada 00</p>
      <p className="note">
        Catálogo: exclusivamente {CATALOG_SCOPE}. Login e módulos administrativos ainda não foram
        implementados.
      </p>
    </main>
  )
}
