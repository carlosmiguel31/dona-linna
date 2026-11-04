# PostgreSQL local, migrations e testes de integração (Windows)

Guia para reproduzir no Windows tudo o que a Rodada 01.A validou: banco via Docker, migrations
versionadas, Prisma Client, comunicação API ↔ banco e testes de integração com banco real.

> **Nunca** use `prisma db push` neste projeto: o banco só muda por migrations versionadas em
> `apps/api/prisma/migrations`. Nenhum comando abaixo apaga volumes ou bancos.

## 1. Pré-requisitos

- Docker Desktop em execução (`docker info` sem erro)
- Node.js 24 e pnpm (`corepack enable`)
- Dependências instaladas: `pnpm install` na raiz

## 2. Variáveis de ambiente (PowerShell, na raiz do projeto)

```powershell
Copy-Item infra\.env.example infra\.env               # se ainda não existir
Copy-Item apps\api\.env.example apps\api\.env         # se ainda não existir
```

Edite os dois arquivos e use **a mesma senha** em `POSTGRES_PASSWORD` (infra) e em
`DATABASE_URL` / `TEST_DATABASE_URL` (api). Os arquivos `.env` não são versionados.

## 3. Subir o PostgreSQL

```powershell
pnpm db:up
docker compose -f infra/docker-compose.yml ps        # aguarde STATUS "healthy"
```

Na **primeira** inicialização do volume, `infra/postgres/init/01-create-test-database.sql` cria
também o banco `donalinna_test`. Se o volume já existia antes desta rodada, crie-o uma vez:

```powershell
docker compose -f infra/docker-compose.yml exec postgres createdb -U donalinna donalinna_test
```

## 4. Aplicar as migrations e gerar o Prisma Client

```powershell
pnpm db:migrate:deploy      # prisma migrate deploy (banco de desenvolvimento)
pnpm db:status              # deve dizer: "Database schema is up to date!"
pnpm db:generate
```

Verificação de drift (o banco precisa bater exatamente com `schema.prisma`):

```powershell
cd apps\api
pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
cd ..\..
```

Saída esperada: `-- This is an empty migration.` (código de saída 0).

## 5. Comunicação API ↔ banco

```powershell
pnpm dev:api
# em outro terminal:
curl http://127.0.0.1:3333/health/ready          # {"status":"ready","checks":{"database":"up"}}
curl http://127.0.0.1:3333/v1/store/products      # {"data":[],"pagination":{...}} com banco vazio
```

## 6. Testes de integração (banco real)

```powershell
pnpm test:integration
```

O setup aplica as migrations com `prisma migrate deploy` em `donalinna_test` e **recusa** rodar
se o nome do banco não terminar em `_test` (os testes limpam as tabelas entre execuções).
Resultado esperado: **67 testes aprovados** em 3 arquivos (restrições do banco, estoque e
concorrência, rotas do catálogo).

## 7. Parar

```powershell
pnpm db:down        # para o container; o volume (dados) é preservado
```

## Problemas comuns

| Sintoma                                        | Causa provável                                      | Solução                                   |
| ---------------------------------------------- | --------------------------------------------------- | ----------------------------------------- |
| `P1001 Can't reach database server`            | container parado ou porta ocupada                   | `pnpm db:up`; verifique `POSTGRES_PORT`   |
| `password authentication failed`               | senhas diferentes em `infra/.env` e `apps/api/.env` | iguale as senhas                          |
| `Recusado: o banco ... não termina em "_test"` | `TEST_DATABASE_URL` apontando para o banco de dev   | use `.../donalinna_test`                  |
| `database "donalinna_test" does not exist`     | volume criado antes desta rodada                    | comando `createdb` da seção 3             |
| Prisma não baixa os engines                    | proxy/firewall bloqueando `binaries.prisma.sh`      | libere o domínio ou use rede sem bloqueio |
