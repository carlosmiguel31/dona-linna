# Gestão administrativa do catálogo (Rodada 01.C)

Painel → **Bolsas**, **Coleções** e **Estoque**. Toda regra é verificada pela API
(`/v1/admin/*`): sessão válida, permissão do papel e CSRF em toda escrita. O painel só
esconde botões — nunca é a barreira de segurança.

## Permissões

| Ação                                                                        | OWNER | MANAGER | VIEWER |
| --------------------------------------------------------------------------- | :---: | :-----: | :----: |
| Ver bolsas, coleções, estoque e histórico                                   |   ✔   |    ✔    |   ✔    |
| Cadastrar/editar/publicar bolsas, cores, fotos e coleções (`catalog:write`) |   ✔   |    ✔    |   —    |
| Movimentar estoque (`inventory:write`)                                      |   ✔   |    ✔    |   —    |
| Administradores                                                             |   ✔   |    —    |   —    |

Negativas geram `access_denied` na auditoria. Alterações geram `product_*`, `variant_*`,
`image_*`, `collection_*`, `inventory_movement_recorded` (quem, quando, o quê; sem dados sensíveis).

## Endpoints (todos com cookie de sessão; escrita exige `x-csrf-token` e Origin permitida)

| Método         | Caminho                                                                               | Permissão       |
| -------------- | ------------------------------------------------------------------------------------- | --------------- |
| GET            | `/v1/admin/products?page&pageSize&q&status&collectionId` (q: nome, slug, código, SKU) | catalog:read    |
| GET            | `/v1/admin/products/:id`                                                              | catalog:read    |
| POST           | `/v1/admin/products` (bolsa em rascunho + 1ª cor + estoque inicial + coleções)        | catalog:write   |
| PATCH          | `/v1/admin/products/:id`                                                              | catalog:write   |
| POST           | `/v1/admin/products/:id/publish` · `/unpublish` · `/deactivate`                       | catalog:write   |
| POST           | `/v1/admin/products/:id/variants` · PATCH `/v1/admin/variants/:id`                    | catalog:write   |
| POST           | `/v1/admin/products/:id/images` (multipart: `alt`, `variantId?`, depois `file`)       | catalog:write   |
| PATCH · DELETE | `/v1/admin/products/:id/images/:imageId`                                              | catalog:write   |
| POST           | `/v1/admin/products/:id/images/:imageId/primary`                                      | catalog:write   |
| PUT            | `/v1/admin/products/:id/images/order`                                                 | catalog:write   |
| GET · POST     | `/v1/admin/collections` · GET · PATCH `/v1/admin/collections/:id`                     | read / write    |
| POST           | `/v1/admin/collections/:id/publish` · `/unpublish` · `/archive`                       | catalog:write   |
| PUT            | `/v1/admin/collections/order` · `/v1/admin/collections/:id/products`                  | catalog:write   |
| POST · DELETE  | `/v1/admin/collections/:id/cover`                                                     | catalog:write   |
| GET            | `/v1/admin/inventory?q&productId&onlyAvailableBelow`                                  | inventory:read  |
| GET            | `/v1/admin/inventory/movements?productId&variantId&type`                              | inventory:read  |
| POST           | `/v1/admin/inventory/movements` + cabeçalho `Idempotency-Key`                         | inventory:write |

Erros: 400 validação · 401 sem sessão · 403 permissão/CSRF/origem · 404 inexistente ·
409 conflito (slug/SKU duplicado, estoque insuficiente, chave de idempotência reutilizada com
outro conteúdo) · 413 arquivo grande. Mensagens nunca expõem SQL ou nomes de constraint.

## Regras de bolsas

- Catálogo exclusivamente de bolsas; preços em centavos inteiros; preço "de" > preço de venda.
- Bolsa nasce **rascunho**; publicar exige ao menos uma cor ativa; desativar não apaga nada.
- Não é possível desativar a última cor ativa de uma bolsa publicada (retire da loja antes).
- SKU único global; cor+modelo único por bolsa (sem diferenciar maiúsculas).
- Peso em gramas e medidas da **embalagem** em milímetros, inteiros e positivos.

## Regras de estoque

- Estoque é sempre **de uma cor (variação)**: físico, reservado, disponível = físico − reservado.
- Tipos manuais: entrada, devolução (+), perda/avaria (−), ajuste (±). "Venda" é reservada aos
  pedidos (rodada de pagamentos) — não há baixa automática nesta rodada.
- UPDATE condicional atômico (`on_hand + Δ >= reserved`): nunca negativo, nunca abaixo do
  reservado, seguro com requisições simultâneas (teste com 10 em paralelo).
- Histórico somente inserção (trigger do banco); correção = nova movimentação.
- `Idempotency-Key` (16–80 caracteres) obrigatória: mesma chave + mesmo conteúdo devolve a
  movimentação original (`Idempotent-Replayed: true`); conteúdo diferente → 409. O painel gera
  uma chave por movimentação e a mantém se a conexão cair.

## Loja

- A loja só mostra bolsas publicadas com cor ativa e coleções publicadas.
- Cache das consultas: 60 s com tag `catalog`. Após cada alteração relevante a API avisa
  `POST <loja>/api/revalidate` (segredo compartilhado `REVALIDATE_SECRET`, comparação em tempo
  constante, lista fechada de tags). Sem o segredo configurado, a rota fica desligada (404) e a
  loja se atualiza em até 60 s.

## E2E (navegador)

`pnpm e2e` executa `scripts/e2e/catalog-flow.mjs`: login → cadastro → rascunho invisível →
foto → publicar → aparece em `/bolsas` e `/bolsas/<slug>` com preço e foto → retirar → some →
sair limpa o login. Usa o Chrome ou Edge instalado (`playwright-core`, sem baixar navegadores).

**Rode só com a API apontando para o banco de TESTE** (`donalinna_test`): o script cria a bolsa
"Bolsa Teste E2E …". Variáveis: `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD` (admin de teste),
`E2E_ADMIN_URL`, `E2E_STORE_URL`, `E2E_BROWSER_CHANNEL=msedge|chrome`, `E2E_SCREENSHOTS`.
