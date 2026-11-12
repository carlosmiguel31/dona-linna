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

**Autenticação administrativa**: implementada na Rodada 01.B — ver §7. Pendente: 2FA TOTP
para OWNER (decisão D-029) e admin atrás de Cloudflare Access em produção.

**Autorização**: RBAC OWNER/MANAGER/VIEWER, verificado na API em cada rota `/v1/admin/*` (§7).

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

## 7. Autenticação administrativa (Rodada 01.B)

### Arquitetura

Sessões **opacas, persistidas no servidor e revogáveis** (não JWT).

| Item             | Implementação                                                                                                                                                                                                                                                                 |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Senha            | Argon2id, m = 64 MiB, t = 3, p = 4 (RFC 9106 §4, 2º perfil); rehash automático se os parâmetros mudarem                                                                                                                                                                       |
| Token de sessão  | 256 bits do CSPRNG, base64url; o banco guarda só o SHA-256 (`admin_sessions.token_hash`)                                                                                                                                                                                      |
| Cookie           | `HttpOnly`, `SameSite=Strict`, `Path=/`; em produção `Secure` + prefixo `__Host-` (sem `Domain`)                                                                                                                                                                              |
| Expiração        | Inatividade 30 min (renovada no uso, nunca além da absoluta) e absoluta 12 h; verificadas no servidor                                                                                                                                                                         |
| Rotação          | Todo login cria sessão nova e revoga a trazida no cookie (anti-fixação)                                                                                                                                                                                                       |
| Revogação        | Logout, "encerrar outras sessões", desativação/mudança de papel do admin (revoga todas)                                                                                                                                                                                       |
| CSRF (2 camadas) | (1) `Origin`/`Referer` precisa estar em `ADMIN_ORIGINS` em todo POST/PATCH/DELETE de `/v1/admin/*`, inclusive login; (2) cabeçalho `x-csrf-token` = HMAC-SHA256(`ADMIN_SESSION_SECRET`, token da sessão), comparado em tempo constante                                        |
| CORS             | Lista explícita (`CORS_ORIGINS` ∪ `ADMIN_ORIGINS`), credenciais só para elas; curinga recusado na validação do ambiente                                                                                                                                                       |
| Respostas        | `Cache-Control: no-store` em todo `/v1/admin/*`; nada de hash, token ou detalhe interno                                                                                                                                                                                       |
| Força bruta      | Por conta, **no PostgreSQL** (`admin_login_throttles`): 5 falhas/15 min → bloqueio de 1 min, dobrando até 60 min — vale para e-mails inexistentes; por IP, 10 logins/min (`@fastify/rate-limit`, memória do processo)                                                         |
| Enumeração       | Mesma resposta (401 `INVALID_CREDENTIALS`) para senha errada, e-mail inexistente e conta desativada; hash fictício verificado quando o e-mail não existe (tempo semelhante)                                                                                                   |
| Auditoria        | `admin_audit_logs` (somente inserção, trigger): login ok/falha/bloqueado, logout, revogações, acesso negado, CSRF recusado, mudanças de papel/status. E-mail tentado vira hash curto; metadados com chaves como `password`, `token`, `cookie`, `hash` são recusados no código |
| Logs             | Pino com redação de `cookie`, `set-cookie`, `x-csrf-token`, `*.password`, `*.csrfToken`                                                                                                                                                                                       |
| Fuso             | Conexões em `TimeZone=UTC` (o adapter pg do Prisma 7 descarta o fuso — ver D-028)                                                                                                                                                                                             |

### Papéis (menor privilégio)

| Permissão                                                  | OWNER | MANAGER | VIEWER |
| ---------------------------------------------------------- | :---: | :-----: | :----: |
| catalog:read / inventory:read / orders:read / reports:read |   ✓   |    ✓    |   ✓    |
| catalog:write / inventory:write / orders:write             |   ✓   |    ✓    |        |
| customers:read                                             |   ✓   |    ✓    |        |
| customers:write (inclui exclusão LGPD)                     |   ✓   |         |        |
| payments:refund                                            |   ✓   |         |        |
| settings:write                                             |   ✓   |         |        |
| admins:manage                                              |   ✓   |         |        |
| audit:read                                                 |   ✓   |         |        |

