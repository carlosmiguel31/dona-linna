# Roadmap de desenvolvimento

Cada rodada só começa após **aprovação humana** da anterior. Todo relatório informa testes
executados de fato e classifica o resultado (APROVÁVEL / APROVÁVEL COM RESSALVAS / BLOQUEADO).

## Marco de homologação — 23/11/2026

**Decisão do proprietário:** avanço autorizado após a conferência das evidências de Windows real.
**Parecer:** Rodada **05.1.1**, incluindo **05.1.1.2**, **HOMOLOGADA TECNICAMENTE COM RESSALVAS OPERACIONAIS**. Escopo limitado ao hardening OAuth e ao E2E com **provedor HTTP simulado**; **NÃO** homologa o Melhor Envio Sandbox/produção. Esta atualização documental não constitui nova execução de testes.

Evidências coletadas no Windows do proprietário (Node **24.22.3**, pnpm **10.34.9**, PostgreSQL **17.12** em 127.0.0.1:5433, banco **donalinna_test** separado de **donalinna_dev**):

- Regressão já executada no computador secundário: **473 testes de aplicação + 24 verificações do guard = 497 aprovados**, com **4 skips** de casos dependentes de privilégios/ambiente; lint, typecheck e builds concluídos. Skips **não** são testes aprovados.
- No computador principal: **4 migrations** aplicadas em desenvolvimento e testes; **14 arquivos / 309 testes de integração aprovados**, incluindo **23 casos OAuth**, sem falhas; Git sem modificações no diagnóstico.
- E2E real em Google Chrome no Windows: **11/11 etapas concluídas, saída 0**, provedor **simulado** em 127.0.0.1:4010, sessão OWNER, autorização/negação, escopo exclusivo `shipping-calculate`, state de 32 bytes, callback, replay recusado, token apenas no servidor, duas modalidades **simuladas**, layout mobile sem rolagem horizontal e **0 erros de JavaScript**.
- Logs conferidos pelo próprio E2E: **sem token, client secret, code ou state**. Evidências de telas apontadas pelo script em `e2e-screenshots/r051-*.png` (caminhos informados; imagens não auditadas independentemente nesta atualização).
- Limpeza no Windows: `refused / platform_without_anchored_delete`, **nenhum arquivo removido**; token **fictício** permaneceu no diretório temporário específico. Não remover sem verificar identidade de pasta/arquivo e conteúdo conforme `docs/MELHOR_ENVIO_OAUTH.md`.
- Houve execuções interrompidas antes da homologação (reutilização de token antigo, caminhos divergentes, Chrome/painel/API não preparados). A execução final completa acima resolveu esses bloqueios; não apagou arquivos anteriores.

**Ressalvas não bloqueadoras da homologação técnica:** os 4 skips devem permanecer documentados; o guard adota fail-closed no Windows/macOS e conserva o risco residual documentado no Linux; o aviso de depreciação `pg` na integração não causou falhas; reconciliação futura entre a contagem documental dos casos do guard e o relatório efetivamente observado. Os arquivos temporários de teste não devem ser excluídos por rotina genérica.

**Próximas rodadas e gates:** **05.2 agora autorizada para preparação/validação do Sandbox real**, mas continua `PENDENTE / NÃO EXECUTADA`. Exige conta e aplicativo Sandbox, credenciais inseridas exclusivamente no servidor, callback HTTPS controlado, origem e embalagem reais, cotação real, evidências redigidas e aprovação humana final. **06** (pedido/estoque transacional), **07** (Mercado Pago) e **08–11** ainda não foram iniciadas por esta aprovação. Planos operacionais: `docs/prompts/RODADA-05-2-MEGAPROMPT-01-PREFLIGHT.md`, `-02-EXECUCAO.md`, `-03-AUDITORIA.md`.

### Progresso consolidado (não equivale a percentual de produto pronto)

