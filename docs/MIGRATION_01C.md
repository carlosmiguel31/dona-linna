# Migration da Rodada 01.C — atomicidade e recuperação

Migration: `apps/api/prisma/migrations/20261105120000_catalog_admin/migration.sql`
(revisão 01.C.1, feita **antes** da primeira aplicação no PostgreSQL 17 do Windows).

## 1. Como o Prisma Migrate 7.10.1 executa o arquivo

- `prisma migrate deploy` usa o **schema engine nativo** (processo filho do CLI). O build WASM
  aparece no pacote apenas como referência de versão.
- O engine envia o arquivo **inteiro** ao PostgreSQL. Evidência prática: as migrations da 01.A e
  da 01.B contêm funções `$$ … ; … $$` e foram aplicadas com sucesso no seu Windows; um executor
  que dividisse o arquivo por `;` quebraria essas funções.
- Pelo protocolo do PostgreSQL, vários comandos numa única mensagem _Query_ rodam como **uma
  transação implícita**: qualquer erro desfaz todos — inclusive `ALTER TYPE … ADD VALUE`, que é
  transacional desde o PostgreSQL 12.

### Por que o arquivo NÃO tem `BEGIN`/`COMMIT`

Testado no PostgreSQL 17.11: com `BEGIN` explícito, uma falha deixa a conexão em
_"current transaction is aborted"_, e o próximo comando na mesma conexão — o registro da falha
que o Prisma grava em `_prisma_migrations` — também é recusado. Ou seja, os comandos explícitos
não acrescentam atomicidade e atrapalham a recuperação.

### Defesas adicionais (para qualquer forma de execução)

1. **Pré-verificação no início do arquivo** (bloco `DO $preflight$`): se houver variações
   repetidas por cor+modelo ou fotos com chave fora do formato, aborta **antes de qualquer
   alteração**, com a lista dos SKUs e a dica de correção.
2. **Comandos idempotentes** (`ADD VALUE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`,
   `CREATE INDEX IF NOT EXISTS`, `DROP CONSTRAINT IF EXISTS` + `ADD`): se a aplicação for
   interrompida fora de uma transação, reaplicar conclui o trabalho sem erro.
3. Os novos valores de enum **não são usados** no mesmo arquivo (o PostgreSQL proíbe usar um
   valor adicionado na mesma transação).

O schema resultante é **idêntico** ao da versão anterior do arquivo. A única diferença é
intencional: a regra de formato da chave de foto passa a valer para todas as linhas (`NOT VALID`
removido), porque a pré-verificação garante que não há linhas antigas fora do formato.

## 2. Testes (PostgreSQL 17.11 — mesma versão do Windows — e 16)

| Cenário                                                  | Resultado                                                            |
| -------------------------------------------------------- | -------------------------------------------------------------------- |
| Banco sem conflitos                                      | aplica tudo; drift zero contra `schema.prisma`                       |
| Reaplicar sobre banco já migrado                         | sem erro e sem mudança (idempotente)                                 |
| Variações duplicadas (`Preto` / `preto`)                 | erro com a lista dos SKUs; schema **inalterado**; conexão utilizável |
| Foto com chave fora do formato                           | erro antes de alterar o schema                                       |
| Falha inesperada no meio do script                       | tudo desfeito, inclusive os valores de enum                          |
| Execução comando a comando interrompida (pior caso)      | reaplicar conclui; schema idêntico ao de uma aplicação limpa         |
| Fluxo Prisma: falha → `resolve --rolled-back` → `deploy` | registrada como falha (P3009), recuperada, drift zero                |
| Suíte de integração da API sobre o banco migrado         | 162/162                                                              |

Teste automatizado no repositório: `apps/api/tests/integration/migration-01c.test.ts`. Ele roda
num **schema temporário dentro do banco `_test`**, apagado ao final; nenhum outro banco é criado
ou tocado.

Referência da versão original (a que a revisão apontou): aplicada comando a comando, ela
deixava enums e colunas criados e o índice faltando quando havia duplicatas.

## 3. Antes de aplicar (somente leitura)

```powershell
pnpm db:preflight:01c            # banco de desenvolvimento
pnpm db:preflight:01c -- test    # banco de teste
```

Mostra a versão do servidor, o estado das migrations e eventuais bloqueios. Saída `0` = pode
aplicar.

## 4. Recuperação, se o deploy falhar

O Prisma registra a migration como **falha** (`P3009` nos deploys seguintes). O schema não foi
alterado (transação desfeita). Procedimento:

1. Veja o motivo: `pnpm db:preflight:01c` (lista SKUs e fotos com problema).
2. Corrija o dado (seção 5).
3. Marque a tentativa como revertida:
   `pnpm --filter @dona-linna/api exec prisma migrate resolve --rolled-back 20261105120000_catalog_admin`
4. Aplique de novo: `pnpm db:migrate:deploy`
5. Confira: `pnpm db:status` e `pnpm db:preflight:01c` (deve dizer "já está aplicada").

Se por qualquer motivo o schema tiver ficado parcial, o passo 4 conclui o que faltar, porque
todos os comandos são idempotentes. **Nunca** use `migrate reset`, `db push` ou apague o volume.

## 5. Corrigindo os dados bloqueantes

**Variações repetidas** (mesma bolsa, mesma cor e mesmo modelo, sem diferenciar maiúsculas):
decida qual é a correta e diferencie a outra pelo modelo (ou pela cor). Exemplo para o SKU
indicado pelo verificador:

```powershell
docker compose -f infra/docker-compose.yml --env-file infra/.env exec postgres `
  psql -U donalinna -d donalinna_dev -c "UPDATE product_variants SET model = 'Média' WHERE sku = 'SKU-INDICADO';"
```

**Fotos antigas** (chave fora de `products/<uuid>.webp`): não existiam rotas de envio de fotos
antes da 01.C, então essas linhas só podem ter sido inseridas manualmente. Anote os IDs listados
e remova as linhas (o arquivo da foto, se existir, deve ser reenviado pelo painel depois):

```powershell
docker compose -f infra/docker-compose.yml --env-file infra/.env exec postgres `
  psql -U donalinna -d donalinna_dev -c "DELETE FROM product_images WHERE id = 'ID-INDICADO';"
```
