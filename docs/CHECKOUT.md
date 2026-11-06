# Sacola e checkout (Rodada 04)

Sacola real, persistente no navegador e validada no servidor; checkout em três etapas que
**não finaliza compra**. Frete (Melhor Envio) e pagamento (Mercado Pago) ficam para as Rodadas
05 e 06. Nenhuma tabela nova e nenhuma migration nesta rodada.

## 1. Arquitetura

```
Página da bolsa ── "Adicionar à sacola" ──► localStorage (slug, SKU, quantidade, preço visto, cupom)
                                                  │  evento "storage": outras abas atualizam
Sacola / Checkout ── POST /v1/store/checkout/quote ──► API (Zod → banco → preços, estoque, cupom)
                     (navegador → API, CORS)            sem gravar nada
```

- **Identificadores públicos:** bolsa = `slug`, cor = `SKU`. A API pública continua sem IDs
  internos (regra da Rodada 02, docs/SECURITY.md §9).
- **Fonte de verdade:** só a cotação. O navegador nunca soma preços nem calcula desconto; o
  "preço visto" guardado serve apenas para avisar que o preço mudou.
- **Chamada direta à API (CORS)**, não por proxy do Next: assim o limite por IP vale por
  visitante. Exige `NEXT_PUBLIC_API_URL` (endereço público da API) no build da loja e a origem
  da loja em `CORS_ORIGINS` da API.

## 2. Persistência no navegador

Chave `donalinna:sacola:v1`:
`{ version: 1, items: [{ productSlug, sku, quantity, seenPriceCents }], couponCode }`.

- Lido sem confiança (`parseStoredCart`): formato desconhecido, item inválido, quantidade fora
  de 1–10 ou SKU/slug malformado são descartados; itens repetidos somam até o limite.
- Limites: 20 cores diferentes, 10 unidades por cor.
- Sem localStorage (bloqueado ou modo privado restrito): a sacola funciona só na aba atual.
- Não há sincronização entre dispositivos nem sacola no servidor (decisão da rodada).

## 3. Cotação — `POST /v1/store/checkout/quote`

Pedido: `{ items: [{ productSlug, sku, quantity, seenPriceCents? }], couponCode? }` — campos
extras (preço, desconto, total) → 400.

| Regra                                                                       | Comportamento                                               |
| --------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Bolsa inexistente, rascunho ou retirada; cor desativada; SKU de outra bolsa | linha `unavailable` (sem nome nem preço)                    |
| Disponível = `on_hand − reserved` = 0                                       | `out_of_stock`                                              |
| Quantidade > disponível                                                     | `insufficient_stock` + `maxQuantity` (só nesse caso; D-048) |
| Preço atual ≠ preço visto                                                   | `priceChanged` + aviso; o cálculo usa o preço atual         |
| Subtotal                                                                    | só das linhas `ok`, em centavos inteiros                    |
| `readyForCheckout`                                                          | sacola não vazia e todas as linhas `ok`                     |
| `canPlaceOrder`                                                             | sempre `false`; frete e pagamento: `pending_integration`    |

- Limites: corpo até 16 KB; 20 itens; 1–10 por cor; cor repetida → 400;
  `CHECKOUT_QUOTE_RATE_LIMIT_PER_MINUTE` (padrão 30) por IP → 429.
- Respostas `cache-control: no-store` (inclusive erros). Erros sem detalhes do banco.
- **Sem efeitos:** não reserva estoque, não cria pedido/pagamento, não registra uso de cupom,
  não grava auditoria (teste de integração e E2E conferem o banco antes/depois).

## 4. Cupons na sacola

`evaluateCoupon` (Rodada 03) com preços do servidor. O resultado é sempre **prévia**
(`preview: true`):

