# Dona Linna — E-commerce de bolsas femininas

Monorepo da loja virtual própria da Dona Linna. **Catálogo da primeira versão: exclusivamente bolsas.**

> Estado atual: **Rodada 00 — fundação técnica**. Ainda não há catálogo, carrinho, checkout,
> pagamentos ou frete. Nada disso é simulado.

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

pnpm db:up        # sobe o PostgreSQL em 127.0.0.1:5432
pnpm dev          # storefront :3000, admin :5173, api :3333
```

Verificações: http://127.0.0.1:3333/health/live e http://127.0.0.1:3333/health/ready

## Comandos

| Comando              | O que faz                                                 |
| -------------------- | --------------------------------------------------------- |
| `pnpm dev`           | Todas as aplicações em modo desenvolvimento               |
| `pnpm dev:api`       | Só a API (também `dev:storefront`, `dev:admin`)           |
| `pnpm typecheck`     | Verificação de tipos em todos os pacotes                  |
| `pnpm lint`          | ESLint (zero avisos tolerados)                            |
| `pnpm format:check`  | Prettier                                                  |
| `pnpm test`          | Testes (Vitest)                                           |
| `pnpm build`         | Build de produção de todos os pacotes                     |
| `pnpm check`         | Tudo acima em sequência                                   |
| `pnpm check:secrets` | Procura `.env` reais, chaves privadas e tokens no projeto |
| `pnpm db:up/db:down` | Liga/desliga o PostgreSQL local                           |
| `pnpm clean`         | Remove builds e o cliente Prisma gerado                   |

## Documentação

Comece por [`docs/PROJECT_OVERVIEW.md`](docs/PROJECT_OVERVIEW.md). Decisões estão em
[`docs/DECISIONS.md`](docs/DECISIONS.md) e o plano de rodadas em
[`docs/DEVELOPMENT_ROADMAP.md`](docs/DEVELOPMENT_ROADMAP.md).

## Independência do Linktree

Este projeto é **independente** de `links-dona-linna` (o Linktree atual). Nenhum código, histórico
Git, bundle ou migração antiga foi reaproveitado; do Linktree foram apenas **lidos** os tokens de
identidade visual, documentados em `docs/DESIGN_DIRECTION.md`.