| Frente | Estado em 23/11/2026 | Próxima condição |
| --- | --- | --- |
| 00–04 | Entregas documentadas; homologações anteriores mantêm seus status originais | Cumprir pendências específicas do roadmap |
| 05 / 05.1 | Implementações com E2E simulado, **provedor real não homologado** | Sandbox 05.2 |
| 05.1.1 / 05.1.1.2 | **Homologadas tecnicamente, com ressalvas operacionais** | Registro desta evidência e continuidade 05.2 |
| 05.2 | **A iniciar — Sandbox real ainda não testado** | Pré-requisitos, execução, auditoria e aceite humano |
| 06 | Não iniciada | Aprovação da 05.2 |
| 07 | Não iniciada | Pedidos transacionais e gates da 06 |
| 08–11 | Planejadas; não iniciadas | Etapas subsequentes e condições de lançamento |

## Rodada 00 — Fundação técnica (esta)

Escopo: diagnóstico de diretório e Git, arquitetura, monorepo, apps mínimos executáveis, qualidade
(lint/typecheck/test/build), ambiente de exemplo, documentação.

Critérios de aceite:

- [x] Monorepo pnpm com `storefront`, `admin`, `api`, `shared`, `infra`, `docs`
- [x] Instalação limpa sem conflitos de versão
- [x] Typecheck, lint, format, testes e build passando
- [x] API com env validado, health live/ready, erros padronizados, segurança básica
- [x] Storefront com indexação desligada por padrão; admin `noindex`
- [x] `.env.example` sem credenciais reais; verificação de segredos
- [x] Documentação obrigatória criada
- [x] Repositório Git próprio inicializado e commit inicial (`e2acf18`, pelo proprietário)
- [x] Execução validada no Windows do proprietário com Node 24 (relatado pelo proprietário)

## Rodada 01.A — Design system, catálogo de bolsas e banco (concluída, aguardando aprovação)

- [x] Tokens e componentes do storefront e do admin (mobile-first)
- [x] Home, catálogo (busca, coleção, preço, ordenação, disponibilidade, paginação), produto
      `/bolsas/<slug>`, coleções; estados vazio, erro, carregamento e 404 real
- [x] Migration de catálogo e estoque com restrições no banco; drift zero
- [x] API pública somente leitura: produtos, produto por slug, coleções, produtos da coleção
- [x] Serviço de estoque com reserva atômica (sem exposição HTTP)
- [x] Testes de integração com PostgreSQL real (67)
- [x] PostgreSQL 17 via Docker validado no Windows (porta 5433, homologado pelo proprietário)

## Rodada 01.B — Autenticação administrativa (concluída, aguardando aprovação)

- [x] AdminUser, AdminSession, limitação de login e auditoria (migration incremental)
- [x] Argon2id, sessões opacas revogáveis, expiração por inatividade e absoluta, rotação no login
- [x] CSRF em duas camadas, CORS explícito, no-store, RBAC OWNER/MANAGER/VIEWER na API
- [x] Bootstrap local do primeiro OWNER (`pnpm admin:create`)
- [x] Login, painel protegido, sessão expirada e acesso negado no admin
- [x] Testes de integração com PostgreSQL real e verificação em navegador
- [ ] 2FA TOTP para OWNER (D-029)

## Rodada 01.C — Cadastro de bolsas no admin (entregue, aguardando homologação)

- [x] Bolsas: lista com busca/filtros/paginação, cadastro, edição, publicar/retirar/desativar
- [x] Cores (variações) com SKU, preço próprio, peso e medidas da embalagem
- [x] Coleções: cadastro, publicação, ordem, bolsas e capa
- [x] Fotos: envio múltiplo com pré-visualização, texto alternativo, cor, ordem, principal, remoção
- [x] Estoque: saldo por cor, movimentações idempotentes e histórico imutável
- [x] Revalidação do cache da loja após alterações; E2E painel → loja
- [ ] Homologação do Cloudflare R2 com bucket real (docs/MEDIA_STORAGE.md)

## Rodada 01 (plano original) — Design system e catálogo (modelo + admin de produtos)

