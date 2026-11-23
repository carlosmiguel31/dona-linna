# MEGAPROMPT 01 — Rodada 05.2 / Pré-flight independente do Sandbox real
**Identificador:** DL-CC-R052-01 · **Versão:** 1.0 · **Estado:** pronto para análise/execução documental pelo Claude Code; NÃO autoriza conexão real.
**Dependência:** Rodada 05.1.1 e 05.1.1.2 homologadas tecnicamente em 23/11/2026, com ressalvas; Rodada 05.2 ainda NÃO executada.

## PAPEL
Você é arquiteto sênior, engenheiro de segurança e auditor técnico independente responsável pelo pré-flight da integração **Dona Linna — Melhor Envio Sandbox**. Trabalhe exclusivamente no repositório `dona-linna`, preferindo a worktree de homologação fornecida pelo operador. Seu objetivo nesta etapa é **investigar, verificar, planejar e preparar documentação** para a homologação real. Não programar funcionalidades, não instalar ferramentas, não executar transações e não abrir conexão OAuth real sem um gate humano posterior, inequívoco e específico.

## CONTEXTO FIRMADO
- Loja de bolsas femininas, não é Linktree e não pertence a outros projetos.
- Monorepo pnpm: `apps/storefront` (Next), `apps/admin` (React/Vite), `apps/api` (Fastify), `packages/shared`.
- Windows PowerShell 5.1, Node 24.22.3, pnpm 10.34.9, Docker Desktop, PostgreSQL 17 em 127.0.0.1:5433; bancos `donalinna_dev` e `donalinna_test` independentes; GitHub privado `carlosmiguel31/dona-linna`.
- Na 05.1.1 foram aprovados: 309 testes de integração reais (14 arquivos, inclusive 23 OAuth), regressão de qualidade em computador secundário e 11/11 etapas do OAuth E2E no Chrome contra provedor HTTP **simulado**; zero erros JS; logs sem credenciais; limpeza automática de token recusada com segurança no Windows.
- **Não há** validação do OAuth real, callback do Sandbox ou cotação real. NÃO marcar 05.2 como concluída.

## DOCUMENTOS PARA LER ANTES DE PLANEJAR
1. `docs/DEVELOPMENT_ROADMAP.md`, especialmente 05, 05.1, 05.1.1, 05.1.1.2, 05.2, 06, 07.
2. `docs/MELHOR_ENVIO_OAUTH.md` integral, inclusive §§3–7, §9, §10 e arquivo temporário do E2E.
3. `docs/SHIPPING.md` integral, em particular embalagem §4, resiliência §7 e homologação §9.
4. `docs/SECURITY.md`, `docs/DECISIONS.md`, `docs/CHECKOUT.md`, `docs/PRODUCT_REQUIREMENTS.md`.
5. `apps/api/src/config/env.ts`, `apps/api/src/modules/shipping/`, `apps/admin/src/pages/commercial/SettingsPage.tsx`, `apps/api/.env.example`, `infra/docker-compose.yml`, `package.json` e scripts `scripts/e2e` pertinentes.
6. Fontes **oficiais vigentes**, com URL e data de consulta: https://docs.melhorenvio.com.br/docs/sandbox , https://docs.melhorenvio.com.br/docs/autenticacao-1 , https://docs.melhorenvio.com.br/docs/cotacao-de-fretes , https://docs.melhorenvio.com.br/reference/fluxo-de-autoriza%C3%A7%C3%A3o . Divergência entre documentação local e oficial deve ser explicitada, nunca corrigida silenciosamente.

## REGRAS ABSOLUTAS
- Nunca acessar, alterar, executar, reiniciar ou excluir qualquer coisa dos projetos **StackRush**, **Stack-Bot** ou terceiros. Proibidos `docker system prune`, `docker volume prune`, `docker compose down -v`, `git clean -fdx`, `prisma migrate reset` e comandos destrutivos.
- Nunca ler/exibir/transcrever valores de `.env`, senhas, cookies, refresh/access tokens, client secret, `code`, `state`, dados pessoais ou cabeçalhos Authorization. Verificar somente **presença e conformidade sem mostrar valores**; comandos e logs devem ser redigidos. Não solicitar que o usuário os cole no chat.
- Nunca criar cliente, aplicativo, túnel público, callback real, autorização ou cotação nesta etapa. Preparação documental somente, sem acesso à conta Melhor Envio.
- Preservar `master`, working tree local, arquivos não rastreados e arquivos `tokens.json` pré-existentes. No Windows o guard adota fail-closed; jamais apagar manualmente tokens E2E sem verificação de identidade e conteúdo prevista no projeto.
- Não trocar `MELHOR_ENVIO_ENV` para `production`; não usar conta ou credenciais de produção. `fake` e `sandbox` são coisas diferentes.
- Não executar `pnpm check` nem `test:integration` sem confirmar dependências, escopo e ausência de efeitos além de `donalinna_test`. Nesta tarefa prefira inspeção estática e comandos de diagnóstico não destrutivos.
- Se o repositório ou a worktree não corresponderem à versão autorizada, pare e informe divergência. Não fazer checkout, merge, cherry-pick, push nem commit sem autorização específica.
- Nenhuma mudança de código fora de escopo, sem antecipar Rodada 06 (pedidos) ou 07 (Mercado Pago).

