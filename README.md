# Dona Linna — E-commerce de bolsas femininas

Monorepo da loja virtual própria da Dona Linna. **Catálogo da primeira versão: exclusivamente bolsas.**

> Estado atual: **Rodada 01.B** — catálogo público (somente leitura) e autenticação administrativa
> (login, sessões, papéis, auditoria). Ainda não há cadastro de bolsas no admin, carrinho, checkout,
> pagamentos nem frete. Nada disso é simulado.

## Estrutura

```
dona-linna/
├─ apps/
│  ├─ storefront/   Next.js 16 (App Router) — loja pública, SSR/SSG para SEO   :3000
│  ├─ admin/        React 19 + Vite 8 — painel administrativo (SPA, noindex)   :5173
│  └─ api/          Fastify 5 + Prisma 7 + PostgreSQL — regras de negócio      :3333
├─ packages/
│  └─ shared/       Schemas Zod, dinheiro em centavos, CEP, tipos e códigos de erro
├─ infra/           Docker Compose (PostgreSQL local)
├─ scripts/         Utilitários multiplataforma (limpeza, verificação de segredos)
└─ docs/            Documentação técnica e de produto
```

## Requisitos (Windows)

- Node.js **24 LTS** (`node -v` → `v24.x`)
- pnpm **10.34+** — habilite com `corepack enable` (o `packageManager` do package.json fixa a versão)
- Docker Desktop (para o PostgreSQL local)
- Git

## Primeira execução (PowerShell, na pasta do projeto)

```powershell
corepack enable
pnpm install

# Variáveis de ambiente locais (nunca versionadas)
Copy-Item infra\.env.example infra\.env
Copy-Item apps\api\.env.example apps\api\.env
Copy-Item apps\storefront\.env.example apps\storefront\.env.local
Copy-Item apps\admin\.env.example apps\admin\.env.local
# Edite infra\.env e apps\api\.env: use a MESMA senha nos dois arquivos.

pnpm db:up               # sobe o PostgreSQL da Dona Linna em 127.0.0.1:5433
pnpm db:migrate:deploy   # aplica as migrations versionadas
pnpm dev                 # storefront :3000, admin :5173, api :3333
```

Verificações: http://127.0.0.1:3333/health/ready e http://127.0.0.1:3333/v1/store/products.
Banco, migrations e testes de integração no Windows: [`docs/LOCAL_DATABASE.md`](docs/LOCAL_DATABASE.md).

## API pública do catálogo (somente leitura)

