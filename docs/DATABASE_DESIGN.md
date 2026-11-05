# Modelagem inicial do banco de dados

PostgreSQL 17 + Prisma 7.

**Status (Rodada 01.A):** catálogo e estoque **implementados** na migration
`20261104193000_catalog_inventory` (ver §Implementado). As demais entidades continuam como
proposta e entram nas rodadas indicadas no roadmap.

## Implementado na Rodada 01.C — gestão do catálogo

Migration `20261105120000_catalog_admin` (somente aditiva, sem perda de dados; atomicidade,
pré-verificação e recuperação em docs/MIGRATION_01C.md):

- `products.short_description` (≤ 300, não vazia quando presente).
- `product_images.mime_type`, `byte_size`; CHECK de formato da chave (`products/<uuid>.webp`,
  válido para todas as linhas) e de metadados (só `image/webp`, tamanho > 0).
- `collections.cover_image_key`, `cover_image_alt` (ambos ou nenhum); status `archived`.
- `inventory_movements.idempotency_key` única (formato `[A-Za-z0-9_-]{16,80}`).
- Índice único `product_variants (product_id, lower(color), lower(coalesce(model,'')))`.
- Novos eventos de auditoria: `product_*`, `variant_*`, `image_*`, `collection_*`,
  `collections_reordered`, `inventory_movement_recorded`.

## Implementado na Rodada 01.B — administração

Migration `20261104210000_admin_auth` (incremental; não altera dados do catálogo).

| Tabela                         | Observações                                                                                                                                                                                                                |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `admin_users`                  | `email` único e normalizado (CHECK `email = lower(btrim(email))` + formato); `password_hash` Argon2id (CHECK `$argon2id$%`); `role` OWNER/MANAGER/VIEWER; `status` active/disabled; `last_login_at`, `password_changed_at` |
| `admin_sessions`               | `token_hash` (SHA-256, 64 hex, único) — nunca o token; `last_activity_at`, `idle_expires_at` ≤ `expires_at`; `revoked_at` + `revoked_reason` (juntos); `ip`, `user_agent`                                                  |
| `admin_login_throttles`        | Chave = SHA-256 do e-mail normalizado; `failures`, `window_started_at`, `locked_until`, `lock_count`                                                                                                                       |
| `admin_audit_logs`             | `event`, `result`, `request_id`, `ip`, `user_agent`, `metadata` (objeto JSON); somente inserção (trigger)                                                                                                                  |
| `inventory_movements.actor_id` | Agora com FK para `admin_users` (Restrict)                                                                                                                                                                                 |

Trigger `admin_users_require_active_owner_trg` (por instrução, após INSERT/UPDATE/DELETE): se
existir algum administrador, precisa existir ao menos um OWNER ativo — o primeiro cadastrado tem de
ser OWNER e o último OWNER ativo não pode ser removido, rebaixado ou desativado.

## Implementado na Rodada 01.A

| Tabela                                | Observações                                                                                                                                                                                           |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `products`                            | `product_type` é enum com o único valor `bolsa`; `status` draft/active/inactive; `price_cents` base; `compare_at_price_cents`; `reference_code` (identificação comercial, único); SEO; `published_at` |
| `product_variants`                    | SKU único; cor, `color_hex`, `model`; `price_cents` opcional (sobrepõe o do produto); `weight_g`, `height_mm`, `width_mm`, `length_mm` = **bolsa embalada, para frete**                               |
| `product_images`                      | `storage_key` (R2), `alt` obrigatório, `position`, `is_primary`; imagem de variação referencia `(variant_id, product_id)` — FK composta garante que é do mesmo produto                                |
| `collections` / `collection_products` | status draft/published, `position`; vínculo N:N com posição                                                                                                                                           |
| `inventory`                           | `on_hand`, `reserved`; **disponível = on_hand − reserved** (derivado, nunca armazenado)                                                                                                               |
| `inventory_movements`                 | `type` (inbound/adjustment/sale/return/loss), `quantity_delta` ≠ 0, `on_hand_after`, `reason`, `source` (admin/system), `actor_id`, referência da operação; **somente inserção** (trigger)            |
| `stock_reservations`                  | `quantity`, `status` (active/consumed/released/expired), `expires_at`, referência da operação                                                                                                         |

Categorias (`categories`) foram **adiadas**: os filtros pedidos nesta rodada são por coleção e
preço. `actor_id` ainda não tem FK porque `admin_users` nasce na Rodada 01.B.

