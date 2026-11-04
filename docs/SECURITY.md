# Segurança, privacidade e conformidade

## 1. Princípios

- A API é a única fonte de verdade de preço, estoque, frete e status de pagamento.
- Menor privilégio, falhar fechado, validar toda entrada com Zod na borda.
- Nada de segredo no frontend: variáveis `NEXT_PUBLIC_*` e `VITE_*` são públicas.

## 2. Já implementado na Rodada 00

| Controle                                                  | Onde                                      | Verificado por          |
| --------------------------------------------------------- | ----------------------------------------- | ----------------------- |
| Validação estrita de ambiente (falha ao iniciar)          | `apps/api/src/config/env.ts`              | testes + execução real  |
| CORS restrito por lista; `https` obrigatório em produção  | `env.ts`, `app.ts`                        | testes                  |
| Cabeçalhos de segurança (Helmet)                          | `apps/api/src/app.ts`                     | teste                   |
| Rate limit global (429 no formato padrão)                 | `app.ts`, `plugins/errors.ts`             | teste                   |
| Limite de corpo de requisição (1 MiB)                     | `app.ts`                                  | —                       |
| Erros 5xx sem detalhes internos                           | `plugins/errors.ts`                       | —                       |
| Logs JSON com redação de campos sensíveis                 | `apps/api/src/lib/logger.ts`              | revisão                 |
| `x-request-id` validado/gerado e devolvido                | `app.ts`                                  | teste                   |
| Cabeçalhos de segurança no storefront; sem `X-Powered-By` | `apps/storefront/next.config.ts`          | execução real           |
| Indexação bloqueada por padrão; admin `noindex`           | storefront `site.ts`, admin `index.html`  | testes + execução real  |
| PostgreSQL local só em 127.0.0.1 e senha obrigatória      | `infra/docker-compose.yml`                | `docker compose config` |
| `.env` fora do Git; verificação automática de segredos    | `.gitignore`, `scripts/check-secrets.mjs` | execução real           |

## 3. Planejado por rodada

**Autenticação administrativa**: senha com Argon2id; sessão opaca em cookie `httpOnly; Secure;
SameSite=Strict`, hash do token no banco, expiração e revogação; 2FA TOTP obrigatório para o
proprietário; bloqueio progressivo após falhas; proteção CSRF (SameSite + verificação de origem);
admin preferencialmente atrás de Cloudflare Access.

**Autorização**: papéis `owner` e `operator`, checagem em cada rota `/v1/admin/*`.

**Proteção contra abuso**: rate limit específico por rota (login, cotação de frete, criação de
pedido, aplicação de cupom); limite de itens por carrinho; Cloudflare Turnstile no checkout se
houver abuso.

**Pagamentos**: Checkout Pro → nenhum dado de cartão passa pela Dona Linna (escopo PCI mínimo).
Webhook com validação de assinatura, idempotência por evento, confirmação consultando a API do
Mercado Pago. Credenciais de produção só no ambiente de produção.

**Uploads**: URL assinada de curta duração direto ao R2; tipos permitidos (JPEG/PNG/WebP/AVIF),
tamanho máximo, reprocessamento no servidor (remove metadados EXIF/GPS).

**Dados pessoais**: CPF e segredos TOTP criptografados em repouso (AES-256-GCM, chave fora do
banco). Telefone, e-mail e endereço com acesso restrito no admin.

**Auditoria**: `audit_logs` somente inserção para ações críticas (preço, estoque, status de pedido,
reembolso, cupom, usuários, configurações).

**Dependências**: versões fixadas, `pnpm audit` periódico, atualizações como decisão explícita.

## 4. LGPD (Lei 13.709/2018)

- Base legal por finalidade: execução de contrato (pedido, entrega), obrigação legal (fiscal),
  consentimento (marketing — opt-in separado, nunca pré-marcado).
- Política de privacidade clara; canal do encarregado/contato de privacidade.
- Direitos do titular: acesso, correção, exclusão/anonimização (respeitando prazos de guarda
  fiscal), portabilidade — atendidos pelo admin (AD-11).
- Minimização: coletar só o necessário; não registrar dados pessoais em logs.
- Retenção definida por tipo de dado; anonimização de clientes inativos conforme política.
- Cookies: apenas essenciais sem consentimento; analytics/marketing só após consentimento.
- Incidentes: plano de resposta e comunicação à ANPD/titulares quando aplicável.

## 5. Regras brasileiras de comércio eletrônico

- **Decreto 7.962/2013**: exibir em local de destaque razão social, CNPJ, endereço físico e
  eletrônico; resumo do contrato antes da compra; confirmação imediata do recebimento do pedido;
  canal de atendimento.
- **CDC art. 49**: direito de arrependimento em até 7 dias do recebimento, com devolução integral
  dos valores (inclusive frete).
- Preço total (com frete) informado antes da finalização; condições de parcelamento claras.
- Nota fiscal: obrigação a definir com o contador da loja (ver riscos em `DEVELOPMENT_ROADMAP.md`).

> Este documento não substitui orientação jurídica/contábil. Recomenda-se revisão das políticas
> por profissional antes do lançamento.

## 6. Proibido

- Armazenar número de cartão, CVV ou trilha.
- Inventar credenciais, CNPJ, dados fiscais ou dados de clientes.
- Considerar pedido pago pelo retorno do navegador.
- Versionar `.env` ou chaves.
