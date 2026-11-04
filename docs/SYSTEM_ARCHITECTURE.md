# Arquitetura do sistema

## 1. Visão geral

Monólito modular, em monorepo pnpm, com três aplicações e um pacote compartilhado. **Sem
microserviços**: o porte inicial não justifica a complexidade operacional.

```
            Navegador do cliente                    Navegador do admin
                    │                                       │
        ┌───────────▼───────────┐               ┌───────────▼───────────┐
        │ storefront (Next.js)  │               │  admin (React + Vite) │
        │ SSR/SSG, SEO, carrinho│               │  SPA estática, noindex│
        └───────────┬───────────┘               └───────────┬───────────┘
                    │ HTTP/JSON                             │ HTTP/JSON (cookie de sessão)
                    └──────────────────┬────────────────────┘
                            ┌──────────▼──────────┐
       Webhooks ──────────► │   api (Fastify 5)   │ ──► Mercado Pago API
   (Mercado Pago,           │  regras de negócio  │ ──► Melhor Envio API
    Melhor Envio)           │  Prisma 7 + Zod     │ ──► Cloudflare R2 (S3)
                            └──────────┬──────────┘
                                       │
                               ┌───────▼───────┐
                               │ PostgreSQL 17 │
                               └───────────────┘
```

## 2. Aplicações e responsabilidades

| Módulo            | Responsabilidade                                                                 | Não faz                                               |
| ----------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `apps/storefront` | Páginas públicas, SEO (metadata, sitemap, JSON-LD), carrinho, início do checkout | Não calcula preço/frete final; não confirma pagamento |
| `apps/admin`      | Interface de gestão da loja                                                      | Não acessa o banco; tudo passa pela API               |
| `apps/api`        | Preços, estoque, pedidos, pagamentos, frete, auth, auditoria, webhooks           | Não renderiza páginas                                 |
| `packages/shared` | Schemas Zod, dinheiro (centavos), CEP, códigos de erro, constantes de escopo     | Sem dependências de runtime além do Zod               |
| `infra`           | Docker Compose de desenvolvimento (PostgreSQL)                                   | Não é configuração de produção                        |

### Organização interna da API (a partir da Rodada 01)

```
apps/api/src/
  config/      env validado (Zod)
  lib/         banco, logger, utilitários
  plugins/     erros, auth, rate limit específico
  modules/
    catalog/   produtos, variações, categorias, coleções, imagens
    inventory/ estoque, reservas, movimentações
    cart/      carrinho e revalidação de preços
    orders/    criação idempotente, máquina de estados
    payments/  Mercado Pago: preferência, webhook, conciliação, reembolso
    shipping/  Melhor Envio: cotação, etiqueta, rastreio
    customers/ clientes e solicitações LGPD
    admin/     usuários, papéis, sessões, auditoria
    marketing/ cupons, promoções, banners
    reports/   relatórios
  routes/      composição das rotas públicas (/v1/store/*) e admin (/v1/admin/*)
```

Cada módulo expõe: `schemas.ts` (Zod), `service.ts` (regra de negócio, testável sem HTTP),
`routes.ts` (HTTP fino). Regras financeiras e de estoque ficam **só** em `service.ts`.

## 3. Estratégia de SEO e indexação

- Páginas de produto renderizadas no servidor (SSG + revalidação incremental quando o produto muda),
  URL própria e estável `/bolsas/<slug>`, `canonical`, Open Graph e JSON-LD `Product`/`Offer`.
- `sitemap.xml` gerado a partir dos produtos **ativos** da API.
- Rotas privadas (`/carrinho`, `/checkout`, `/conta`) com `noindex` e bloqueadas no `robots.txt`.
- **Indexação desligada por padrão** (`SITE_INDEXING=false` → `robots.txt` `Disallow: /` e meta
  `noindex`). Só é ligada no lançamento com URL `https` definitiva. Implementado e testado em
  `apps/storefront/src/lib/site.ts`.
- Admin: SPA com `noindex` e `robots.txt` `Disallow: /`; idealmente em subdomínio separado com
  acesso restrito.

## 4. Fluxo de checkout

```
Carrinho ──► Identificação (e-mail, nome, CPF*, telefone)
        ──► Endereço (CEP → ViaCEP/Melhor Envio para autocompletar)
        ──► Frete: API cota no Melhor Envio com peso/dimensões REAIS das variações
        ──► Revisão: API recalcula itens, preços, cupom e frete (fonte de verdade)
        ──► POST /v1/store/orders  (Idempotency-Key obrigatório)
              • transação: valida estoque → cria pedido "pending_payment" → cria reservas (expiram em 30 min)
        ──► API cria preferência no Mercado Pago (external_reference = id do pedido)
        ──► Redireciona para o Checkout Pro
```

\* CPF é exigido pelo Melhor Envio para emissão de etiqueta e pelo Mercado Pago em alguns meios.
Tratado como dado pessoal (ver `SECURITY.md`).

