# PostgreSQL local, migrations e testes de integração (Windows)

Guia para reproduzir no Windows tudo o que a Rodada 01.A validou: banco via Docker, migrations
versionadas, Prisma Client, comunicação API ↔ banco e testes de integração com banco real.

> **Nunca** use `prisma db push` neste projeto: o banco só muda por migrations versionadas em
> `apps/api/prisma/migrations`. Nenhum comando abaixo apaga volumes ou bancos.

## 1. Pré-requisitos

- Docker Desktop em execução (`docker info` sem erro)
- Node.js 24 e pnpm (`corepack enable`)
- Dependências instaladas: `pnpm install` na raiz

## 2. Porta exclusiva da Dona Linna

O PostgreSQL da Dona Linna usa **127.0.0.1:5433 no Windows** e **5432 dentro do container**.
A porta 5432 do host costuma estar ocupada por PostgreSQL de outros projetos; usar a mesma porta
faz o Prisma conectar no banco **errado** (foi o caso do erro P1000 na homologação da 01.A).

Antes de subir, confirme que a 5433 está livre (os comandos só leem; não param nada):

```powershell
Get-NetTCPConnection -LocalPort 5433 -State Listen -ErrorAction SilentlyContinue   # sem saída = livre
docker ps --filter "publish=5433" --format "{{.Names}}"                           # sem saída = livre
```

Se a 5433 estiver ocupada, escolha outra porta livre e use-a em `POSTGRES_PORT` **e** nas duas URLs
de `apps/api/.env`. Não pare serviços de outros projetos.

## 3. Variáveis de ambiente (PowerShell, na raiz do projeto)

```powershell
Copy-Item infra\.env.example infra\.env               # se ainda não existir
Copy-Item apps\api\.env.example apps\api\.env         # se ainda não existir
```

Defina uma senha própria (não use `TROQUE_ESTA_SENHA`) **antes da primeira inicialização** do
volume — depois disso a senha fica gravada no banco. Use só letras e números (evita codificação na
URL). Gerar uma senha aleatória (gerador criptográfico do Node):

```powershell
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"   # 48 caracteres hexadecimais
```

Use a mesma senha e a mesma porta em `infra/.env` (`POSTGRES_PASSWORD`, `POSTGRES_PORT`) e em
`apps/api/.env` (`DATABASE_URL`, `TEST_DATABASE_URL`). Depois verifique — o comando nunca exibe a
senha:

```powershell
pnpm db:check-env
```

`db:up`, `db:migrate:deploy`, `db:status` e `test:integration` executam essa verificação antes e
**não fazem nada** se a configuração estiver incoerente (porta, usuário ou senha divergentes, banco
de teste sem `_test`, dev e teste no mesmo banco, senha de exemplo).

## 4. Subir o PostgreSQL e verificar a identidade do banco

```powershell
pnpm db:up
pnpm db:ps                                                    # aguarde STATUS "healthy"
pnpm db:port                                                  # deve mostrar 127.0.0.1:5433
docker ps --filter "publish=5433" --format "{{.Names}}"       # deve mostrar só: dona-linna-postgres-1
docker compose -f infra/docker-compose.yml --env-file infra/.env exec postgres `
  psql -U donalinna -d postgres -tA -c "SHOW server_version;" -c "SELECT datname FROM pg_database WHERE datname LIKE 'donalinna%' ORDER BY 1;"
```

Esperado na última linha: versão `17.x`, seguida de `donalinna_dev` e `donalinna_test`.
Só prossiga para as migrations depois dessas quatro confirmações.

Na **primeira** inicialização do volume, `infra/postgres/init/01-create-test-database.sql` cria
também o banco `donalinna_test`. Se ele não aparecer (volume criado antes desta rodada), crie-o
uma vez:

```powershell
docker compose -f infra/docker-compose.yml --env-file infra/.env exec postgres createdb -U donalinna donalinna_test
```

## 5. Aplicar as migrations e gerar o Prisma Client

```powershell
pnpm db:migrate:deploy      # prisma migrate deploy (banco de desenvolvimento)
pnpm db:status              # deve citar 127.0.0.1:5433 e dizer "Database schema is up to date!"
pnpm db:generate
```

Verificação de drift (o banco precisa bater exatamente com `schema.prisma`):

```powershell
cd apps\api
pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
cd ..\..
```

Saída esperada: `-- This is an empty migration.` (código de saída 0).

## 6. Comunicação API ↔ banco

```powershell
pnpm dev:api
# em outro terminal:
curl http://127.0.0.1:3333/health/ready          # {"status":"ready","checks":{"database":"up"}}
curl http://127.0.0.1:3333/v1/store/products      # {"data":[],"pagination":{...}} com banco vazio
```

## 7. Testes de integração (banco real)

```powershell
pnpm test:integration
```

O setup aplica as migrations com `prisma migrate deploy` em `donalinna_test` e **recusa** rodar
se o nome do banco não terminar em `_test` (os testes limpam as tabelas entre execuções).
Resultado esperado: **67 testes aprovados** em 3 arquivos (restrições do banco, estoque e
concorrência, rotas do catálogo).

## 8. Parar

```powershell
pnpm db:down        # para o container da Dona Linna; o volume (dados) é preservado
# NUNCA use "docker compose down -v" (apaga o volume) nem "prisma migrate reset".
```

## Problemas comuns

| Sintoma                                        | Causa provável                                      | Solução                                   |
| ---------------------------------------------- | --------------------------------------------------- | ----------------------------------------- |
| `P1001 Can't reach database server`            | container parado ou porta ocupada                   | `pnpm db:up`; verifique `POSTGRES_PORT`   |
| `password authentication failed`               | senhas diferentes em `infra/.env` e `apps/api/.env` | iguale as senhas                          |
| `Recusado: o banco ... não termina em "_test"` | `TEST_DATABASE_URL` apontando para o banco de dev   | use `.../donalinna_test`                  |
| `database "donalinna_test" does not exist`     | volume criado antes desta rodada                    | comando `createdb` da seção 3             |
| Prisma não baixa os engines                    | proxy/firewall bloqueando `binaries.prisma.sh`      | libere o domínio ou use rede sem bloqueio |