- Tokens visuais e componentes base; layout do storefront e do admin.
- Migrations: catálogo (produtos, variações, imagens, categorias, coleções) e estoque.
- Autenticação administrativa segura (Argon2id, sessão, 2FA) e auditoria.
- CRUD de bolsas, variações, categorias, coleções; upload de fotos para R2.
- **Aceite**: proprietário cadastra uma bolsa real com fotos e variações; tudo auditado; testes
  de autorização.

## Rodada 02 — Vitrine comercial, mobile e SEO (entregue, aguardando homologação)

- [x] Home editorial com dados reais; catálogo com busca sem acentos, filtros (coleção, cor,
      preço, disponibilidade), ordenação e paginação na URL
- [x] Página da bolsa com galeria, cor com preço/foto/disponibilidade, relacionadas
- [x] Coleções com capa e ordem do painel; mobile revisado
- [x] SEO técnico com política explícita de não indexação; imagens otimizadas
- [x] E2E painel → vitrine (filtros, cor, edição, estoque, despublicação) em navegador real
- Lighthouse local (celular): desempenho 90–95, acessibilidade 100; SEO 69 só por bloqueio
  intencional de indexação. **Pendente:** medir em produção com fotos e domínio reais.
- Categorias: o catálogo só tem bolsas e não há entidade de categoria; coleções cumprem o papel.

## Rodada 03 — Administração comercial (entregue, aguardando homologação)

- [x] Banners da home (desktop/celular, período, prioridade, pré-visualização, publicação)
- [x] Campanhas com bolsas, coleções e banners; página pública só durante a vigência
- [x] Cupons: cadastro e regras testadas, **sem resgate** (não há checkout)
- [x] Configurações públicas/internas e páginas institucionais com aprovação explícita
- [x] E2E painel → home no navegador (computador e celular)
- Pendente (Dona Linna): textos oficiais das páginas, dados legais e contatos reais.

## Rodada 04 — Sacola e checkout preparado (entregue, aguardando homologação)

- [x] Sacola persistente no navegador, sincronizada entre abas, sem login
- [x] Cotação no servidor (preços, estoque, prévia de cupom) sem efeitos comerciais
- [x] Checkout em 3 etapas, sem finalização; dados pessoais só na memória da página
- [x] Contratos de frete e pagamento documentados (docs/CHECKOUT.md)
- Pendente: frete (Rodada 05), pedido transacional (Rodada 06) e pagamento (Rodada 07)

## Rodada 05 — Frete com Melhor Envio (entregue, aguardando homologação)

- [x] Cotação por CEP na sacola e no checkout, seleção por vale assinado, total estimado no servidor
- [x] Tokens só no servidor, host fixo, falhas tratadas, cache curto, limites
- [x] Embalagem: 1 bolsa por envio (padrão seguro) — pendência: embalagem para 2+ bolsas
- [ ] Homologação no Sandbox real do Melhor Envio (sem credenciais nesta rodada)

## Rodada 05.1 — Conexão OAuth do Melhor Envio (implementação entregue; provedor NÃO homologado)

- [x] Conectar/reconectar pelo painel (OWNER), callback com state de uso único, tokens só no servidor
- [x] Fluxo automatizado (unitário, integração e E2E no navegador) testado contra **provedor HTTP
      simulado**
- [ ] Integração real com o Sandbox do Melhor Envio — **ainda não homologada** (Rodada 05.2)
- [ ] Antes de produção: states e tokens em armazenamento compartilhado/seguro
      (docs/MELHOR_ENVIO_OAUTH.md §10)

> A aprovação técnica da implementação **não equivale** à homologação do provedor: nenhuma conta
> real foi conectada, nenhum callback real foi recebido e nenhuma cotação real foi feita.

## Rodada 05.1.1 — Hardening de segurança OAuth (homologada tecnicamente em 23/11/2026, com ressalvas)

