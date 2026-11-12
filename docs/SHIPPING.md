# Frete — Melhor Envio (Rodada 05)

Cotação de frete por CEP na sacola e no checkout, com seleção de modalidade e **total estimado
calculado no servidor**. Sem pedidos, pagamentos, etiquetas ou baixa de estoque. Sem migration.

> **Situação da homologação:** a integração foi validada com respostas simuladas
> determinísticas (testes) e com um provedor simulado (E2E). **Ainda não houve cotação no
> Sandbox real do Melhor Envio** (não havia credenciais nesta rodada). Até lá, ela não pode ser
> considerada validada com o provedor. Roteiro na seção 9.

## 1. API oficial utilizada

| Item         | Valor (documentação oficial, docs.melhorenvio.com.br)                                                          |
| ------------ | -------------------------------------------------------------------------------------------------------------- |
| Cotação      | `POST /api/v2/me/shipment/calculate` (API v2), modo **por produtos**                                           |
| Ambientes    | Sandbox `https://sandbox.melhorenvio.com.br` · Produção `https://melhorenvio.com.br`                           |
| Autenticação | OAuth 2.0; `Authorization: Bearer`; escopo `shipping-calculate`                                                |
| Cabeçalhos   | `Accept` e `Content-Type: application/json`; `User-Agent: Aplicação (e-mail técnico)` (obrigatório)            |
| Unidades     | dimensões em **cm**, peso em **kg**, valor declarado em **reais** (`insurance_value` por unidade)              |
| Preço/prazo  | usar `custom_price` e `custom_delivery_*` (incluem taxas/descontos da conta) em vez de `price`/`delivery_*`    |
| Tokens       | `access_token` 30 dias; `refresh_token` 45 dias; renovação em `POST /oauth/token` (`grant_type=refresh_token`) |
| Limite       | 250 requisições/min por usuário autenticado                                                                    |

**Lacuna da documentação:** a referência não publica o esquema da resposta 200 (só "Try It!").
A leitura é defensiva: aceita preço como texto ou número, `custom_delivery_range` ou
`custom_delivery_time` (e os equivalentes sem `custom_`), descarta serviços com `error` e
recusa listas malformadas. **Confirmar o formato exato no Sandbox** (seção 9).

## 2. Arquitetura

```
Navegador ── POST /v1/store/shipping/quote { cep, itens(slug, SKU, qtd) } ──► API
   API: Zod → banco (bolsa publicada, cor ativa da bolsa, estoque, preço, peso, medidas)
        → embalagem → cache curto → Melhor Envio (host fixo) → normalização (centavos, dias)
        → cada modalidade recebe um VALE ASSINADO (HMAC) ◄── navegador escolhe uma
Navegador ── POST /v1/store/checkout/quote { itens, cupom, shipping: { cep, vale } } ──► API
   API: confere vale (assinatura, validade, CEP, origem, itens, medidas, preços)
        → total estimado = subtotal − desconto (só produtos) + frete
```

Módulos: `apps/api/src/modules/shipping/` — `melhor-envio.ts` (adaptador e provedor simulado),
`packaging.ts`, `selection.ts` (vale), `cache.ts`, `token-store.ts`, `service.ts`, `routes.ts`.
O navegador nunca fala com o Melhor Envio e nunca recebe tokens.

## 3. Configuração (somente servidor — `apps/api/.env`)

| Variável                                    | Uso                                                                                                                          |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `MELHOR_ENVIO_ENV`                          | `sandbox` (padrão) ou `production` (só por decisão explícita). `fake` = simulado, recusado fora de testes com banco `*_test` |
| `MELHOR_ENVIO_TOKEN_FILE`                   | arquivo local dos tokens (padrão `.secrets/melhor-envio.json`, fora do Git)                                                  |
| `MELHOR_ENVIO_ACCESS_TOKEN`                 | alternativa simples ao arquivo (sem renovação)                                                                               |
| `MELHOR_ENVIO_CLIENT_ID` / `_CLIENT_SECRET` | credenciais do aplicativo, só para renovar o token                                                                           |
| `MELHOR_ENVIO_APP_NAME` / `_CONTACT_EMAIL`  | `User-Agent` obrigatório                                                                                                     |
| `MELHOR_ENVIO_TIMEOUT_MS`                   | tempo limite por chamada (padrão 5000)                                                                                       |
| `MELHOR_ENVIO_SERVICES`                     | ids de serviços aceitos (vazio = os ativos na conta; não fixamos ids)                                                        |
| `MELHOR_ENVIO_MAX_CALLS_PER_MINUTE`         | teto local de chamadas (padrão 120; provedor limita 250)                                                                     |
| `SHIPPING_ORIGIN_CEP`                       | **CEP do local real de postagem.** Sem ele não há cotação                                                                    |
| `SHIPPING_QUOTE_SECRET`                     | segredo (≥ 32) que assina os vales                                                                                           |
| `SHIPPING_PACKING_STRATEGY`                 | `single_unit_only` (padrão) ou `one_volume_per_unit`                                                                         |
| `SHIPPING_QUOTE_TTL_SECONDS`                | validade do vale (padrão 900)                                                                                                |
| `SHIPPING_QUOTE_RATE_LIMIT_PER_MINUTE`      | cotações por IP (padrão 10)                                                                                                  |

