# Registro de decisões (ADR resumido)

Formato: contexto → decisão → alternativas → consequências. Status: Aceita / Proposta / Substituída.

## D-001 — Monólito modular em monorepo pnpm · Aceita (Rodada 00)

- **Decisão**: um repositório, `apps/{storefront,admin,api}` + `packages/shared`, pnpm workspaces.
- **Alternativas**: microserviços (rejeitado: custo operacional sem benefício no porte atual);
  repositórios separados (rejeitado: contratos duplicados, versões divergentes); Turborepo/Nx
  (adiado: pnpm `-r` basta por enquanto; pode entrar se o build ficar lento).
- **Consequências**: contratos Zod compartilhados; uma única instalação; CI simples.

## D-002 — Next.js para o storefront · Aceita

- **Decisão**: Next.js 16 (App Router, Turbopack) com SSR/SSG para páginas de produto.
- **Alternativas**: Vite SPA (rejeitado: SEO pior para produto); Astro (bom para conteúdo, menos
  adequado a carrinho/checkout interativos); Remix/React Router 7 (viável, menor ecossistema de
  hospedagem pronta).
- **Consequências**: SEO forte; o storefront consome a API e não acessa o banco diretamente.

## D-003 — Admin separado em React + Vite · Aceita

- **Decisão**: SPA estática separada do storefront.
- **Por quê separar**: isolamento de segurança (pode ficar atrás de Cloudflare Access/subdomínio),
  bundle e deploy independentes, sem risco de rotas administrativas vazarem para o site indexável.
- **Alternativa**: admin dentro do Next (`/admin`) — menos uma aplicação, porém mistura
  superfícies pública e privada. Rejeitada.
- **Custo**: uma aplicação a mais para manter.

## D-004 — API em Fastify 5 · Aceita

- **Alternativas**: NestJS (mais estrutura do que o necessário), Express (sem tipagem/validação
  nativa e mais lento), rotas de API do Next (acopla regras de negócio ao frontend).
- **Consequências**: plugins oficiais de segurança (helmet, cors, rate-limit), `inject()` para testes.

## D-005 — PostgreSQL 17 + Prisma 7 · Aceita

- Prisma 7 com driver adapter `@prisma/adapter-pg` e `prisma.config.ts` (a URL saiu do schema).
- Gerador `prisma-client` (novo) com saída em `apps/api/src/generated/prisma` (não versionada,
  gerada em `build`/`typecheck`/`test`).
- **Observação**: o npm marca `prisma@8.0.0-rc` como `latest`; usamos a **estável 7.10.1**.
- **Alternativa**: Drizzle (mais leve, SQL explícito). Prisma escolhido pelo pedido do projeto e
  pelo fluxo de migrations maduro.

## D-006 — Zod 4 como contrato único · Aceita

Schemas em `packages/shared`, usados na API (validação de entrada/env) e nos frontends.

## D-007 — Dinheiro em centavos inteiros · Aceita

`Int` no banco, `centsSchema` no código, conversão de texto sem float (`parseBRLToCents` com BigInt).

## D-008 — Versões de ferramentas · Aceita (verificadas no registro npm em 04/11/2026)

| Ferramenta                                                                             | Versão               | Motivo                                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js                                                                                | 24 LTS               | Pedido do projeto; `engines` e `.nvmrc`                                                                                                                                                                       |
| pnpm                                                                                   | 10.34.9              | Linha 10 madura; `onlyBuiltDependencies` controla scripts de instalação. pnpm 12 existe, adoção adiada                                                                                                        |
| TypeScript                                                                             | **6.0.3**            | TS 7.0 (nativo) já é `latest`, mas `typescript-eslint` 8.72 suporta só `<6.1`. Reavaliar quando houver suporte                                                                                                |
| ESLint                                                                                 | **10.14.0**          | ESLint 9 está marcado como **deprecated** no npm. Por isso **não** usamos `eslint-config-next` (ainda preso ao ESLint 9 por plugins legados) e sim `@next/eslint-plugin-next` diretamente (compatível com 10) |
| Next.js                                                                                | 16.4.5               | —                                                                                                                                                                                                             |
| React                                                                                  | 19.3.1               | —                                                                                                                                                                                                             |
| Vite                                                                                   | 8.3.5 / Vitest 5.1.0 | —                                                                                                                                                                                                             |
| Fastify                                                                                | 5.12.8               | —                                                                                                                                                                                                             |
| Prisma                                                                                 | 7.10.1               | ver D-005                                                                                                                                                                                                     |
| Zod                                                                                    | 4.6.7                | —                                                                                                                                                                                                             |
| Todas as versões são **exatas** (`savePrefix: ''`): atualizar é uma decisão explícita. |