- [x] Validação rigorosa do caminho do arquivo temporário E2E (`token-file-guard.test.mjs`, 7/7)
- [x] Proteção contra exclusão de arquivos preexistentes (teste + execução real do E2E recusada, arquivo preservado)
- [x] Revalidação de OWNER ativa no callback (D-062)
- [x] Testes de OWNER rebaixada e desativada (integração, PostgreSQL 17.11 e 16)
- [x] Correção de `Object.hasOwn` no retorno do painel (`constructor`, `toString`, `__proto__`)
- [x] Classificação correta de auditoria (success/denied/failure)
- [x] Regressão completa aprovada (unitários, integração, build, 4 E2E com provedor simulado)
- [x] Documentação atualizada (MELHOR_ENVIO_OAUTH, SECURITY, DECISIONS D-062, este roadmap)

### Rodada 05.1.1.2 — Correção A: limpeza segura dos tokens do E2E (auditoria independente)

Problema reproduzido: a limpeza confiava no caminho textual; com a pasta da execução trocada por
outra pasta ou por um link, apagava o `tokens.json` do novo destino (retornava `removed`).

- [x] Problema original reproduzido antes da correção (`removed`, arquivo externo apagado) e
      corrigido depois (`refused`, arquivo externo intacto, conteúdo idêntico)
- [x] Identidade da pasta e do arquivo registrada e reconferida (dev + inode em bigint; tamanho e
      mtime; `lstat` + `open`/`fstat`)
- [x] Linux: exclusão através do descritor da pasta original (`/proc/self/fd`); Windows/macOS:
      fail-closed (nunca apaga)
- [x] 21 testes do módulo na primeira entrega (`pnpm test:scripts`), incluindo a regressão exata da auditoria, junction,
      links, troca de arquivo, outra execução, falha na validação e duas substituições
      determinísticas da pasta (antes da abertura e imediatamente antes do `unlink`)
- [x] Teste de mutação: excluir pelo caminho textual faz o teste de corrida falhar
- [x] Regressão completa em Node 24.22.3 / pnpm 10.34.9 (ver relatório da rodada)
- [x] Compatibilidade Windows/Linux/macOS e risco residual documentados
      (docs/MELHOR_ENVIO_OAUTH.md, docs/SECURITY.md §14)
- Ajustes finais (auditoria do patch `r05.1.1.2`):
  - [x] Mensagem de limpeza não afirma o conteúdo, não mostra conteúdo e não recomenda remoção
        manual sem verificar identidade e conteúdo (`cleanupMessage`, testada em todas as situações)
  - [x] Windows/macOS distinguem "nunca criado", "arquivo da execução não removido", "pasta/arquivo
        substituído" e "não verificável", sem nenhuma exclusão (pasta conferida antes e depois)
  - [x] 30 testes do módulo (eram 21); mutação: sem a dupla conferência da pasta, 3 testes falham
  - [x] Execução no **Windows real** com Node 24.22.3: `pnpm test:scripts` (24 aprovados, 4 skips na máquina secundária) e `pnpm e2e:melhorenvio-oauth` (11/11 etapas, código zero no computador principal, 23/11/2026); ver marco de homologação acima
- Limite declarado: não é "livre de corrida" em sentido absoluto — no Linux, um processo com
  escrita na própria pasta 0700 da execução (mesmo usuário ou root) ainda poderia trocar o arquivo
  dentro dela entre a verificação e o `unlink`. A troca da pasta não afeta mais a exclusão.

A Rodada 05.1.1 (incluindo a correção 05.1.1.2) foi **homologada tecnicamente com ressalvas operacionais em 23/11/2026**, por autorização do proprietário após as evidências acima. A integração com o provedor real continua pendente da 05.2.

## Rodada 05.2 — Homologação real do Sandbox (preparação autorizada; testes reais pendentes)

- [ ] Conectar uma conta real do Sandbox
- [ ] Receber e validar o callback real
- [ ] Confirmar tokens e renovação automática sem exposição de segredos
- [ ] Executar cotação real de uma bolsa
- [ ] Confirmar o formato real da resposta do Melhor Envio
- [ ] Conferir preço, prazo e modalidades retornadas
- [ ] Registrar evidências com credenciais e tokens ocultados
- [ ] Confirmar que a indisponibilidade do provedor não inventa valores
- Embalagem para **duas ou mais bolsas** continua pendente até que as dimensões e a estratégia de
  volumes sejam efetivamente validadas (docs/SHIPPING.md §4).
