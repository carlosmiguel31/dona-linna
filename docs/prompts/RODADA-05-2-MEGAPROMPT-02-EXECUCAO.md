# MEGAPROMPT 02 — Rodada 05.2 / Execução controlada no Melhor Envio Sandbox
**Identificador:** DL-CC-R052-02 · **Versão:** 1.0 · **Estado:** CONDICIONAL. Não executar sem pré-flight aprovado e autorização humana específica.
**Pré-requisito estrito:** saída `PRONTO PARA EXECUÇÃO` do MEGAPROMPT 01 + conta/aplicativo/túnel Sandbox preparados pelo operador. A homologação da 05.1.1 NÃO é autorização automática para esta execução.

## SUA MISSÃO
Atue como engenheiro de integração e segurança da **Dona Linna** para **validar a conexão OAuth e a cotação de frete contra o Sandbox oficial do Melhor Envio**, não contra o provedor fake. Trabalhe em pequenos gates verificáveis e interrompa caso a evidência necessária falte. Não declare "produção pronta" e não implemente pedidos, pagamentos, emissão de etiquetas, compra de frete ou mudanças comerciais nesta rodada.

## CONTEXTO E FONTE DE VERDADE
- Código e arquitetura: `docs/DEVELOPMENT_ROADMAP.md`, `docs/MELHOR_ENVIO_OAUTH.md`, `docs/SHIPPING.md`, `docs/SECURITY.md`, `docs/DECISIONS.md`, `docs/CHECKOUT.md` e módulos atuais de `apps/api/src/modules/shipping`.
- Node 24.22.3, pnpm 10.34.9, PowerShell 5.1, PostgreSQL 17 em `127.0.0.1:5433`. `donalinna_test` é banco isolado para qualquer dado de teste; `donalinna_dev` não pode receber seeds E2E por engano.
- Na 05.1.1 foi aprovado E2E **simulado**, incluindo 11 etapas de Chrome, zero JS errors e sem segredos nos logs; isso NÃO comprova comportamento do Sandbox oficial.
- Documentação oficial atual deve ser reconfirmada, anotando data, inclusive Sandbox, OAuth, callback estático, scopes e cotação: https://docs.melhorenvio.com.br/docs/sandbox ; https://docs.melhorenvio.com.br/docs/autenticacao-1 ; https://docs.melhorenvio.com.br/docs/cotacao-de-fretes ; https://docs.melhorenvio.com.br/reference/fluxo-de-autoriza%C3%A7%C3%A3o .
- Uma conta Sandbox é **separada da conta de produção**. O Sandbox pode limitar os serviços disponíveis e não oferece todas as funções da produção; jamais esperar "2 serviços" só porque o provedor fake retornava 2.

## REGRAS DE EXECUÇÃO (NÃO NEGOCIÁVEIS)
1. **Somente após o gate humano explícito.** Confirme o escopo autorizado sem solicitar client_secret/cookies/tokens/chat logs. Cada operação externa de autorização depende da ação consciente do operador na conta Sandbox.
2. NUNCA ativar `MELHOR_ENVIO_ENV=production`, nunca usar conta real de produção; nunca abrir compras, etiquetas, carrinho do provedor, checkout ou pagamentos.
3. NUNCA alterar/reiniciar/excluir recursos de StackRush, Stack-Bot ou terceiros; proibir `docker system prune`, `docker volume prune`, `docker compose down -v`, `git clean`, resets Prisma, exclusões globais e `Remove-Item -Recurse`. Manter portas e projeto Docker isolados.
4. Preservar o Git: antes de qualquer alteração consultar branch/commit, `git status --short`, guardar diff de arquivos próprios; não sobrescrever trabalho local; branch específica se houver alterações de código. Não criar merge/push/commit sem instrução humana correspondente.
5. Nunca imprimir nem colar valores de `DATABASE_URL`, `.env`, Client ID/Secret, access/refresh tokens, código de autorização, state, Authorization ou dados pessoais; redigir também URLs, console, imagens e HAR. Não enviar tokens ao Claude/chat. Evitar logs completos e `set -x`.
6. `MELHOR_ENVIO_TOKEN_FILE` do Sandbox **deve ser separado** de todos os arquivos temporários `dl-me-oauth-e2e-*`, e não pode ser tratado como descartável. No Windows, guard fail-closed: nunca limpar manualmente tokens sem identidade e conteúdo conferidos.
7. Não executar `scripts/e2e/melhor-envio-oauth.mjs` contra o Sandbox real: este script sobe servidor **fake** local em 4010, não é teste de produção/Sandbox. Usar o painel e observação de API real conforme roteiro oficial.
8. Não inventar frete nem substituir a resposta real por mocks durante a fase de evidências. Não flexibilizar validação TLS, OAuth state, CORS, CSRF, callback ou timeout só para "passar".
9. Não repetir credenciais no console. As configurações secretas cabem ao operador humano em arquivo local ignorado pelo Git ou cofre de segredos. Verifique apenas se variáveis necessárias estão presentes, nunca seus conteúdos.

