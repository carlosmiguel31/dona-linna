# MEGAPROMPT 03 — Rodada 05.2 / Auditoria, correção mínima e parecer de homologação
**Identificador:** DL-CC-R052-03 · **Versão:** 1.0 · **Estado:** condicional; aplicar APÓS o relatório de execução 05.2 (MEGAPROMPT 02), nunca em substituição a ele.
**Responsabilidade:** auditor técnico independente e relator de evidências da Dona Linna. Sua função é **decidir com base no que foi realmente demonstrado**, não criar evidências ausentes.

## BASE FORMAL E LIMITE
- O marco de 23/11/2026 aprovou **apenas a Rodada 05.1.1 com a correção 05.1.1.2** como implementação técnica, com ressalvas. OAuth E2E foi feito em Chrome contra **provedor HTTP fake**, com 11/11 etapas e saída zero; banco local PostgreSQL 17 teve 309 integrações aprovadas (14 arquivos); logs do E2E sem segredos; no Windows a limpeza automática recusou apagar o token de teste, conforme contrato fail-closed.
- A Rodada 05.2 só poderá ser considerada aprovada depois de teste **real no Sandbox do Melhor Envio**, observação de callback e cotação oficial, registro de limitações e aceitação do proprietário.
- Em caso de teste real ainda não executado, o veredito correto é **BLOQUEADO POR AUSÊNCIA DE EVIDÊNCIAS**, não "aprovado pelo E2E simulado".

## DOCUMENTOS E ARTEFATOS A INSPECIONAR
1. `docs/DEVELOPMENT_ROADMAP.md`, `docs/MELHOR_ENVIO_OAUTH.md`, `docs/SHIPPING.md`, `docs/SECURITY.md`, `docs/DECISIONS.md`, `docs/CHECKOUT.md`, requisitos de produto e relatórios anteriores.
2. Saídas aprovadas do MEGAPROMPT 01 e do MEGAPROMPT 02; `docs/evidencias/R05-2-SANDBOX.md` se criado e autorizado.
3. Comparação do parser, endpoints, scope, callback e token store com o código atual de `apps/api/src/modules/shipping/` e `apps/api/src/config/env.ts`; painel e endpoint público envolvidos.
4. Fonte oficial vigente (data e link) para OAuth, Sandbox, token/refresh e cotação, de preferência: https://docs.melhorenvio.com.br/docs/sandbox , https://docs.melhorenvio.com.br/docs/autenticacao-1 , https://docs.melhorenvio.com.br/docs/cotacao-de-fretes .
5. Screenshots sanitizados, checklists, hashes/nomes de commits, logs filtrados **sem** secrets, relatórios de execução dos testes. Não tratar screenshots apenas citados como "auditados" se não forem acessíveis.

## RESTRIÇÕES ABSOLUTAS
- Não alterar, parar, limpar ou recriar serviços/volumes de StackRush, Stack-Bot, outros projetos ou Docker global. Proibidos comandos globais e destrutivos, resets de DB, `git clean -fdx` e exclusão recursiva.
- Nunca mostrar, capturar ou compartilhar `client_secret`, access/refresh token, `code`, `state`, cookies, `DATABASE_URL`, `.env`, Authorization ou dados pessoais. Não abrir conteúdo de `tokens.json` em logs/chat nem incluir query OAuth em prints.
- Não manipular token sandbox real como artefato temporário descartável. Regras Windows/macOS: fail-closed, nenhuma limpeza automática baseada apenas em caminho. Não prescrever `Remove-Item` para apagar tokens.
- Não transformar Sandbox em produção; nunca `MELHOR_ENVIO_ENV=production`; nenhuma compra/etiqueta/pagamento/pedido nesta rodada.
- Não afirmar que cotação simulada prova valores reais, nem que um 200 da API prova callback OAuth ou token refresh.
- Não executar operações de controle de conta externo, autorização OAuth, revogação ou mudança de credenciais; a auditoria é de leitura até nova permissão.
- Não alterar o código nem a documentação canônica silenciosamente; se for necessário patch, apresentar diff e plano de teste e solicitar autorização explícita antes de aplicar. Nunca fazer commit, push, merge ou abrir PR sem permissão específica; preservar `master` e arquivos não rastreados.

## TRABALHO 1 — CADEIA DE EVIDÊNCIAS
Monte uma matriz auditável com colunas:
`ID | critério | fonte verificável | ambiente | procedimento realmente executado | observado | esperado | resultado | severidade | ressalva`.
Critérios obrigatórios:
- SBX-01: conta/app efetivamente do Sandbox, distintos de produção;
- SBX-02: escopo mínimo `shipping-calculate` e callback HTTPS registrado exatamente;
- SBX-03: `state` seguro e autenticação OWNER ativa; retorno sem `code/state` em URL final;
- SBX-04: troca OAuth `authorization_code` **real**, metadata do token no servidor sem vazamento;
- SBX-05: renovação: teste real executado ou **não executado** com cobertura local identificada e risco remanescente;
- SBX-06: cotação `POST /api/v2/me/shipment/calculate` REAL de uma bolsa com medidas/peso/valor declarado coerentes;
- SBX-07: serviços, transportadoras e preço/prazo observados, campos `custom_*` e possíveis `error`, comparados com calculadora Sandbox para mesmo cenário;
- SBX-08: seleção HMAC e total estimado sem pedidos/pagamentos/etiquetas, cotação inválida recusada;
- SBX-09: indisponibilidade do provedor não inventa frete/valor; falhas de timeout, 401, 429, 5xx classificadas, sem ensaios agressivos no provedor;
- SBX-10: tokens e log protegidos, nenhuma credencial em navegador/relatório, nenhuma URL com query sensível;
- SBX-11: túnel fechado ao terminar, callback exposto pelo mínimo período/rota necessário;
- SBX-12: independência dos projetos Docker/bancos, sem side effects não autorizados;
- SBX-13: E2E e regressão técnica suficientes para qualquer patch aplicado, sem atribuir testes a comandos não executados;
- SBX-14: limitações do Sandbox, embalagem 2+ unidades, produção, testes de renovação e cobertura de serviços declarados explicitamente.