- Escopo remanescente do plano original de frete (não é critério da 05.2; decidir antes do
  lançamento): regras de frete grátis e prazo de manuseio.

## Rodada 06 — Pedidos e estoque transacional

- Criação idempotente de pedidos
- Reserva de estoque com expiração
- Máquina de estados do pedido
- Revalidação de preço e frete no servidor (nova cotação no provedor antes de cobrar)
- Resgate transacional de cupons
- Testes de concorrência e prevenção de sobrevenda
- (A sacola persistente do plano original já foi entregue na Rodada 04.)
- **Aceite**: teste de concorrência prova que não há sobrevenda; idempotência testada.

## Rodada 07 — Pagamentos (Mercado Pago, credenciais de teste)

- Checkout Pro
- Pix e cartão
- Parcelamento
- Webhooks autenticados
- Idempotência
- Conciliação
- Confirmação de pagamento exclusivamente pelo servidor (páginas de retorno consultam o servidor)
- **Aceite**: fluxos aprovado/pendente/recusado/cancelado testados com contas de teste;
  webhook repetido não duplica efeito; pagamento nunca confirmado pelo navegador.

## Rodada 08 — Operação do pedido

- Etiquetas
- Rastreamento
- Status de envio
- Reembolsos
- Acompanhamento pelo cliente
- E-mails transacionais

## Rodada 09 — Administração completa

- Dashboard com indicadores reais
- Clientes
- Relatórios
- Auditoria
- Ferramentas operacionais necessárias à gestão da loja
- (Banners, cupons e configurações já entregues na Rodada 03; o resgate de cupom entra com os
  pedidos na Rodada 06.)

## Rodada 10 — Conformidade e endurecimento

- Páginas legais
- LGPD (incluindo atendimento às solicitações dos titulares)
- Consentimento de cookies, quando aplicável
- Revisão de segurança
- Backups e restauração (com teste de restauração)
- Monitoramento
- Regressão E2E

## Rodada 11 — Lançamento

- Infraestrutura de produção
- Credenciais reais
- Domínio
- SEO e indexação (ligar a indexação)
- Checklist de go-live
- Compra real de baixo valor e reembolso
- Verificação final de operação

## Custos operacionais conhecidos (valores a confirmar no momento da contratação)

| Item                   | Natureza do custo                                                         |
| ---------------------- | ------------------------------------------------------------------------- |
| Mercado Pago           | Tarifa por transação (varia por meio de pagamento e prazo de recebimento) |
| Melhor Envio           | Sem mensalidade; etiquetas pagas antecipadamente (saldo)                  |
| Hospedagem API + banco | Mensal; banco gerenciado com backup é o item mais relevante               |
| Storefront             | Plano gratuito pode bastar no início; avaliar limites comerciais          |
| Cloudflare R2          | Por armazenamento; sem custo de saída de dados                            |
| Domínio                | Anual                                                                     |
| E-mail transacional    | Por volume (Resend, Postmark, SES etc.)                                   |

## Riscos conhecidos

| Risco                                              | Mitigação                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------- |
| Dados comerciais/fiscais ainda não fornecidos      | Lista em `PRODUCT_REQUIREMENTS.md` §4; bloqueia lançamento, não desenvolvimento |
| Peso/dimensões incorretos → frete errado           | Campos obrigatórios por variação; conferência no admin                          |
| Nota fiscal fora do escopo inicial                 | Definir com o contador; integração futura (ex.: emissor NF-e)                   |
| Webhook perdido ou atrasado                        | Conciliação periódica + página de retorno consultando servidor                  |
| Sobrevenda em pico de acesso                       | Reserva atômica no banco + testes de concorrência                               |
| Dependência de um só desenvolvedor                 | Documentação por rodada, decisões registradas                                   |
| Versões muito recentes (Prisma 7, Next 16, Vite 8) | Versões fixadas; atualização como decisão explícita                             |
| Perda de dados                                     | Backup gerenciado + cópia externa + restauração testada                         |
