# Vitrine (Rodada 02)

Loja pública em `apps/storefront` (Next.js 16, renderização no servidor). Somente leitura: não há
carrinho, checkout, frete ou login de clientes nesta fase.

## Páginas

| Rota               | Conteúdo                                                                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`                | Hero editorial (fotos **reais** do catálogo quando existem; senão só texto), Em destaque, Novidades, Explore por cor, Coleções, Como funciona a compra |
| `/bolsas`          | Busca, filtros (coleção, cor, preço, disponibilidade), ordenação, contagem, etiquetas removíveis, paginação                                            |
| `/bolsas/[slug]`   | Galeria (miniaturas, setas, teclado, deslizar), cor com preço/disponibilidade/foto próprios, descrição, características, coleções, relacionadas        |
| `/colecoes`        | Coleções publicadas com bolsas, na ordem do painel, com capa                                                                                           |
| `/colecoes/[slug]` | Capa, descrição, bolsas na ordem do painel, mesmos filtros do catálogo                                                                                 |

Rascunho, bolsa inativa, coleção em rascunho/arquivada e slug inexistente → **404**.
API indisponível → aviso "Tentar novamente" (a página continua de pé, sem indexação).

## Busca e filtros

- Busca sem diferenciar maiúsculas e **acentos** ("agata" encontra "Ágata") em nome, descrição
  curta e completa, material, código de referência, cor/modelo de cores ativas e nome de coleção
  publicada. Normalização com `translate(lower(...))` no SQL — **sem migration**. Para um
  catálogo de loja (centenas de bolsas) a varredura é barata; se crescer para milhares, avaliar
  `unaccent` + `pg_trgm` com índice (exige migration e decisão).
- Filtro por **cor**: preço, faixa de preço e "somente disponíveis" passam a valer para a cor
  escolhida (ex.: Caramelo esgotada não aparece com "somente disponíveis").
- Limites na API: busca ≤ 80 caracteres, cor ≤ 60, página ≤ 1000, 48 itens por página,
  parâmetros desconhecidos recusados (400). Curingas `%`/`_` são literais.

## URL dos filtros

`/bolsas?q=…&colecao=…&cor=…&min=…&max=…&disponivel=1&ordem=…&pagina=…` (pt-BR).

- Formulário GET: funciona sem JavaScript. Com JavaScript, monta URL limpa (sem campos vazios)
  e navega sem recarregar; voltar/avançar do navegador restauram os filtros.
- No computador, cor/ordem/disponibilidade aplicam na hora; no celular, ao tocar em
  "Ver resultados" (vários filtros de uma vez com uma mão).
- Valores inválidos são descartados sem erro (página 1, ordem padrão, preço ignorado).
- Em coleções, a ordem padrão é a do painel (`ordem=colecao` só existe lá).
- Página da bolsa: `?cor=<SKU>` seleciona a cor (link compartilhável; troca sem recarregar).

## Cache e atualização

| Camada              | Comportamento                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Loja → API          | Cache de dados do Next com tag `catalog`, validade **60 s**                                                                |
| Painel → loja       | A API chama `POST <loja>/api/revalidate` após alterar bolsa, cor, foto, coleção ou estoque: **atualização imediata**       |
| Fallback            | Sem `STOREFRONT_REVALIDATE_URL`/`REVALIDATE_SECRET`, ou loja fora do ar no momento do aviso: a mudança aparece em até 60 s |
| Navegador/CDN → API | `Cache-Control: public, max-age=30, stale-while-revalidate=120` nas rotas públicas                                         |

A revalidação só **descarta** o cache: os dados vêm de novo da API pública, que aplica a regra de
visibilidade — nada não publicado é exposto. O segredo fica só nos servidores (nunca em
`NEXT_PUBLIC_*`), comparado em tempo constante; a rota fica desligada (404) sem segredo.

## SEO e indexação

**Política: nada é indexado até autorização expressa.** A indexação só liga com
`SITE_INDEXING=true` **e** `NEXT_PUBLIC_SITE_URL` https definitiva. Sem isso, em três camadas:
`robots.txt` com `Disallow: /`, meta `noindex, nofollow` e cabeçalho `X-Robots-Tag` (vale também
para imagens e JSON). Ambientes de desenvolvimento e homologação ficam assim por padrão.

- Títulos/descrições próprios por bolsa e coleção (SEO do painel → descrição curta → descrição).
- Canonical sem parâmetros (`?cor=`, filtros e páginas apontam para a página base).
- Buscas, filtros, ordenações e páginas > 1: `noindex, follow`.
- Open Graph com a foto principal/capa.
- JSON-LD: `Product` + `Offer` por cor (preço em BRL e disponibilidade reais; sem avaliações,
  estrelas, frete ou condição) e `BreadcrumbList` (só com URL definitiva).
- Sitemap só com indexação ligada: home, catálogo, coleções com bolsas e bolsas publicadas.

## Imagens

Fotos passam pelo otimizador do Next (`next/image`): AVIF/WebP no tamanho de cada tela.
`IMAGE_REMOTE_PREFIXES` (loja) lista os prefixos permitidos — em produção, o domínio público do
bucket. Padrão: a própria API em `/media`. IP local só é liberado quando um prefixo configurado
é local (desenvolvimento); o otimizador nunca busca fora dos prefixos (proteção contra SSRF).
Fotos de outras origens aparecem sem otimização. Primeira foto em `preload`; demais `lazy`;
proporção reservada (sem deslocamento de layout).

## Medições (ambiente local, não produção)

Linux, Chrome headless, API/loja/PostgreSQL 17.11 na mesma máquina (sem latência de rede).
Dados de teste; 3 bolsas com foto "texturizada" de 1080×1920 para representar fotos reais.

| Medida (celular 390 px, cache vazio, mediana de 3) | Sem otimização  | Com otimização |
| -------------------------------------------------- | --------------- | -------------- |
| Home: imagens / total transferido                  | 473 KB / 691 KB | 28 KB / 244 KB |
| `/bolsas`: imagens / total                         | 486 KB / 751 KB | 26 KB / 289 KB |

Lighthouse 12.8.2 (perfil celular padrão, mediana de 3): desempenho 90–95, acessibilidade 100,
boas práticas 100, SEO 69 — o único item de SEO reprovado é "bloqueada para indexação",
intencional (ver política acima). Zod não vai mais para o navegador (subcaminhos
`@dona-linna/shared/format|limits|catalog`). Números em rede real serão diferentes.

## Acessibilidade (componentes trabalhados)

Rótulos em todos os campos; cores e ordem como rádios nativos (setas do teclado); cor esgotada
descrita para leitores de tela; troca de cor anunciada (`aria-live`); galeria operável por
teclado e botões com nome; contagem de resultados anunciada; etiquetas de filtro com "remover";
títulos em ordem; foco visível; menu do celular fecha com Esc e ao navegar; áreas de toque
≥ 40–44 px. Auditoria automática (Lighthouse/axe) sem falhas; **não é auditoria completa de
WCAG 2.2 AA** (faltam testes com leitores de tela reais).

## Pendências de conteúdo (não inventadas)

Logotipo oficial e autorização de uso (o favicon é um círculo provisório na cor da marca, sem
letras), texto institucional da marca (seção "Sobre" fica oculta até existir), dados da empresa
e políticas (rodapé "A confirmar"), canal de atendimento, fotografias reais.

## Homologação

Ver comandos no relatório da rodada e em README.md. E2E e dados de teste exigem a API ligada ao
banco **`donalinna_test`**: `pnpm e2e:seed` (vitrine de teste) e `pnpm e2e` (fluxo painel → loja).