## GATE 0 — SEGURANÇA E INVENTÁRIO (SEM EFEITOS)
- Confirmar pré-flight 01 aprovado e usuário autorizou **explicitamente** Sandbox 05.2.
- Conferir Git/worktree, versão exata, `node -v`, `pnpm.cmd -v`, `pnpm.cmd db:check-env`; verificar quais portas 3333, 4173/5173, 5433 e túnel estão em uso.
- Identificar somente **containers da Dona Linna** por nome/projeto, sem ações em terceiros. Verificar saúde PostgreSQL e disponibilidade de `donalinna_test` (sem dump sensível).
- Confirmar que todas as configurações do E2E fake anteriores foram removidas **apenas do ambiente do novo processo**, não reusadas; API do Sandbox terá `MELHOR_ENVIO_ENV=sandbox` e **não** deverá ter `MELHOR_ENVIO_FAKE_HOST`.
- Confirmar banco `donalinna_test` na API antes de qualquer seed; migrações já aplicadas, estado íntegro. Nenhuma operação em bancos de produção.
- Se o operador ainda não fornecer conta/app Sandbox, callback/TLS seguro e origem de postagem válida, **parar** com checklist, sem tentar alternativa improvisada.

## GATE 1 — CONFIGURAÇÃO DO SANDBOX PELO OPERADOR
Prepare checklist, não copie valores:
- Conta de Sandbox criada e autenticável em `https://sandbox.melhorenvio.com.br`.
- Aplicativo registrado em Integrações → Área Dev. no **Sandbox**, scope mínimo `shipping-calculate`, Client ID e Secret exclusivos do Sandbox. Se a plataforma exigir dados adicionais, registrar apenas nomes de campos, não valores.
- Callback externo HTTPS **fixo** com path exato `/v1/shipping/melhor-envio/oauth/callback`; URL cadastrada no app deve ser byte-a-byte igual ao `MELHOR_ENVIO_REDIRECT_URI`. Túnel nomeado ou domínio fixo controlado, idealmente roteando **somente o callback** à API 127.0.0.1:3333; fallback 404 para outras rotas; evitar tornar toda API pública.
- Retorno ao painel no host/origem explicitamente autorizados (`ADMIN_ORIGINS`), com `/#/configuracoes`. Manter UI só local.
- Configuração no servidor: `MELHOR_ENVIO_ENV=sandbox`; `MELHOR_ENVIO_CLIENT_ID`, `_CLIENT_SECRET`, `_REDIRECT_URI`, `_ADMIN_RETURN_URL`, `_CONTACT_EMAIL`, `_TOKEN_FILE`; `SHIPPING_ORIGIN_CEP` REAL do local de postagem; `SHIPPING_QUOTE_SECRET` ≥32 caracteres; demais requisitos presentes conforme `apps/api/src/config/env.ts`. Nunca imprimir.
- Confirmar a estratégia segura para armazenamento de tokens **no servidor**, permissões de arquivo e sua exclusão do versionamento; estados OAuth em memória exigem **única instância da API**.
- Qualquer túnel é superfície pública: confirmar TLS, host e ingress, limitar exposição e registrar horário de abertura e de fechamento; não ativar produção. A abertura do túnel exige anuência do operador.