## D-009 — `packages/shared` compilado para `dist` · Aceita

- **Decisão**: o pacote é compilado com `tsc` e consumido via `exports` → `dist`.
- **Alternativa**: exportar `.ts` direto ("internal package"). Rejeitado porque a API é compilada
  com `tsc` puro (NodeNext), que não aceita fontes fora do `rootDir`.
- **Consequência**: os scripts raiz `dev`, `typecheck` e `test` compilam o `shared` antes.

## D-010 — Sem Tailwind na Rodada 00 · Aceita

As telas mínimas usam CSS simples com os tokens da marca. Tailwind 4 será avaliado na Rodada 01
junto com o design system (ver `DESIGN_DIRECTION.md`).

## D-011 — Indexação desligada por padrão · Aceita

`SITE_INDEXING=false` gera `robots.txt` `Disallow: /` e meta `noindex`. Só liga com URL `https`.

## D-012 — Git independente do repositório pai · Proposta (aguardando proprietário)

- `Desktop\Dev` contém um `.git` (provavelmente `Base-Faturados`), o que tornaria `dona-linna`
  uma subpasta desse repositório.
- **Proposta**: `git init` dentro de `dona-linna` (repositório aninhado e independente) e, no
  repositório pai, adicionar `dona-linna/` ao `.git/info/exclude` (arquivo local, não versionado,
  não altera histórico) para evitar `git add` acidental. Alternativa mais limpa a médio prazo:
  mover os projetos para fora de `Desktop\Dev` ou mover o repositório pai para a própria pasta.
- Requer autorização: mexer no `.git/info/exclude` do pai é alteração de configuração local dele.

## D-013 — Catálogo exclusivamente de bolsas · Aceita

Codificado em `CATALOG_SCOPE`/`PRODUCT_TYPES` e coberto por teste. Ampliar exige nova decisão.

## D-014 — Migration gerada pelo engine oficial em WASM neste ambiente · Aceita (Rodada 01.A)

- **Contexto**: o ambiente de desenvolvimento do assistente não consegue baixar o binário
  `schema-engine` (`binaries.prisma.sh` bloqueado).
- **Decisão**: o SQL da migration foi gerado pelo `@prisma/schema-engine-wasm` **do mesmo commit**
  do Prisma 7.10.1 (`d1b3f377`), em ferramenta local fora do repositório; o drift foi verificado
  (diff vazio). No Windows, `prisma migrate deploy`/`migrate diff` usam o binário normal.
- **Consequência**: nenhuma dependência nova no projeto. Recomenda-se rodar a verificação de drift
  do `docs/LOCAL_DATABASE.md` §4 uma vez no Windows.

## D-015 — Restrições além do Prisma ficam na migration · Aceita

CHECKs, índice parcial e trigger de imutabilidade ficam na parte 2 da migration (lista em
`DATABASE_DESIGN.md`). O banco é a última linha de defesa; o Zod repete as regras para dar
mensagens claras.

## D-016 — `color_hex` como VARCHAR(7) · Aceita

Equivalente a CHAR(7) com a CHECK `^#[0-9A-F]{6}$`, sem o preenchimento com espaços do CHAR.

## D-017 — Catálogo público não expõe quantidades · Aceita

A API pública devolve apenas `available: boolean` por variação/produto. Quantidades são
informação comercial e ficam restritas ao admin.

## D-018 — Visibilidade pública · Aceita

Produto aparece na loja se `status = active` **e** tiver ao menos uma variação ativa. Sem estoque,
continua visível como "Esgotada". Preço exibido = menor preço efetivo entre variações ativas.

## D-019 — Tailwind CSS 4 com tokens compartilhados · Aceita (substitui D-010)

Tokens em `packages/shared/styles/theme.css` (`@theme`), consumidos pelo storefront
(`@tailwindcss/postcss`) e pelo admin (`@tailwindcss/vite`). Justificativa: mesma ferramenta do
Linktree, uma única fonte de cores/tipografia, menos CSS manual. Contraste dos textos verificado
(AA ≥ 4.5:1 sobre branco e cream).