Regras: o papel vem **sempre do banco** (nunca do cliente); OWNER **não** é atribuível pela API
(só o bootstrap local cria OWNER); ninguém altera o próprio papel/status; o último OWNER ativo não
pode ser rebaixado nem desativado — garantido no código **e** por trigger no banco
(`admin_users_require_active_owner_trg`).

### Produção (pendente de implantação)

- Servir painel e API no **mesmo site** via proxy reverso (ex.: `admin.<domínio>` com `/api` →
  API), mantendo o cookie primário — mesmo desenho do proxy do Vite em desenvolvimento.
- `NODE_ENV=production` liga `Secure` + `__Host-` automaticamente e exige `ADMIN_ORIGINS` em https.
- `TRUST_PROXY=true` atrás de proxy, para o rate limit usar o IP real.
- Rate limit por IP em memória vale por instância: com várias instâncias, usar store
  compartilhado (Redis) — o bloqueio por conta já é compartilhado (PostgreSQL).
- 2FA TOTP para OWNER antes de operar pagamentos reais (D-029).

> Os testes automatizados (116 de integração, com PostgreSQL real, e verificação em navegador)
> **não comprovam** ausência de vulnerabilidades. Recomenda-se revisão de segurança independente
> antes do lançamento.

## 8. Catálogo, fotos e estoque (Rodada 01.C)

- Todas as rotas `/v1/admin/*` de catálogo e estoque usam `requireSession` + `requirePermission`;
  escrita exige CSRF e origem permitida (mesmos guardas da 01.B). Nenhum atalho de desenvolvimento
  desliga autenticação.
- Upload: limites de multipart (1 arquivo, 10 MB, 5 campos), assinatura real + `sharp`,
  re-codificação WebP sem metadados, chaves geradas pelo servidor, sem sobrescrita, exclusão por
  contagem de referências (docs/MEDIA_STORAGE.md).
- Credenciais R2 só na API; produção exige `STORAGE_DRIVER=r2` e URL pública https.
- `/media/*` (somente driver local): chave validada por regex, `nosniff`, CSP `default-src 'none'`.
- Revalidação da loja: segredo ≥ 32 caracteres, comparação em tempo constante, lista fechada de
  tags; rota desligada sem segredo.
- Estoque: histórico imutável (trigger), atualizações atômicas, idempotência por chave única.
- Erros do banco traduzidos para mensagens neutras (sem SQL/constraint/stack).

## 9. Vitrine pública (Rodada 02)

- Rotas `/v1/store/*` somente leitura (POST/PUT/PATCH/DELETE → 404), sem autenticação
  desnecessária; nunca devolvem ids internos, quantidades de estoque, datas internas, status,
  dados de administradores ou cores inativas (teste de integração dedicado).
- Parâmetros com limites e lista fechada (400 para desconhecidos); busca com curingas literais;
  normalização no SQL parametrizado (sem concatenação).
- Otimizador de imagens restrito a prefixos explícitos (SSRF); IP local só em desenvolvimento.
- Revalidação: segredo só no servidor, comparação em tempo constante, tags em lista fechada.
- Indexação bloqueada por padrão em três camadas (docs/STOREFRONT.md).

## 10. Administração comercial (Rodada 03)

