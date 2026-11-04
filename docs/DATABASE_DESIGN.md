# Modelagem inicial do banco de dados

PostgreSQL 17 + Prisma 7. **Na Rodada 00 o `schema.prisma` não tem modelos**: esta é a proposta a
ser revisada e aprovada antes de virar migration (Rodada 01 em diante).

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