## GATE 2 — INÍCIO DOS SERVIÇOS (WINDOWS POWERSHELL 5.1)
Comandos seguros a adaptar ao ambiente **após** inventário; nunca cole senha em comando registrado:
- Usar `Set-Location` da worktree autorizada, Node 24.22.3 e `pnpm.cmd`.
- Conferir ambiente `pnpm.cmd db:check-env`, `pnpm.cmd db:ps`, `pnpm.cmd db:status`. Não rodar migrations se não necessárias; nunca `reset`.
- Abrir API local **test DB + Sandbox**, painel `pnpm.cmd --filter @dona-linna/admin preview` (ou dev se necessário), loja em porta documentada se envolver cotação. Evitar três APIs concorrendo na 3333.
- Verificar `/health/ready` HTTP 200 e painel HTTP 200; backend deve ser o mesmo banco da OWNER de teste. Os logs devem ter somente eventos estruturados sanitizados.
- Subir túnel HTTPS somente com rota de callback e autorização anterior, manter uma janela por serviço; não confundir `localhost` e `127.0.0.1` sem validar `ADMIN_ORIGINS` e callback.
- Se qualquer serviço não responder ou não for possível garantir banco/ambiente, parar e diagnosticar; nunca alternar silenciosamente para produção ou `fake`.

## GATE 3 — OAUTH REAL (AÇÃO HUMANA CONTROLADA)
1. `pnpm.cmd melhorenvio:token status` deve mostrar contexto Sandbox e **metadados**, jamais token. Verificar que o arquivo Sandbox é novo, segregado e seguro, sem sobrescrever outro.
2. No painel com OWNER autenticada de TESTE, acessar **Configurações → Frete**, confirmar status desconectado ou reconexão controlada, somente `shipping-calculate`.
3. A OWNER, presente fisicamente, inicia **Conectar Melhor Envio**, visualiza domínio do Sandbox, autoriza a aplicação **sandbox** e retorna ao painel. Nunca automatizar login do operador, nunca capturar senha/MFA nem interceptar a URL com code/state em logs ou screenshot.
4. Confirmar no painel mensagem de sucesso, status `Conectado`, validade e renovação; URL final **sem** code/state; em caso de falha registrar motivo genérico/redigido e parar.
5. Confirmar `melhorenvio:token status` emite **somente metadados**. O arquivo com tokens continua no servidor; nunca mostrar, copiar ou anexar conteúdo.
6. Confirmar fluxo de negativa (se for executado com permissão e puder ser retomado) sem gravar novo par; evitar testes destrutivos com conta real. Verificar state de uso único, replay seguro pela suíte simulada existente; não reenviar callback real manualmente contendo code/state.
7. Renovação: avaliar evidência segura de funcionamento. Se expiração natural não for testável durante esta rodada, classificar **NÃO TESTADO EM SANDBOX** e documentar por que; testes simulados da renovação não são prova de renovação real. **Não** adulterar token/tempo e não inventar um refresh bem-sucedido.

## GATE 4 — COTAÇÃO REAL DE UMA BOLSA
1. Confirmar uma única bolsa **de teste** ativa, preço/estoque coerentes, peso e dimensões da **embalagem real**; destino CEP de teste válido e autorizado. Não alterar catálogo ou pedidos reais.
2. Loja → sacola → **Calcular frete**, passando pela API com `Authorization: Bearer` **somente no servidor**. Provedor oficial `https://sandbox.melhorenvio.com.br` e rota `/api/v2/me/shipment/calculate`.
3. Conferir transportadoras e modalidades realmente retornadas: Sandbox pode ter menos serviços que produção; listas vazias ou erro são evidência, não preencher artificialmente.
4. Registrar (sem CEP completo, nome, endereço ou token) a quantidade de opções, transportadora, serviço, preço/prazo normalizados, unidades cm/kg/BRL, `custom_price`, `custom_delivery_time`/`custom_delivery_range`, erros e pacotes presentes quando aplicável. Comparar mesma entrada contra calculadora do **Sandbox**; diferenças devem ser classificadas.
5. Verificar seleção do vale HMAC, total estimado da sacola e invalidação quando muda CEP/item/embalagem; isso **não** efetua pedido nem cobrança. Se a cotação falhar, a UI deve demonstrar indisponibilidade real sem frete inventado.
6. Limites: teto de chamadas, backoff, falhas 401/429/5xx, timeout; não gerar tráfego agressivo nem simular incidentes na plataforma oficial. Para casos negativos não seguros, usar testes locais/mocks e marcá-los como **testados localmente**, nunca como prova do Sandbox.
7. Embalagem para 2+ bolsas é escopo pendente e **não deve ser habilitada** por este teste.