## D-020 — Storefront renderizado sob demanda com cache de dados · Aceita

Páginas do catálogo usam renderização dinâmica e `fetch` com revalidação de 60 s: o build não
depende da API, o SEO recebe HTML completo e, se a API cair, respostas já em cache continuam
sendo servidas; sem cache, a página mostra estado de erro (nunca dados inventados).
`loading.tsx` fica em grupos de rota `(lista)`/`(inicio)` para que páginas dinâmicas
(`/bolsas/[slug]`, `/colecoes/[slug]`) respondam **404 real** (sem streaming antes do `notFound`).

## D-021 — Filtros e variação via URL, sem JavaScript obrigatório · Aceita

Filtros são formulário GET; escolha de cor é `?cor=SKU`; menu do celular usa `<details>`.
URLs compartilháveis; páginas filtradas recebem `noindex, follow` e `canonical` da listagem.

## D-022 — Porta exclusiva 5433 no host e verificação de ambiente · Aceita (Correção 01.A.1)

- **Contexto**: na homologação, a porta 5432 do Windows estava ocupada por outro PostgreSQL. O
  container da Dona Linna não subiu e o Prisma conectou no servidor de outro projeto (P1000).
- **Decisão**: host `127.0.0.1:5433` → container `5432`; `scripts/check-db-env.mjs` valida, sem exibir
  senhas, que Docker, `DATABASE_URL` e `TEST_DATABASE_URL` usam a mesma porta/usuário/senha, que
  dev e teste são bancos distintos e que a senha não é a de exemplo. A verificação roda antes de
  `db:up`, `db:migrate:deploy`, `db:status` e `test:integration`.
- **Consequência**: uma porta errada passa a falhar antes de qualquer conexão; a identidade do
  banco é conferida com `pnpm db:port` e `docker ps --filter publish=5433` antes das migrations.

## D-023 — Sessões opacas no servidor, não JWT · Aceita (Rodada 01.B)

Revogação imediata (logout, incidente, mudança de papel), expiração controlada no servidor e
nenhum dado no cliente além de um identificador aleatório. JWT exigiria lista de revogação para o
mesmo efeito. Custo: uma consulta ao banco por requisição autenticada (aceitável no porte atual).

## D-024 — Argon2id via @node-rs/argon2 · Aceita

Binários pré-compilados (inclui Windows x64), sem node-gyp nem script de instalação.
Parâmetros: 2º perfil da RFC 9106 (64 MiB, t=3, p=4), ~50 ms por verificação medido em 2 vCPUs.
Alternativa `argon2` (node-gyp-build) descartada pela compilação/scripts no Windows.

## D-025 — CSRF: origem + token derivado (HMAC) · Aceita

SameSite=Strict não basta (sites na mesma "site" — ex.: outra porta de localhost ou subdomínio —
enviam o cookie). Camada 1: Origin/Referer em lista explícita. Camada 2: `x-csrf-token` =
HMAC(segredo, token da sessão): sem armazenamento extra, muda a cada login, inútil sem o cookie.
Verificado em navegador real com um "site atacante" em localhost:4999.

## D-026 — Proxy /api no Vite (e no proxy reverso em produção) · Aceita

O painel e a API aparecem como a mesma origem para o navegador: cookie primário, sem CORS com
credenciais para o painel. CORS explícito continua disponível (testado com outra porta).

## D-027 — Bloqueio de login por conta no PostgreSQL + por IP em memória · Aceita

O bloqueio por conta precisa valer entre instâncias e reinícios (banco). O limite por IP em
memória é complementar; com múltiplas instâncias, migrar para store compartilhado.

## D-028 — Conexões do Prisma em TimeZone=UTC · Aceita (correção)

O adapter `@prisma/adapter-pg` 7.10.1 descarta o fuso de `timestamptz` ao ler. Com a sessão do
PostgreSQL em `America/Sao_Paulo` (definida pelo `TZ` do container), valores de `now()` eram lidos
3 h errados. `options: '-c TimeZone=UTC'` em `lib/database.ts` corrige leitura e escrita; teste de
regressão em `tests/integration/timezone.test.ts`. Recomenda-se reportar ao Prisma.