Não usar "passou" para item não observado. Diferenciar `PASSOU`, `FALHOU`, `NÃO EXECUTADO`, `INCONCLUSIVO` e `NÃO APLICÁVEL (justificado)`.

## TRABALHO 2 — REVISÃO DE SEGURANÇA E REGRESSÕES
- Conferir secrets server-side; redaction de logs e URLs; ausência de OAuth code/state em HTML, console, screenshots e redirecionamento final, quando evidência disponível.
- Conferir client_id/callback/host fixo/túneis, limites, CORS/CSRF, OWNER ativo e replay; sem relaxar segurança por conveniência.
- Validar permanência de token antigo quando token refresh/exchange falha; serialização de gravação; arquivo ou cofre protegido; sem sobrescrever secrets de E2E.
- Analisar o comportamento `refused` de limpeza no Windows como defesa prevista, não falha; nunca esconder risco residual documentado de corrida do Linux.
- Conferir que a resposta real de cotação não viola o parser; preços em centavos, unidade, prazo e `custom_*` adequados; serviço com `error` descartado; não retornar preço gratuito na indisponibilidade.
- Explicitar limites: state OAuth ainda em memória de processo único, tokens de arquivo local inadequados para deploy multi-instância, bloqueio atual de conexão em produção; essas pendências **continuam válidas após 05.2**.

## TRABALHO 3 — CORREÇÃO MÍNIMA, SOMENTE SE AUTORIZADA
Se detectar incompatibilidade real:
1. Reproduzir o defeito com exemplo **sanitizado** da resposta Sandbox; nunca usar token real em fixture.
2. Classificar `P0` bloqueia homologação por vazamento/autorizações indevidas/preço inventado; `P1` bloqueia por retorno incorreto/cotação inválida; `P2` melhoria segura sem bloqueio imediato.
3. Propor mudança mínima isolada, teste unitário/integrado e compatibilidade regressiva. Não refatorar monorepo inteiro, não atualizar major dependencies e não começar pedidos/pagamentos.
4. Preparar plano de recuperação, critérios de aceite e comandos Windows 5.1; executar apenas com autorização explícita.
5. Se autorizado, testar `pnpm.cmd check`, `pnpm.cmd test:integration` em `donalinna_test`, e os E2E pertinentes; registrar número de testes, tempo, skips e falhas **reais**, além de `git status`, diffs e versões.
6. Após patch, repetir apenas os cenários Sandbox impactados com nova anuência humana. Não declarar sucesso sem evidência.

## TRABALHO 4 — PARECER INDEPENDENTE E ROADMAP
Entregar um **relatório final estruturado**:
1. Sumário executivo com data, ambiente, commit e natureza do provedor.
2. Evidências por SBX-01 a SBX-14; identificadores de capturas/logs redigidos e fontes.
3. Matriz `achado | impacto | evidência | medida | status | responsável`.
4. Segregação de resultados: `SIMULADO`, `SANDBOX REAL`, `NÃO EXECUTADO`, `PRODUÇÃO NÃO VALIDADA`.
5. Parecer: **APROVÁVEL**, **APROVÁVEL COM RESSALVAS** ou **BLOQUEADO**; justificar cada ressalva e dizer exatamente o que resta para avançar.
6. Riscos residuais, inclusive renovação não comprovada se aplicável, serviços limitados, embalagem múltipla, armazenamento multi-instância e avisos de dependências.
7. **Proposta de atualização** em `docs/DEVELOPMENT_ROADMAP.md`, `docs/SHIPPING.md`, `docs/MELHOR_ENVIO_OAUTH.md`, sem apagar histórico nem substituir campos por conclusões sem evidências. Só marcar 05.2 concluída após execução real + aceite humano.
8. Status futuros: Rodada 06 **PENDENTE**, rodada 07 **PENDENTE**, 08–11 planejadas; delimitar o escopo de 06 (pedidos/estoque transacional, idempotência, concorrência, revalidação do frete) e de 07 (Mercado Pago e webhooks), mas **não iniciar nenhuma**.
9. Evidenciar URL oficial, data de consulta e questões a confirmar com provedor; não inventar serviços, valores ou requisitos de conta.

## GATE FINAL
- Se SBX-04 ou SBX-06 não tiver evidência do **provedor oficial**, a 05.2 fica **BLOQUEADA**.
- Se houver tokens expostos, autorização indevida, alteração de banco errado ou preço fictício apresentado como real, classificar bloqueio crítico, orientar contenção **não destrutiva** e pedir intervenção humana.
- Se estiver aprovável, entregar **parecer e proposta documental** ao proprietário e **parar** para decisão formal. Não proclamar homologação automática e não disparar Rodada 06 por conta própria.

**A aprovação formal futura da 05.2 exige aceite explícito do proprietário; o presente prompt não substitui esse aceite.**
