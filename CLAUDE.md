# CLAUDE.md — Dona Linna (e-commerce)

Contexto permanente para o Claude Code que trabalha neste repositório. **Leia também
[`docs/HANDOFF.md`](docs/HANDOFF.md)** (histórico das rodadas e onde paramos) antes de qualquer
tarefa.

## O projeto

Loja virtual brasileira da marca **Dona Linna**. Catálogo da primeira versão: **exclusivamente
bolsas femininas**. Integrações planejadas: Melhor Envio (frete) e Mercado Pago (pagamento). Este
repositório é um projeto **novo e independente**; o Linktree/vitrine (`links-dona-linna`) é outro
projeto e **não deve ser alterado**.

| Parte                    | Pasta                      | Tecnologia                                               | Porta dev        |
| ------------------------ | -------------------------- | -------------------------------------------------------- | ---------------- |
| Loja                     | `apps/storefront`          | Next.js 16 (App Router)                                  | 3000             |
| Painel administrativo    | `apps/admin`               | React 19 + Vite (rotas por hash, ex.: `#/configuracoes`) | 5173             |
| API                      | `apps/api`                 | Fastify 5 + Prisma 7 + Zod 4                             | 3333             |
| Contratos compartilhados | `packages/shared`          | TypeScript + Zod                                         | —                |
| Banco                    | `infra/docker-compose.yml` | PostgreSQL 17 em Docker                                  | **5433** no host |

Requisitos: **Node 24.x** e **pnpm 10.34.x** (`packageManager: pnpm@10.34.9`). Ambiente principal
do dono: **Windows** (PowerShell). A porta 5432 do Windows pertence a outro projeto — não usar.

## Como trabalhamos (regras do dono — obrigatórias)

- O trabalho é feito em **rodadas** definidas por prompts (megaprompts). **Nunca avance para a
  próxima rodada sem aprovação humana explícita.** Cada rodada termina com relatório, testes reais
  e classificação (APROVÁVEL / APROVÁVEL COM RESSALVAS / REPROVADO ou BLOQUEADO).
- Antes de alterar: inspecionar o código e a documentação; **não presumir** que arquivos, métodos
  ou endpoints existem. Para APIs externas, usar **só a documentação oficial** e não inventar
  endpoints, parâmetros, escopos ou contratos.
- **Segredos:** nunca exibir, registrar em log, commitar ou pedir que colem tokens/senhas na
  conversa. Nunca mostrar conteúdo de arquivos `.env`. Nada de segredo em `NEXT_PUBLIC_*` ou no
  navegador. `pnpm check:secrets` precisa passar na entrega.
- **Dados:** nada de dados comerciais fictícios apresentados como reais; simulações sempre marcadas
  como simulação. Testes destrutivos só em bancos cujo nome termina em `_test`; E2E só em
  `donalinna_test`.
- **Banco:** nunca `prisma migrate reset`, `prisma db push` nem `docker compose down -v`. Não
  alterar migrations existentes; migration nova só se for realmente necessária.
- **Git:** commits temáticos; não reescrever histórico (sem amend/rebase/reset de commits
  entregues); **não fazer push** sem autorização; não usar `git add .` às cegas nem `git clean`;
  não tocar em arquivos não rastreados sem identificar a origem.
- **Externo:** não acessar provedores reais (Melhor Envio produção, Mercado Pago real), não fazer
  deploy e não usar APIs pagas sem autorização. Sandbox real do Melhor Envio só na Rodada 05.2 e
  só depois da aprovação do pré-flight.
- Não interferir em outros projetos do dono (StackRush, Stack-Bot, Base-Faturados etc.).
- Não declarar uma integração externa "homologada" só porque testes com mocks passaram.
- Se um comando não puder ser executado, dizer exatamente por quê; nunca apresentar um teste
  alternativo como equivalente.
- Idioma: comunicação, documentação e mensagens em **português do Brasil**.
- Ao fim de `pnpm build`, apagar `apps/storefront/AGENTS.md` se o Next o gerar.

## Comandos principais

```powershell
pnpm install --frozen-lockfile
pnpm db:up                 # PostgreSQL da Dona Linna (127.0.0.1:5433), valida infra/.env × apps/api/.env
pnpm db:migrate:deploy     # aplica as migrations versionadas
pnpm dev                   # loja :3000, painel :5173, API :3333
pnpm check                 # format:check + lint + typecheck + test + build
pnpm test                  # unitários (shared, api, admin, storefront) + test:scripts
pnpm test:integration      # integração contra PostgreSQL real (TEST_DATABASE_URL *_test)
pnpm check:secrets         # nenhum arquivo sensível versionável
pnpm e2e:shipping | e2e:cart | e2e:commercial | e2e:melhorenvio-oauth   # E2E (provedor simulado)
pnpm melhorenvio:token status|set|refresh   # nunca imprime o token
```

Detalhes: `README.md`, `docs/LOCAL_DATABASE.md`, cabeçalho de cada script em `scripts/e2e/`.

## Mapa da documentação

- `docs/DEVELOPMENT_ROADMAP.md` — rodadas concluídas, pendências e próximas rodadas (06–11).
- `docs/DECISIONS.md` — decisões arquiteturais D-001…D-062 (não reescrever decisões aceitas).
- `docs/SECURITY.md` — regras de segurança por área.
- `docs/SHIPPING.md` e `docs/MELHOR_ENVIO_OAUTH.md` — frete e conexão OAuth do Melhor Envio.
- `docs/CHECKOUT.md` — sacola/checkout (sem pedido/pagamento ainda).
- `docs/ADMIN_ACCESS.md`, `docs/ADMIN_CATALOG.md`, `docs/COMMERCIAL_ADMIN.md` — painel.
- `docs/DATABASE_DESIGN.md`, `docs/LOCAL_DATABASE.md`, `docs/MEDIA_STORAGE.md`,
  `docs/STOREFRONT.md`, `docs/SYSTEM_ARCHITECTURE.md`, `docs/PRODUCT_REQUIREMENTS.md`.