## D-029 — 2FA para OWNER adiado · Proposta

Planejado (TOTP) antes da operação com pagamentos reais. Fora do escopo da 01.B por exigir
cadastro de segredo, códigos de recuperação e fluxo de recuperação de conta.

## D-030 — Upload pela API com re-codificação para WebP · Aceita

Fotos passam pela API (não por URL assinada direta ao bucket): permite validar a assinatura
real do arquivo, rejeitar formatos perigosos (SVG, animações), remover metadados e padronizar
tamanho. Custo: tráfego de upload pela API (aceitável para o volume de uma loja). Detalhes em
docs/MEDIA_STORAGE.md.

## D-031 — Abstração de armazenamento (local / R2) com chaves geradas pelo servidor · Aceita

`StorageDriver` com `put` sem sobrescrita, `get`, `delete`. Chaves `<prefixo>/<uuid>.webp`
validadas por regex no código e CHECK no banco. Exclusão do objeto só sem referências.
R2 validado apenas contra servidor S3 falso até haver bucket real.

## D-032 — Idempotência de movimentações por cabeçalho `Idempotency-Key` · Aceita

Coluna única `inventory_movements.idempotency_key`. Repetição com o mesmo conteúdo devolve a
movimentação original; conteúdo diferente → 409; corrida entre requisições iguais resolvida pela
unicidade do banco (a transação perdedora é desfeita por inteiro).

## D-033 — Revalidação do cache da loja por tag, com segredo compartilhado · Aceita

Consultas do storefront marcadas com a tag `catalog` (60 s). A API chama
`POST /api/revalidate` após alterações (sem bloquear a operação; falha só gera aviso no log).

## D-034 — `pnpm dev`: proxy do painel responde 503 enquanto a API inicia · Aceita (correção)

Investigação: o `ECONNREFUSED` em 3333 era **transitório** — o painel (Vite) fica pronto em
menos de 1 s e a API em alguns segundos (compilação do `tsx watch`). O proxy agora devolve 503
`API_UNAVAILABLE` com uma linha de log curta e o painel mostra "Conectando ao servidor…",
tentando de novo por ~30 s. Se a API não subir, aparece "Servidor indisponível" com
"Tentar novamente" — o erro permanente continua visível, não é mascarado nem confundido com
sessão expirada.

## D-035 — Migration 01.C: transação implícita, pré-verificação e comandos idempotentes · Aceita (revisão 01.C.1)

O schema engine nativo do Prisma 7.10.1 envia o arquivo inteiro numa mensagem do protocolo
simples; o PostgreSQL o executa como uma transação implícita (comprovado no 17.11, inclusive para
`ALTER TYPE … ADD VALUE`). `BEGIN`/`COMMIT` explícitos foram rejeitados: em caso de falha deixam a
conexão abortada e impedem o Prisma de registrar o erro. Defesas extras: pré-verificação que
aborta antes de qualquer alteração (variações repetidas, chaves de foto inválidas) e comandos
idempotentes para recuperar qualquer estado parcial reaplicando. Testes em
`tests/integration/migration-01c.test.ts`; procedimento em docs/MIGRATION_01C.md.

## D-036 — Busca sem acentos por normalização no SQL, sem migration · Aceita (Rodada 02)

`translate(lower(...))` com o mapa de acentos do português, aplicado aos campos e ao termo
(normalizado também em JS). Evita a extensão `unaccent` (migration) enquanto o catálogo é
pequeno. Reavaliar `unaccent` + `pg_trgm` com índice se a busca ficar lenta.

## D-037 — Filtros como formulário GET com navegação aprimorada · Aceita (Rodada 02)

Funciona sem JavaScript e gera URLs compartilháveis; com JavaScript, URL limpa e navegação sem
recarregar. Nenhum filtro é feito no navegador: a API filtra e pagina.

## D-038 — Otimização de imagens pelo Next com prefixos explícitos · Aceita (Rodada 02)

`next/image` só para URLs dos prefixos de `IMAGE_REMOTE_PREFIXES` (proteção contra SSRF); IP
local só quando o prefixo configurado é local. Medido: imagens da home no celular de 473 KB
para 28 KB.

## D-039 — Política de indexação em três camadas · Aceita (Rodada 02)