| Método e rota                              | Descrição                                                                                                                                                                                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /v1/store/products`                   | Bolsas publicadas. Query: `page`, `pageSize` (≤ 48), `q` (sem acentos/maiúsculas), `collection`, `color`, `minPriceCents`, `maxPriceCents`, `sort` (`featured`/`newest`/`price_asc`/`price_desc`/`name_asc`/`collection`), `availability` (`all`/`in_stock`), `featured` |
| `GET /v1/store/products/:slug`             | Detalhe da bolsa (404 se não publicada)                                                                                                                                                                                                                                  |
| `GET /v1/store/products/:slug/related`     | Até 4 bolsas que compartilham coleção publicada (vazio se não houver)                                                                                                                                                                                                    |
| `GET /v1/store/facets`                     | Cores e faixa de preço das bolsas visíveis (`collection` opcional)                                                                                                                                                                                                       |
| `GET /v1/store/collections`                | Coleções publicadas com contagem de bolsas visíveis                                                                                                                                                                                                                      |
| `GET /v1/store/collections/:slug`          | Detalhe da coleção                                                                                                                                                                                                                                                       |
| `GET /v1/store/collections/:slug/products` | Bolsas da coleção (mesmos filtros; ordem padrão = a do painel)                                                                                                                                                                                                           |

| `GET /v1/store/banners?placement=` | Banners publicados e vigentes (`home_hero` ou `home_secondary`), até 5 |
| `GET /v1/store/settings` | Configurações públicas e páginas institucionais publicadas |
| `GET /v1/store/pages/:key` | Página institucional publicada (404 se rascunho) |
| `GET /v1/store/campaigns/:slug` | Campanha ativa e no período (404 fora disso); `/products` lista as bolsas |

| `GET /v1/shipping/melhor-envio/oauth/callback` | Retorno da autorização do Melhor Envio (state de uso único; redireciona ao painel sem code/state) |
| `POST /v1/store/shipping/quote` | Frete por CEP (só CEP + itens; Melhor Envio no servidor; vale assinado por modalidade; limite por IP) |
| `POST /v1/store/checkout/quote` | Cotação da sacola (preços, estoque e prévia de cupom do servidor; sem gravar nada; limite por IP) |

Respostas: `{ data }` ou `{ data, pagination }`; erros: `{ error: { code, message, requestId } }`.

## API administrativa (sessão por cookie + CSRF)

| Método e rota                                                                                                       | Permissão                  |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `POST /v1/admin/auth/login`                                                                                         | pública (origem do painel) |
| `GET /v1/admin/auth/session` · `POST /v1/admin/auth/logout`                                                         | sessão                     |
| `GET /v1/admin/auth/sessions` · `POST /v1/admin/auth/sessions/revoke-others` · `DELETE /v1/admin/auth/sessions/:id` | sessão (só as próprias)    |
| `GET /v1/admin/catalog/summary`                                                                                     | `catalog:read`             |
| `GET /v1/admin/admins` · `PATCH /v1/admin/admins/:id`                                                               | `admins:manage` (OWNER)    |
| `GET /v1/admin/banners`, `/campaigns`, `/coupons` (e `/:id`)                                                        | `marketing:read`           |
| `POST`/`PATCH`/`PUT` em banners, campanhas e cupons (publicar, ordenar, imagens, ativar, arquivar)                  | `marketing:write`          |
| `GET /v1/admin/settings` · `GET /v1/admin/pages` (e `/:key`)                                                        | `settings:read`            |
| `PUT /v1/admin/settings` · `PATCH /v1/admin/pages/:key` · `POST …/publish` · `POST …/unpublish`                     | `settings:write` (OWNER)   |
| `GET /v1/admin/shipping/status`                                                                                     | `settings:write` (OWNER)   |
| `POST /v1/admin/shipping/oauth/start`                                                                               | `settings:write` (OWNER)   |

Guia: [`docs/ADMIN_ACCESS.md`](docs/ADMIN_ACCESS.md). Segurança: `docs/SECURITY.md` §7.

## Comandos

| Comando                      | O que faz                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------ |
| `pnpm dev`                   | Todas as aplicações em modo desenvolvimento                                          |
| `pnpm dev:api`               | Só a API (também `dev:storefront`, `dev:admin`)                                      |
| `pnpm typecheck`             | Verificação de tipos em todos os pacotes                                             |
| `pnpm lint`                  | ESLint (zero avisos tolerados)                                                       |
| `pnpm format:check`          | Prettier                                                                             |
| `pnpm test`                  | Testes (Vitest)                                                                      |
| `pnpm build`                 | Build de produção de todos os pacotes                                                |
| `pnpm check`                 | Tudo acima em sequência                                                              |
| `pnpm check:secrets`         | Procura `.env` reais, chaves privadas e tokens no projeto                            |
| `pnpm db:up/db:down`         | Liga/desliga o PostgreSQL local                                                      |
| `pnpm clean`                 | Remove builds e o cliente Prisma gerado                                              |
| `pnpm e2e:seed`              | Vitrine de TESTE (só com a API no `donalinna_test`)                                  |
| `pnpm e2e`                   | Fluxo painel → vitrine no navegador (idem)                                           |
| `pnpm e2e:commercial`        | Fluxo de banner painel → home no navegador (idem)                                    |
| `pnpm e2e:banner-upload`     | Upload de imagens de banner pelo seletor nativo (idem)                               |
| `pnpm e2e:cart`              | Sacola e checkout no navegador, sem pedido (idem)                                    |
| `pnpm e2e:shipping`          | Frete na sacola e no checkout com provedor SIMULADO (idem)                           |
| `pnpm melhorenvio:token`     | `status` / `set` / `refresh` do token do Melhor Envio (nunca imprime o token)        |
| `pnpm e2e:melhorenvio-oauth` | Conexão OAuth no navegador contra provedor HTTP SIMULADO (ver o cabeçalho do script) |

## Documentação

Comece por [`docs/PROJECT_OVERVIEW.md`](docs/PROJECT_OVERVIEW.md). Vitrine:
[`docs/STOREFRONT.md`](docs/STOREFRONT.md). Administração comercial:
[`docs/COMMERCIAL_ADMIN.md`](docs/COMMERCIAL_ADMIN.md). Sacola e checkout:
[`docs/CHECKOUT.md`](docs/CHECKOUT.md). Frete: [`docs/SHIPPING.md`](docs/SHIPPING.md) e conexão OAuth:
[`docs/MELHOR_ENVIO_OAUTH.md`](docs/MELHOR_ENVIO_OAUTH.md). Decisões estão em
[`docs/DECISIONS.md`](docs/DECISIONS.md) e o plano de rodadas em
[`docs/DEVELOPMENT_ROADMAP.md`](docs/DEVELOPMENT_ROADMAP.md).

## Independência do Linktree

Este projeto é **independente** de `links-dona-linna` (o Linktree atual). Nenhum código, histórico
Git, bundle ou migração antiga foi reaproveitado; do Linktree foram apenas **lidos** os tokens de
identidade visual, documentados em `docs/DESIGN_DIRECTION.md`.