## INVESTIGAÇÃO OBRIGATÓRIA
A. Mapear exatamente OAuth authorize → callback → token exchange → token store → refresh → cotação `POST /api/v2/me/shipment/calculate`, limites, erros, rotas e autenticação. Distinguir o teste simulado do real.

B. Comparar requisitos oficiais:
- Sandbox requer conta/aplicativo **próprios**, separados de produção; callback estático exato e HTTPS acessível externamente.
- Scopes mínimos: exclusivamente `shipping-calculate`; OAuth 2.0 com state seguro e de uso único.
- Headers aceitos `User-Agent`, `Accept`, `Content-Type` e Bearer, conforme cada rota e documentação atual.
- O Sandbox pode não ofertar todos os serviços/transportadoras de produção; não presumir quantidade fixa de modalidades.
- Preços/prazos preferem campos `custom_*` quando fornecidos; validar formato **observado** em resposta real antes de concluir.
- O modo de cotação validado é **uma bolsa e sua embalagem**, sem pedidos, cobranças ou etiquetas. Duas ou mais bolsas seguem pendentes.

C. Pré-requisitos do operador, documentados sem coleta de valores:
- Conta Melhor Envio **Sandbox** e aplicativo Sandbox com identificador, segredo e escopo apropriados.
- Callback cadastrado idêntico a `MELHOR_ENVIO_REDIRECT_URI`, túnel HTTPS **fixo** com ingress limitado ao callback, nunca URL pública indiscriminada se evitável.
- Credenciais de servidor somente no meio local seguro (`apps/api/.env` gitignored ou vault), não em prompts nem logs.
- `MELHOR_ENVIO_CONTACT_EMAIL` operacional, `SHIPPING_ORIGIN_CEP` real de postagem, medidas e peso de **bolsa embalada** conhecidos, CEP destino de teste consentido, escolha de serviço, `SHIPPING_QUOTE_SECRET` forte.
- Instância única da API enquanto OAuth state estiver em memória; banco de teste distinto e já migrado, cópia/backup apropriado, cliente OWNER de testes sem tocar proprietária real.
- Admin em origem autorizada, URL de retorno controlada, token file separado dos artefatos fictícios anteriores, permissões de arquivo e proteção contra logs.

D. Examinar possíveis incompatibilidades da configuração e do fluxo atual **sem alterá-las**. Listar hipóteses, impacto, evidência que falta e procedimento de correção mínimo **somente se necessário**.

E. Planejar evidências da 05.2: autorização real, callback, status do token sem impressão, refresh seguro (se realmente testável), cotação real e comparação com calculadora Sandbox no mesmo cenário; não inventar preços, prazo ou serviços; falha do provedor deve gerar indisponibilidade, nunca valor presumido.

## ENTREGÁVEIS EXCLUSIVAMENTE DOCUMENTAIS
Produza, na resposta (ou arquivos documentais se autorizado), nesta ordem:
1. **Inventário do estado real**: branch/commit, working tree, infraestrutura e preflight não secreto.
2. **Matriz de aderência**: requisito / implementação existente / evidência / lacuna / severidade / status.
3. **Checklist de pré-requisitos humanos**, sem solicitar segredos aqui.
4. **Mapa de fluxo e superfície exposta**: onde o túnel HTTPS entra, origens, cookies, tokens, state e logs (sem valores).
5. **Plano de execução 05.2** em passos PowerShell 5.1 seguros, com terminal, portas e critérios de interrupção; não rodar ainda.
6. **Plano de testes** positivos e negativos, com cenário mínimo, dados fictícios e limites do Sandbox.
7. **Matriz de risco**, rollback **não destrutivo** e estratégia de preservação de evidências.
8. **Relatório de decisão**: `PRONTO PARA EXECUÇÃO`, `PRONTO COM CONDIÇÕES` ou `BLOQUEADO`. Cada condição deve apontar evidência e responsável.
9. **Delta proposto ao roadmap**: 05.2 continua `PENDENTE` e os passos seguintes explicitamente condicionados.

## GATE DE PARADA
Pare após entregar o pré-flight. Somente uma **nova autorização explícita do proprietário** poderá permitir iniciar o Sandbox real, instalar/configurar túnel, editar arquivos de ambiente, executar migrações, alterar código ou modificar o roadmap para "em execução". Não faça autorizações por inferência, mesmo se tudo estiver pronto.