`robots.txt`, meta robots e `X-Robots-Tag` bloqueiam tudo até `SITE_INDEXING=true` com URL
https definitiva. `robots.txt` passou a ser dinâmico (lê o ambiente em execução). Liberar a
indexação exige autorização do proprietário.

## D-040 — Pacote compartilhado com subcaminhos sem Zod para o navegador · Aceita (Rodada 02)

`@dona-linna/shared/format`, `/limits` e `/catalog` não importam Zod. Componentes cliente da
loja usam só esses subcaminhos; o índice completo continua para API e servidor.

## D-041 — Rodada 03 redefinida: administração comercial antes do carrinho · Aceita (Rodada 03)

Por decisão do proprietário, a Rodada 03 entrega banners, campanhas, cupons (só regras),
configurações e páginas institucionais. Carrinho, checkout, pedidos, frete e pagamentos ficam
para as rodadas seguintes, mantendo a ordem relativa do roadmap original.

## D-042 — Cupons sem resgate até existir checkout · Aceita (Rodada 03)

Cupons são cadastrados e validados por uma função pura (`evaluateCoupon`), mas não há rota
pública, uso registrado nem efeito em estoque. Limites de uso só serão garantidos pelo checkout,
em transação no servidor. Evita um "resgate" fictício que daria falsa segurança.

## D-043 — Conteúdo institucional como texto estruturado, nunca HTML · Aceita (Rodada 03)

Páginas usam marcação mínima (`##`, `-`, parágrafos) convertida em elementos React. Sem editor
rico e sem `dangerouslySetInnerHTML`: elimina XSS por conteúdo. Publicar exige confirmação de
aprovação, registrada com autor e data.

## D-044 — Datas comerciais no fuso America/Sao_Paulo · Aceita (Rodada 03)

Banco em UTC; painel recebe e mostra no fuso da loja (conversão via `Intl`, válida também se
voltar o horário de verão). Período = início inclusivo, término exclusivo.

## D-045 — Banners sem rotação automática · Aceita (Rodada 03)

Vários banners viram um carrossel com controles manuais e anúncio acessível; nada troca sozinho
(acessibilidade e movimento reduzido). Máximo de 5 por posição.

## D-046 — Configurações internas visíveis só para OWNER · Aceita (Rodada 03)

`GET /v1/admin/settings` devolve os campos internos como `null` para MANAGER e VIEWER
(`internalVisible: false`). Credenciais de integrações nunca vão para o banco de configurações.

## D-047 — Sacola no navegador, sem tabela no servidor · Aceita (Rodada 04)

A sacola fica no localStorage (slug, SKU, quantidade, preço visto, código do cupom) e é cotada
no servidor a cada mudança. Sem migration: não há necessidade de persistir sacola anônima no
servidor antes de existir pedido. Sincronização entre dispositivos fica fora desta fase.

## D-048 — Quantidade máxima informada só quando o pedido passa do estoque · Aceita (Rodada 04)

Exceção estreita à regra da Rodada 02 de não expor estoque: a cotação devolve `maxQuantity`
(limitado a 10) apenas quando a quantidade pedida é maior que a disponível, para a pessoa poder
corrigir. Dentro do disponível, nada sobre estoque é revelado.

## D-049 — Cotação chamada direto pelo navegador (CORS) · Aceita (Rodada 04)

Em vez de proxy no Next, o navegador chama `POST /v1/store/checkout/quote` com
`credentials: 'omit'`. O limite por IP (`CHECKOUT_QUOTE_RATE_LIMIT_PER_MINUTE`) vale por
visitante e o endereço da API é público (`NEXT_PUBLIC_API_URL`). Rota POST sem efeitos; as
rotas GET de catálogo continuam recusando escrita.

## D-050 — Cupom na sacola é prévia e não revela códigos · Aceita (Rodada 04)

Inexistente, inativo e fora do período recebem a mesma mensagem. O desconto é sempre prévia;
limites de uso dependem do pedido transacional (Rodada 06) e são sinalizados.

## D-051 — Dados pessoais do checkout só na memória da página · Aceita (Rodada 04)

Sem pedido, não há finalidade para guardar ou enviar nome, e-mail, telefone e endereço. Ficam
no estado do React; recarregar descarta (com aviso). Os mesmos schemas serão usados no servidor
quando o pedido existir.

## D-052 — Frete pelo Melhor Envio, cotação por produtos, sem migration · Aceita (Rodada 05)

