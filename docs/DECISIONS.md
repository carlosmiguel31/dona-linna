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