- Permissões `marketing:*` e `settings:*` verificadas na API; configurações internas só OWNER.
- Destinos de botão: só caminho interno (`/…`, sem `//` nem `\`) ou `https://`; validado no
  painel, na API (Zod) e no banco (CHECK); a loja revalida antes de criar o link.
- Textos comerciais e institucionais nunca são interpretados como HTML (teste de XSS na loja e
  no painel). Chaves de imagem geradas pelo servidor e restritas por CHECK.
- Schema de configurações estrito: campos desconhecidos (ex.: tokens de pagamento) → 400.
  Auditoria de configurações registra os NOMES dos campos alterados, não os valores.
- Cupons: sem rota pública; desconto nunca vem do cliente; nada altera estoque.
- API pública devolve só dados publicados e vigentes; nenhum id de administrador, nota interna
  ou rascunho (teste de integração dedicado).

## 11. Sacola e checkout (Rodada 04)

- Preço, desconto e disponibilidade só da cotação no servidor; campos de valor enviados pelo
  cliente → 400 (schema estrito). Preço guardado no navegador só gera aviso.
- Validação: slug e SKU por padrão fechado (sem injeção), quantidade inteira 1–10, até 20
  itens, cor repetida recusada, corpo até 16 KB, consulta parametrizada (Prisma).
- Abuso: limite por IP na cotação (429 previsível); respostas `no-store`; erros sem detalhes
  internos; cupom inexistente/inativo/vencido com resposta única.
- Sem efeitos comerciais: não reserva, não cria pedido/pagamento, não consome cupom (testado no
  banco).
- Privacidade: dados do checkout não saem da página (nem armazenamento, URL, logs ou API);
  `/sacola` e `/checkout` não indexadas. Nenhum dado de pagamento é tratado.
- CORS: só origens de `CORS_ORIGINS`; a cotação não usa cookies (`credentials: 'omit'`).

## 12. Frete (Rodada 05)

- Tokens do Melhor Envio só no servidor (arquivo local fora do Git ou variável); nunca em
  `NEXT_PUBLIC_*`, painel, respostas, logs ou argumentos de terminal. `check:secrets` acusa a
  pasta `.secrets/` se ela aparecer na entrega.
- Destinos fixos no código (sandbox/produção, https); sem URL configurável nem redirecionamento
  seguido (`redirect: 'error'`) — protege contra SSRF.
- Cliente envia só CEP e itens; peso, medidas, preço, valor declarado e origem vêm do banco e
  da configuração; campos extras → 400.
- Frete no total só com vale HMAC íntegro, no prazo e coerente com CEP, origem, itens, medidas
  e preços (comparação em tempo constante).
- Limite por IP na rota de frete, teto de chamadas ao provedor, 1 nova tentativa controlada,
  cache sem dados pessoais. Erros públicos genéricos; nenhum detalhe do provedor exposto.

## 13. Conexão OAuth do Melhor Envio (Rodada 05.1)

- Início só para OWNER com sessão, origem autorizada, token CSRF e `settings:write`; a resposta
  traz apenas a URL de autorização.
- State aleatório (32 bytes), guardado como hash, 10 min, uso único, replay recusado, limites de
  pendentes; callback com limite por IP, `no-store` e `no-referrer`.
- Callback e retorno fixos e validados na configuração (https, caminho exato, origem em
  `ADMIN_ORIGINS`, sem query): sem redirecionamento aberto. A URL final leva só
  `connected|denied|expired|failed`.
- Troca do código: host fixo, tempo limite, sem seguir redirecionamentos, resposta validada;
  tokens nunca vão ao navegador, a logs ou à auditoria. A query do callback é removida dos logs
  (`safeLogUrl`).
- Bloqueado em produção enquanto os states estiverem em memória.
- Rodada 05.1.1: o callback **revalida no banco** que quem iniciou ainda é OWNER ativa antes de
  qualquer chamada externa (D-062); rebaixada ou desativada → nada é trocado nem gravado.
- O painel aceita só os quatro resultados de retorno próprios (`Object.hasOwn`), nunca
  propriedades herdadas como `constructor` ou `__proto__`.

## 14. Testes que mexem em arquivos (Rodada 05.1.1)

- O E2E da conexão OAuth só usa um arquivo de tokens `tokens.json` numa pasta exclusiva da
  execução, filha direta do tmpdir real do sistema; recusa links simbólicos, `..` e arquivos que
  já existam, sem tocá-los.
- A limpeza remove apenas o arquivo comprovadamente criado na execução; nunca há exclusão
  recursiva. Regras e testes: `scripts/e2e/token-file-guard.mjs` e `.test.mjs`.
- Rodada 05.1.1.2 (auditoria independente): a limpeza deixou de confiar no caminho textual. A
  identidade da pasta e do arquivo é registrada e reconferida; no Linux a exclusão passa pelo
  descritor da pasta original (`/proc/self/fd`), de modo que trocar a pasta por outra, por link ou
  por junction não redireciona o `unlink`. Fora do Linux a limpeza é sempre recusada
  (fail-closed). Qualquer incerteza → o arquivo fica (órfão) em vez de arriscar apagar outro.
  Detalhes e limites: docs/MELHOR_ENVIO_OAUTH.md (arquivo temporário de tokens do E2E).