`POST /api/v2/me/shipment/calculate` (API v2) no modo por produtos, com host fixo por ambiente
(sandbox padrão; produção só explícita). Configuração e tokens só no servidor (variáveis e
arquivo local fora do Git); nada no banco nem no painel. docs/SHIPPING.md.

## D-053 — Embalagem: 1 bolsa por envio até haver embalagem validada · Aceita (Rodada 05)

Cada cor já tem medidas da bolsa embalada. Sem embalagem conjunta comprovada, a cotação com 2+
bolsas é bloqueada (pendência operacional). Modo opcional "um volume por bolsa" descarta
serviços que juntem volumes; só deve ser ligado após o Sandbox.

## D-054 — Seleção de frete por vale assinado com validade curta · Aceita (Rodada 05)

O navegador devolve só CEP + vale HMAC; preço e prazo nunca vêm do cliente. O vale amarra CEPs,
itens, quantidades, medidas, preços e serviço; mudou qualquer um ou venceu, deixa de valer.
O pedido real deverá cotar de novo no provedor antes de cobrar.

## D-055 — CEP e vale do frete no sessionStorage da aba · Aceita (Rodada 05)

Para levar a escolha da sacola ao checkout, só o CEP e o vale ficam na aba (somem ao fechá-la).
Nome, contato e endereço continuam só na memória da página (D-051).

## D-056 — Provedor simulado só para testes · Aceita (Rodada 05)

`MELHOR_ENVIO_ENV=fake` é recusado em produção e fora de banco `*_test`; as opções vêm marcadas
como simulação na API e na tela. Testes automatizados usam respostas HTTP simuladas
determinísticas. Nada disso equivale à homologação no Sandbox real.

## D-057 — Conexão OAuth do Melhor Envio pelo painel · Aceita (Rodada 05.1)

A OWNER inicia em Configurações → Frete; a API gera o state, devolve só a URL oficial
(`/oauth/authorize`, escopo único `shipping-calculate`) e o painel faz redirecionamento real do
navegador. O callback `GET /v1/shipping/melhor-envio/oauth/callback` não usa o cookie do painel
(SameSite=Strict não acompanha o retorno de outro site): a OWNER é identificada pelo state.
docs/MELHOR_ENVIO_OAUTH.md.

## D-058 — States pendentes em memória, bloqueados em produção · Aceita (Rodada 05.1)

Homologação local com uma instância: state de 32 bytes, guardado só como hash, 10 min, uso
único, replay detectado, limites de pendentes. Sem migration para dados temporários. Com
`NODE_ENV=production` a conexão fica bloqueada até haver armazenamento compartilhado e
persistente.

## D-059 — Mesmo armazenamento de tokens; troca substitui só após resposta válida · Aceita (Rodada 05.1)

`exchangeCode` usa o TokenStore e a escrita atômica da renovação, serializada com ela. O par
anterior permanece em qualquer falha (400/401, indisponibilidade, resposta inválida).

## D-060 — Auditoria da conexão no evento `settings_updated` · Aceita (Rodada 05.1)

Para não criar migration nesta rodada, início e retorno da conexão são auditados como
`settings_updated` com `area=melhor_envio_oauth`, `step`, `outcome` e `reason` (sem code, state ou
tokens). Eventos dedicados ficam para antes de produção.

## D-061 — Provedor HTTP simulado para o E2E · Aceita (Rodada 05.1)

`MELHOR_ENVIO_FAKE_HOST` (só com `MELHOR_ENVIO_ENV=fake`, em `http://127.0.0.1:porta`) liga o
cliente HTTP real e o TokenStore a um simulador local, para exercitar no navegador o fluxo
completo sem depender do Melhor Envio. O painel só segue para os hosts oficiais ou para esse
simulador local.

## D-062 — Revalidação da OWNER no callback OAuth · Aceita (Rodada 05.1.1)

O state identifica quem iniciou a conexão, mas não concede autorização permanente. A API consulta
o banco novamente e exige que a administradora continue sendo OWNER ativa antes de concluir a
troca do código. Se não for, nada é trocado nem gravado, o state fica consumido e a auditoria
registra `failure` com `reason=owner_not_active`. Na mesma rodada: recusa explícita no Melhor
Envio passa a ser auditada como `denied` (não `failure`).