### Restrições (parte 2 da migration — o Prisma não as descreve)

| Regra                                                              | Constraint                                                                                               |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Slug: `^[a-z0-9]+(-[a-z0-9]+)*$`                                   | `products_slug_format_chk`, `collections_slug_format_chk`                                                |
| Preço > 0; preço "de" > preço; preço de variação > 0               | `products_price_positive_chk`, `products_compare_at_gt_price_chk`, `product_variants_price_positive_chk` |
| Produto ativo exige `published_at`                                 | `products_active_requires_published_at_chk`                                                              |
| SKU `^[A-Z0-9][A-Z0-9-]{1,63}$`; cor hex `#RRGGBB`                 | `product_variants_sku_format_chk`, `product_variants_color_hex_chk`                                      |
| Peso 1–30 000 g; cada dimensão 1–1 000 mm                          | `product_variants_*_range_chk`                                                                           |
| Textos obrigatórios não vazios (nome, descrição, cor, alt, motivo) | `*_not_blank_chk`                                                                                        |
| Uma imagem principal por produto                                   | índice único parcial `product_images_one_primary_per_product_idx`                                        |
| `on_hand ≥ 0`, `reserved ≥ 0`, `reserved ≤ on_hand`                | `inventory_*_chk`                                                                                        |
| Movimentação ≠ 0 e `on_hand_after ≥ 0`; histórico imutável         | `inventory_movements_*_chk`, trigger `inventory_movements_immutable_trg`                                 |
| Reserva > 0 e expira depois de criada                              | `stock_reservations_*_chk`                                                                               |

Verificado: aplicar a migration e comparar o banco com `schema.prisma` resulta em diff vazio — o
Prisma não tentará remover essas restrições em migrations futuras.

### Concorrência de estoque (`apps/api/src/modules/inventory/service.ts`)

- Reserva: `UPDATE inventory SET reserved = reserved + q WHERE ... AND on_hand - reserved >= q`
  — atualização condicional atômica; sem linha afetada = estoque insuficiente (409).
- Movimentação: `UPDATE ... SET on_hand = on_hand + delta WHERE on_hand + delta >= reserved`,
  com o registro em `inventory_movements` na mesma transação.
- Liberação/expiração: `UPDATE stock_reservations ... WHERE status = 'active'` (idempotente).
- Teste real: 20 reservas simultâneas sobre 5 unidades → exatamente 5 confirmadas.

## Proposta original (Rodada 00)

## Convenções

- IDs: `uuid` (v7 quando disponível, ordenável) — nunca IDs sequenciais expostos em URL pública.
- Dinheiro: `Int` em **centavos** (`price_cents`, `total_cents`). Moeda única BRL.
- Peso em **gramas** (`Int`); dimensões em **milímetros** (`Int`).
- Datas em `timestamptz` (UTC); exibição em America/Sao_Paulo.
- `created_at`, `updated_at` em todas as tabelas; exclusão lógica (`archived_at`) onde houver
  histórico comercial.
- Nomes de tabelas em `snake_case` plural (`@@map`).

## Entidades

### Catálogo

| Tabela                | Campos principais                                                                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `products`            | id, slug (único), name, description, material, status (`draft/active/inactive`), product_type (`bolsa`), category_id, seo_title, seo_description, archived_at |
| `product_variants`    | id, product_id, sku (único), color, model, price_cents, compare_at_cents?, weight_g, length_mm, width_mm, height_mm, status                                   |
| `product_images`      | id, product_id, variant_id?, storage_key, alt, width, height, position                                                                                        |
| `categories`          | id, slug, name, position, active                                                                                                                              |
| `collections`         | id, slug, name, description, starts_at?, ends_at?, active                                                                                                     |
| `collection_products` | collection_id, product_id, position                                                                                                                           |

`product_type` restrito a `bolsa` por CHECK constraint na primeira versão.

### Estoque

| Tabela                | Campos principais                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `inventory_items`     | variant_id (PK), on_hand, reserved — CHECK `on_hand >= 0`, `reserved >= 0`, `reserved <= on_hand`                       |
| `stock_reservations`  | id, variant_id, order_id, quantity, status (`active/consumed/released/expired`), expires_at                             |
| `inventory_movements` | id, variant_id, type (`inbound/adjustment/sale/return/release`), quantity (±), reason, actor_id?, order_id?, created_at |