Sem `SHIPPING_ORIGIN_CEP`, `SHIPPING_QUOTE_SECRET`, `MELHOR_ENVIO_CONTACT_EMAIL` ou token, a
cotação responde 503 "O cálculo de frete está indisponível no momento" (sem chamar o provedor).
O painel (Configurações → Frete, só proprietária) mostra o que falta, sem nenhum segredo.

**CEP de origem:** precisa corresponder ao local operacional real de postagem da Dona Linna.
Não é inventado, não vem do navegador e não pode ser alterado pelo cliente.

### Tokens

**Forma recomendada (Rodada 05.1):** conectar pelo painel, em Configurações → Frete →
"Conectar Melhor Envio" (OAuth; o par é gravado no mesmo arquivo). Guia completo:
[`MELHOR_ENVIO_OAUTH.md`](MELHOR_ENVIO_OAUTH.md). O comando abaixo continua disponível para
diagnóstico e uso manual.

```powershell
pnpm melhorenvio:token status    # ambiente, origem e validade (nunca imprime o token)
pnpm melhorenvio:token set       # digite o access_token (e o refresh_token) — sem eco
pnpm melhorenvio:token refresh   # renova com refresh_token + CLIENT_ID/SECRET
```

- Obtenha o token no painel do Melhor Envio **Sandbox** (aplicativo com escopo
  `shipping-calculate`). Digite-o só no terminal do servidor — nunca em conversas, documentos
  compartilhados, `.env.example` ou variáveis `NEXT_PUBLIC_*`.
- Renovação automática: com `refresh_token` no arquivo e `CLIENT_ID/SECRET` configurados, a API
  renova quando faltam menos de 3 dias ou ao receber 401 (uma vez, sem requisições paralelas),
  gravando o novo par no arquivo. Sem isso, renove manualmente antes de 30 dias.
- Token vencido/recusado: cotação responde "indisponível" e o log registra só
  `autorização do Melhor Envio recusada` (sem token).

## 4. Embalagem

O cadastro de cada cor já tem peso e medidas da **bolsa embalada** (Rodada 01.C).

- Conversão: mm → cm **arredondando para cima**; g → kg exato; valor declarado = preço da cor
  no servidor, por unidade (`insurance_value`). Nunca somamos medidas para inventar uma caixa e
  nunca reduzimos peso ou volume.