- Inexistente, inativo, arquivado, fora do período: mesma resposta ("Cupom inválido ou
  indisponível") — não revela se o código existe.
- Compra mínima e restrição por bolsas/coleções: mensagens específicas.
- Desconto nunca maior que o valor elegível; total nunca negativo.
- **Limitação declarada:** sem pedidos, usos já confirmados = 0. Cupons com limite total ou por
  cliente vêm com `usageLimitsPending: true` e a mensagem de que os limites serão confirmados ao
  finalizar. Nenhum uso é registrado. Não há promoções automáticas, então `combinable` ainda não
  restringe nada (um cupom por sacola).

## 5. Checkout (`/checkout`)

Etapas: Identificação (nome, e-mail, telefone opcional) → Entrega (CEP, logradouro, número,
complemento, bairro, cidade, UF) → Revisão (itens, valores da cotação, endereço, frete e
pagamento pendentes).

- Validação com os schemas de `@dona-linna/shared/checkout` (mensagens por campo, foco no
  primeiro erro, `aria-invalid`), indicador "Etapa N de 3", voltar/alterar sem perder dados,
  "voltar" do navegador volta uma etapa.
- **Privacidade:** dados pessoais só na memória da página. Nada em localStorage/sessionStorage,
  URL, logs ou servidor nesta fase (não há finalidade ainda). Recarregar/fechar descarta, com
  aviso do navegador antes. Limitação: links do cabeçalho saem da página sem esse aviso.
- **Não finaliza:** não há botão de finalizar; aviso explícito de que nenhum pedido foi criado e
  nenhum valor foi cobrado. Sem "frete grátis", prazo inventado ou pagamento confirmado.
- `/sacola` e `/checkout` nunca são indexadas (meta robots + `robots.txt` em produção).

## 6. Pontos de integração das próximas rodadas

Contratos em `packages/shared/src/checkout.ts` (tipos, sem implementação):

**Melhor Envio — implementado na Rodada 05: ver [`SHIPPING.md`](SHIPPING.md).** O texto abaixo
é o planejamento original da Rodada 04.

- CEP de destino validado (`checkoutAddressSchema`); **origem configurada no servidor**
  (nova variável, ex.: `SHIPPING_ORIGIN_CEP`), nunca vinda do navegador.
- Pacotes (`ShippingPackage`): peso e dimensões já cadastrados por cor (`weight_g`,
  `height_mm`, `width_mm`, `length_mm` da bolsa embalada), valor declarado com preços do servidor.
- Resposta (`ShippingOption`): serviço, transportadora, preço e prazo do provedor + manuseio, e
  um `quoteToken` com validade para revalidar o frete escolhido no pedido.
- Credenciais como segredo do servidor; falha do provedor = frete indisponível, nunca valor
  inventado.

**Mercado Pago (Rodada 06) — `PaymentProvider`**

- Pedido criado no servidor em transação: revalida cotação, frete (`quoteToken`) e cupom
  (contando usos confirmados), reserva estoque (`stock_reservations` + `inventory.reserved`, já
  existentes) com expiração.
- `PaymentAttemptRequest`: referência do pedido, `attemptId` (idempotência), total =
  itens − desconto definitivo + frete, calculado no servidor.
- Estados (`PAYMENT_STATUSES`): pending, in_process, approved, rejected, cancelled, refunded,
  charged_back.
- Webhook com assinatura verificada antes de qualquer efeito; repetição não duplica efeito;
  baixa de estoque (`inventory_movements` tipo `sale`) e uso de cupom só na aprovação.
- Checkout Pro × outras modalidades: decisão da Rodada 06.

## 7. Testes

- Unitários: sacola (adicionar, somar, limites, persistência adulterada), schemas da cotação e
  do checkout; componentes (adicionar, contador, sincronização entre abas, sacola, cupom, erros,
  checkout, privacidade, aviso ao sair).
- Integração (PostgreSQL real): `apps/api/tests/integration/checkout.test.ts`.
- E2E: `pnpm e2e:cart` (12 passos, só com a API no `donalinna_test`).