Disponível = `on_hand - reserved`. Reserva:
`UPDATE inventory_items SET reserved = reserved + :q WHERE variant_id = :v AND on_hand - reserved >= :q`
— se 0 linhas afetadas, não há estoque (sem sobrevenda, mesmo com concorrência).

### Clientes

| Tabela               | Campos principais                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `customers`          | id, email (único), name, phone, cpf (criptografado em repouso), marketing_consent, consent_at, anonymized_at |
| `customer_addresses` | id, customer_id, recipient, cep, street, number, complement, district, city, state                           |

### Carrinho e pedidos

| Tabela                 | Campos principais                                                                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `carts`                | id, customer_id?, token (cookie), expires_at                                                                                                                                                                 |
| `cart_items`           | cart_id, variant_id, quantity                                                                                                                                                                                |
| `orders`               | id, number (legível, sequencial interno), customer_id, status, subtotal_cents, discount_cents, shipping_cents, total_cents, coupon_id?, idempotency_key (único), shipping_address (snapshot JSON), placed_at |
| `order_items`          | id, order_id, variant_id, product_name, variant_label, sku, unit_price_cents, quantity, total_cents (snapshot)                                                                                               |
| `order_status_history` | order_id, from_status, to_status, actor, reason, created_at                                                                                                                                                  |

Status do pedido: `pending_payment → paid → preparing → shipped → delivered`; desvios:
`payment_failed`, `cancelled`, `refunded`, `partially_refunded`. Transições validadas em código.

### Pagamentos

| Tabela           | Campos principais                                                                                                                                                                                              |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `payments`       | id, order_id, provider (`mercadopago`), provider_payment_id (único), preference_id, method (`pix/credit_card/...`), installments, status, amount_cents, fee_cents?, net_cents?, raw_status_detail, approved_at |
| `refunds`        | id, payment_id, provider_refund_id, amount_cents, reason, actor_id, status                                                                                                                                     |
| `webhook_events` | id, provider, event_id, topic, payload (JSON), signature_valid, received_at, processed_at, attempts, last_error — UNIQUE(provider, event_id)                                                                   |

### Envios

| Tabela              | Campos principais                                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `shipping_settings` | origin_cep, handling_days, free_shipping_min_cents?, enabled_services (JSON)                                                             |
| `package_boxes`     | id, name, inner dims (mm), weight_g                                                                                                      |
| `shipments`         | id, order_id, provider (`melhorenvio`), service_id, service_name, quoted_cents, label_id, tracking_code, status, posted_at, delivered_at |

### Marketing e conteúdo

| Tabela               | Campos principais                                                                                                                                                |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `coupons`            | id, code (único, case-insensitive), type (`percent/fixed/free_shipping`), value, min_subtotal_cents, starts_at, ends_at, max_uses, max_uses_per_customer, active |
| `coupon_redemptions` | coupon_id, order_id, customer_id                                                                                                                                 |
| `banners`            | id, image_key, alt, link, position, starts_at, ends_at, active                                                                                                   |
| `store_settings`     | chave/valor tipado (dados da loja, contatos, textos de políticas)                                                                                                |

### Administração e auditoria

| Tabela           | Campos principais                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `admin_users`    | id, email, name, password_hash (Argon2id), role (`owner/operator`), totp_secret (criptografado), active, last_login_at |
| `admin_sessions` | id (hash do token), admin_user_id, ip, user_agent, expires_at, revoked_at                                              |
| `audit_logs`     | id, actor_id, action, entity, entity_id, before (JSON), after (JSON), ip, request_id, created_at — somente inserção    |
| `jobs`           | id, type, payload, run_at, attempts, status, last_error (fila simples / outbox)                                        |

## Índices relevantes

`products(slug)`, `products(status, category_id)`, `product_variants(sku)`, `orders(customer_id, placed_at)`,
`orders(status)`, `payments(provider_payment_id)`, `webhook_events(provider, event_id)`,
`stock_reservations(status, expires_at)`, `audit_logs(entity, entity_id)`, busca textual em
`products` (`tsvector` em português) quando o catálogo crescer.

## Backup e recuperação

- Produção: PostgreSQL gerenciado com backup diário + PITR (recuperação a ponto no tempo).
- Cópia lógica (`pg_dump -Fc`) diária para armazenamento **externo** ao provedor do banco, com
  retenção ≥ 30 dias, criptografada.
- **Teste de restauração** mensal documentado (backup não testado não conta).
- Migrations sempre revisadas; `prisma migrate deploy` em produção; nunca `migrate reset`.