## GATE 5 — EVIDÊNCIAS E SEGURANÇA
- Relatório `docs/evidencias/R05-2-SANDBOX.md` somente se houver autorização de escrita, com data/hora, versão, branch, ambiente, cenários, resultado, serviço(s) observados, comparação de preço e prazo, incidentes, restrições e imagens **com dados sensíveis ocultados**.
- Redigir IDs de cliente, code/state, strings Bearer, URLs com query e dados do operador; somente metadados. Nunca anexar `tokens.json`, `.env`, dump de DB ou capturas com informações sigilosas.
- Registre o que não foi realizado: renovação real, todas as transportadoras, cenários de erro específicos, comprovante de prazo ou valores dinâmicos. Não inferir a partir de um único sucesso.
- Avaliar regressão local `pnpm.cmd check`, `pnpm.cmd test:integration` se cabível e seguro, em DB `*_test` confirmado. Documentar resultados e skips reais, não afirmar execução sem log.
- Se houver incompatibilidade entre resposta oficial e parser, interromper homologação; preparar **patch mínimo isolado**, testes representativos e solicitar aprovação específica antes de alterar código. Sem ampliação para pedidos/pagamentos.

## GATE 6 — ENCERRAMENTO CONTROLADO
- Após a interação humana e coleta de evidências, **fechar o túnel HTTPS** para remover a exposição externa. Manter as credenciais Sandbox no cofre/arquivo protegido e nunca removê-las automaticamente.
- Não destruir container, volume ou banco; não revogar token sem autorização. Se houver suspeita de vazamento, tratar como incidente: interromper sessão, informar quais segredos podem exigir revogação e pedir ao operador executar a rotação no provedor.
- Estado final: `CONCLUÍDA COM EVIDÊNCIAS`, `INCOMPLETA` ou `BLOQUEADA`. Anexar checklist do que realmente rodou, evidências e lacunas.
- **Não alterar roadmap para HOMOLOGADA, não iniciar 06 ou 07** nesta etapa. A auditoria independente do MEGAPROMPT 03 e a aceitação humana são gates obrigatórios.

## CRITÉRIOS DE ACEITE DA EXECUÇÃO 05.2
- [ ] Conta/aplicativo **Sandbox** (não produção) demonstrados sem credenciais compartilhadas.
- [ ] OAuth real com callback HTTPS idêntico e retorno seguro sem code/state.
- [ ] Token/refresh_token protegidos no servidor, status só metadados.
- [ ] Cotação real de uma bolsa com CEP origem REAL, embalagens coerentes, sem etiqueta/cobrança.
- [ ] Formato, serviços, custom_price e prazo reais observados e comparados; divergências resolvidas ou classificadas.
- [ ] Falhas do provedor não produzem preços fictícios; restrições do Sandbox registradas.
- [ ] Logs, screenshots e documentação sem segredos/dados pessoais.
- [ ] Túnel externo desativado após uso; zero alterações fora da Dona Linna.
- [ ] Pendências e limitações declaradas, especialmente renovação real se não executada.

**Pare e peça avaliação humana caso qualquer critério central permaneça sem evidência. A próxima rodada de pedidos (06) não está autorizada por este prompt.**
