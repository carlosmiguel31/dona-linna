# Direção visual (proposta para a Rodada 01)

Fonte: leitura **somente** dos arquivos de estilo e marca do projeto `links-dona-linna`
(`src/index.css`, `src/components/BrandHeader.tsx`, `src/config/store.ts`, `index.html`,
`src/components/ProductCard.tsx`, `src/config/products.ts`). Nenhum arquivo do Linktree foi alterado
ou copiado para este projeto.

## 1. Paleta (extraída da logo oficial, segundo o próprio Linktree)

| Token        | Hex       | Uso no Linktree                               | Uso proposto na loja                    |
| ------------ | --------- | --------------------------------------------- | --------------------------------------- |
| `rose-light` | `#EFDDD3` | fundos suaves, `theme-color`, fundo das fotos | fundos de seção, placeholders de imagem |
| `rose-burnt` | `#CE9480` | detalhes, ornamentos, bordas                  | detalhes decorativos (não para texto)   |
| `rose-deep`  | `#935B4B` | texto pequeno em destaque (≥ 5:1, AA)         | preços, links, rótulos                  |
| `cocoa`      | `#845347` | títulos discretos, foco                       | botões primários, foco, ícones          |
| `ink`        | `#5A3830` | texto principal (~10:1 sobre off-white)       | texto principal                         |
| `cream`      | `#FAF4F0` | fundo da página                               | fundo da loja                           |

Já aplicados como variáveis CSS nas telas mínimas (`apps/storefront/app/globals.css`,
`apps/admin/src/styles.css`). Estados de sucesso/erro/aviso precisarão de cores próprias com
contraste AA — a definir na Rodada 01.

## 2. Tipografia

- **Cormorant Garamond 500 itálico** — títulos e frases da marca (elegante, editorial).
- **Jost 400/500** — texto, interface, rótulos em caixa alta espaçada (`tracking ~0.38em`).
- Servidas localmente via `@fontsource` (sem dependência do Google Fonts; melhor para LGPD e
  desempenho). Já em uso nas telas mínimas.

## 3. Logotipo

- Arquivo oficial no Linktree: `public/assets/logo-dona-linna.png` (+ versões 480 px WebP/PNG).
- Descrição: nome em letra cursiva dentro de um círculo rosé com flores em aquarela.
- No Linktree a logo aparece circular com sombra suave; o nome "Dona Linna" é repetido em caixa
  alta espaçada, discreta, abaixo da logo.
- **Pendência**: solicitar ao proprietário a logo em alta resolução e, se existir, versão
  horizontal/monocromática para o cabeçalho da loja e para o favicon. A cópia do arquivo para este
  repositório será feita na Rodada 01, com autorização.

## 4. Linguagem da marca

- Tom acolhedor, feminino, artesanal; frases curtas.
- **Atenção**: o Linktree usa o slogan "Moda artesanal & beachwear". Como a loja venderá
  **exclusivamente bolsas**, o slogan da loja precisa ser confirmado pelo proprietário
  (a tela mínima usa provisoriamente "Bolsas femininas").

## 5. Fotografia

- Fotos verticais **9:16 (900 × 1600)**, mostrando a bolsa inteira com alças e correntes.
- Fundo neutro rosé claro quando a foto não preenche o quadro (`contain`).
- Pipeline do Linktree gera AVIF/WebP/JPEG em 480 e 800 px. Na loja: processamento no upload
  (admin → R2), com variantes responsivas e remoção de metadados.
- Produtos já fotografados: Bolsa Gisa, Bag Esther, Clulth Nina (grafia a confirmar), Bolsa Analu.
  Preços, estoque e variações reais ainda precisam ser informados.

## 6. Elementos visuais reutilizáveis

- Cantos arredondados generosos (`~1.4rem`) em cards e fotos.
- Sombras suaves em tom cacau (`shadow-soft`, `shadow-lift`).
- Ornamento: dois traços finos com um losango central (divisor).
- Gradiente radial rosé no topo da página.
- Animação de entrada sutil ("rise"), respeitando `prefers-reduced-motion`.
- Foco visível: contorno 2 px `cocoa`.

## 7. Proposta para a Rodada 01

1. Design tokens em `packages/shared` (ou `packages/ui`) consumidos pelas duas aplicações.
2. Avaliar Tailwind CSS 4 (já usado no Linktree) para o storefront e o admin.
3. Layout: cabeçalho com logo, busca e carrinho; grade de produtos 2 colunas no celular / 4 no
   desktop; página de produto com galeria vertical; rodapé com dados legais obrigatórios.
4. Admin: mesma tipografia, fundo branco, densidade maior, foco em legibilidade.
5. Meta de acessibilidade: WCAG 2.2 AA.