- **`single_unit_only` (padrão):** só existe embalagem validada para **1 bolsa por envio**. Com
  2+ unidades a cotação é bloqueada com mensagem clara ("Por enquanto, o cálculo automático de
  frete está disponível para 1 bolsa por envio…").
- **`one_volume_per_unit`:** cada bolsa embalada é um volume (até 5). Como o modo por produtos
  deixa o Melhor Envio montar volumes, serviços cuja resposta tenha número de pacotes diferente
  do número de bolsas são **descartados**. Ligar só depois de confirmar no Sandbox.
- Medida/peso ausente ou fora dos limites do cadastro → cotação recusada.
- Limites por modalidade (peso/dimensões máximos de cada transportadora): aplicados pelo
  provedor; serviço incompatível volta com `error` e é descartado.

**Pendência operacional (Dona Linna):** definir a embalagem real para 2+ bolsas (caixa,
medidas e peso embalado) ou confirmar envio em volumes separados. Só então mudar a estratégia.

## 5. Valores, prazos e modalidades

- Preço: `custom_price` (ou `price`) → **centavos inteiros** sem ponto flutuante; inválido,
  zero ou negativo → serviço descartado.
- Prazo: `custom_delivery_range` (ou `custom_delivery_time`) em dias, exibido como "X a Y dias
  após a postagem" (o provedor não documenta se são dias úteis; não prometemos data de chegada).
- Ordem: menor preço, depois menor prazo, depois id. Nenhum serviço é escolhido por nome.
- Sem modalidades → "Não encontramos modalidades de entrega para este CEP"; 422/400 do provedor
  (na prática, CEP sem cobertura) → mesma mensagem. Nunca há frete zero, grátis ou estimado.

## 6. Seleção e validade (vale assinado)

Cada modalidade devolvida recebe um vale `base64url(payload).HMAC-SHA256`, com: ambiente,
serviço, transportadora, preço, prazo, simulação, CEP de origem, CEP de destino, hash dos itens
e quantidades, hash da embalagem (medidas, pesos, valores declarados, estratégia, serviços) e
expiração (validade conta a partir da consulta ao provedor).

A cotação da sacola confere o vale. Resultado `invalid` (com motivo) quando: assinatura/conteúdo
alterado (`tampered`), vencido (`expired`), CEP diferente (`cep_changed`), origem alterada
(`origin_changed`), itens/quantidade/medidas/preço diferentes ou item indisponível
(`items_changed`), frete não configurado (`unavailable`). A interface descarta a escolha e pede
nova cotação.

O vale **não é frete definitivo**: o pedido real (Rodada 06) deve cotar de novo no provedor e
conferir com o vale antes de cobrar.

## 7. Resiliência e custos

- Tempo limite por chamada; **1 nova tentativa** só para falha de rede, tempo esgotado, 5xx ou
  429 (respeitando `Retry-After` até 2 s), com espera curta; 401 → renova o token uma vez; 403,
  422 e outros 4xx não são repetidos.
- Teto local de chamadas por minuto; limite por IP na rota pública (padrão 10/min).
- Cache em memória (até 5 min, nunca maior que 1/3 da validade do vale), chave = origem +
  destino + hash da embalagem/serviços/ambiente; sem nome, telefone ou endereço.
- Mensagens públicas genéricas; logs estruturados sem token, segredo, CEP ou dados pessoais
  (o corpo das requisições não é registrado).

## 8. Operação de embalagem e postagem

1. Conferir no painel que peso e medidas de cada cor são da bolsa **já embalada** (com caixa ou
   envelope usado de verdade).
2. Postar a partir do CEP configurado em `SHIPPING_ORIGIN_CEP`.
3. Usar a transportadora/serviço escolhido pela cliente (a compra de etiquetas ainda não
   existe; será integrada com o ciclo de pedidos).
4. Ao mudar embalagem, local de postagem ou transportadoras habilitadas na conta, atualizar
   cadastro/configuração — cotações antigas são invalidadas automaticamente.

## 9. Homologação no Sandbox real (pendente)

A partir da Rodada 05.1 a conexão é feita pelo painel: siga
[`MELHOR_ENVIO_OAUTH.md`](MELHOR_ENVIO_OAUTH.md) §7 (túnel, callback, conexão e cotação). Os
passos abaixo continuam valendo para a conferência da cotação.

1. Criar conta e aplicativo no **Sandbox** do Melhor Envio com escopo `shipping-calculate`.
2. No servidor: preencher `MELHOR_ENVIO_CONTACT_EMAIL`, `SHIPPING_ORIGIN_CEP` (real),
   `SHIPPING_QUOTE_SECRET` e rodar `pnpm melhorenvio:token set`.
3. `pnpm melhorenvio:token status` → token válido.
4. Na loja (`pnpm dev`), adicionar 1 bolsa, informar um CEP de teste e calcular o frete.
5. Conferir: modalidades e preços iguais aos da calculadora do Sandbox para o mesmo CEP, peso,
   medidas e valor declarado; formato da resposta (campos `custom_price`,
   `custom_delivery_range`, `company.name`, `error`, `packages`) e nomes reais.
6. Registrar o resultado (data, serviços, valores) neste documento. Só então a integração pode
   ser classificada como validada.

## 10. Fora do escopo

Pedidos, cobrança, compra/emissão/impressão de etiquetas, rastreio, baixa de estoque, resgate
de cupom e e-mails transacionais.