## 5. Fluxo de pagamento (Mercado Pago, Checkout Pro)

```
Mercado Pago ──webhook──► POST /v1/webhooks/mercadopago
   1. Valida assinatura (cabeçalho x-signature, HMAC-SHA256 com o segredo do webhook)
      e janela de tempo; rejeita se inválida.
   2. Registra o evento em webhook_events (chave única: provedor + id do evento) → idempotência.
   3. Responde 200 rapidamente; processamento em seguida (fila em tabela, com novas tentativas).
   4. CONSULTA o pagamento na API do Mercado Pago (não confia no corpo do webhook).
   5. Atualiza payment e order numa transação, conforme o status:
        approved   → order "paid", reservas viram baixa definitiva de estoque
        pending/in_process → permanece aguardando (Pix aguardando pagamento)
        rejected/cancelled → order "payment_failed"/"cancelled", reservas liberadas
        refunded/charged_back → order "refunded", estoque devolvido conforme regra
   6. Registra auditoria.

Retorno do navegador (back_urls success/pending/failure) → só exibe "estamos confirmando";
a página consulta o status do pedido na API.
```

Complementos: **conciliação** periódica (job que consulta pagamentos pendentes/recentes no Mercado
Pago e corrige divergências), **expiração** de reservas não pagas, **reembolso** iniciado no admin
via API do Mercado Pago (total ou parcial) com auditoria. Detalhes do formato da assinatura devem
ser conferidos na documentação oficial vigente do Mercado Pago na rodada de pagamentos.

## 6. Fluxo de frete (Melhor Envio)

```
CEP destino + itens ──► API monta pacote(s): soma pesos, calcula dimensões pela regra
                        de empacotamento (caixas padrão cadastradas no admin)
                    ──► Melhor Envio /calculate com serviços habilitados
                    ──► Filtra serviços com erro/indisponíveis; aplica prazo de manuseio
                        e regras de frete grátis; devolve opções com preço em centavos
                    ──► Se o Melhor Envio falhar: mensagem clara ao cliente, SEM inventar
                        valor; tentativa novamente; alerta no log
Após pagamento ──► admin gera etiqueta (carrinho ME → compra → geração → impressão)
               ──► código de rastreio salvo; status atualizado via webhook/consulta
```

A cotação escolhida é **recotada** na criação do pedido para impedir preço adulterado ou vencido.

## 7. Transações e falhas externas

- Operações que tocam pedido/estoque/pagamento rodam em **transação** no PostgreSQL; reserva de
  estoque usa `UPDATE ... WHERE available >= qty` (condição atômica) ou `SELECT ... FOR UPDATE`.
- Chamadas externas **nunca** dentro de transação de banco aberta.
- Timeouts explícitos, novas tentativas com backoff apenas em operações idempotentes,
  e registro de cada chamada externa relevante (sem dados sensíveis).
- Padrão "outbox" simples (tabela de tarefas) para trabalhos assíncronos: processar webhook,
  conciliar pagamentos, expirar reservas, enviar e-mails.

## 8. Observabilidade

- Logs JSON estruturados (Pino) com `requestId` propagado (`x-request-id`) e redação de campos
  sensíveis (implementado em `apps/api/src/lib/logger.ts`).
- `/health/live` (processo) e `/health/ready` (banco) — implementados.
- Formato de erro único `{ error: { code, message, requestId } }` — implementado.

## 9. Hospedagem (proposta, decidir antes do lançamento)

| Parte      | Opção recomendada                                                 | Alternativa                          |
| ---------- | ----------------------------------------------------------------- | ------------------------------------ |
| storefront | Vercel ou Cloudflare (via adaptador OpenNext)                     | Node em VPS atrás de proxy           |
| admin      | Cloudflare Pages (estático) com Cloudflare Access                 | Mesmo VPS da API                     |
| api        | VPS/containers (Fly.io, Railway, Render, VPS BR)                  | —                                    |
| banco      | PostgreSQL gerenciado com backup automático (Neon, Supabase, RDS) | PostgreSQL no VPS com backup externo |
| imagens    | Cloudflare R2 + CDN                                               | S3                                   |

## 10. Dependências externas

| Serviço           | Uso                    | Risco principal                                  |
| ----------------- | ---------------------- | ------------------------------------------------ |
| Mercado Pago      | Pagamentos             | Indisponibilidade, mudança de API, chargeback    |
| Melhor Envio      | Frete e etiquetas      | Indisponibilidade, saldo pré-pago para etiquetas |
| Cloudflare R2     | Imagens                | Configuração de acesso público incorreta         |
| PostgreSQL        | Dados                  | Perda de dados sem backup testado                |
| ViaCEP (opcional) | Autocompletar endereço | Instabilidade (não bloquear checkout por isso)   |
