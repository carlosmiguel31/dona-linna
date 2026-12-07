# HANDOFF — onde paramos (Dona Linna)

Documento de passagem de contexto para continuar o desenvolvimento em outro ambiente (Claude Code
em servidor). Escrito em 07/12/2026. Regras permanentes: [`../CLAUDE.md`](../CLAUDE.md).

## 1. Situação em uma frase

Rodadas 00 a **05.1.1.2** entregues; a **05.1.1 (com 05.1.1.2) foi homologada tecnicamente com
ressalvas em 23/11/2026**. A próxima etapa é a **Rodada 05.2 — homologação real do Melhor Envio
Sandbox**, a ser executada por três megaprompts; **nenhum deles foi executado ainda** (nem o
pré-flight).

## 2. Versão de referência do repositório

Repositório: `github.com/carlosmiguel31/dona-linna`. Referência: **`master` do GitHub**, que já
contém (via PR #1, merge `4a83f27`):

- todo o código até a Rodada 05.1.1.2 (último commit de código da linha original: `22fb045`);
- `fd3e514` — ajuste do teste do guard para restringir a regressão específica de Linux ao Linux;
- `839760f` — registro da homologação técnica da 05.1.1 e dos gates da 05.2 no roadmap
  (seção "Marco de homologação — 23/11/2026" em `docs/DEVELOPMENT_ROADMAP.md`);
- `8236370`, `b0f3c14`, `b0ba16a` — os três megaprompts da 05.2 em `docs/prompts/`.

Em caso de divergência entre este documento e o roadmap, **vale o roadmap**. Ao começar:
`git log --oneline -10`, `git status`. Não reescrever histórico nem forçar push.

## 3. Histórico das rodadas (resumo)

| Rodada    | Entrega                                                                                                                                                                                  | Situação                                                       |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 00        | Fundação: monorepo pnpm, Node 24, lint/format/typecheck, CI local                                                                                                                        | homologada                                                     |
| 01.A–01.C | Catálogo e estoque (Prisma), autenticação admin (sessões, papéis OWNER/MANAGER/VIEWER, CSRF, auditoria), catálogo no admin                                                               | homologadas                                                    |
| 02        | Vitrine Next.js (catálogo público, somente leitura)                                                                                                                                      | homologada                                                     |
| 03 / 03.1 | Área comercial do admin: banners (upload), cupons, configurações                                                                                                                         | homologadas                                                    |
| 04        | Sacola e checkout **sem pedido e sem pagamento** (cotação no servidor, cupom em prévia)                                                                                                  | homologada (correção do aviso de cupom duplicado entrou na 05) |
| 05        | Frete Melhor Envio: `POST /v1/store/shipping/quote`, vale assinado HMAC por modalidade, total estimado no servidor, cache, limites, embalagem "1 bolsa por envio"                        | entregue; Sandbox real pendente                                |
| 05.1      | Conexão OAuth 2.0 do Melhor Envio pelo painel (OWNER), callback com state de uso único, tokens só no servidor                                                                            | entregue; testada só com provedor HTTP simulado                |
| 05.1.1    | Hardening OAuth: revalidação da OWNER no callback (D-062), `Object.hasOwn` no retorno do painel, auditoria success/denied/failure, proteção do arquivo de tokens do E2E                  | homologada c/ ressalvas (23/11)                                |
| 05.1.1.2  | Limpeza segura dos tokens do E2E: identidade da pasta/arquivo, exclusão pelo descritor da pasta (`/proc/self/fd`) no Linux, fail-closed no Windows/macOS; mensagens sem afirmar conteúdo | homologada c/ ressalvas (23/11)                                |

Evidências registradas na homologação de 23/11/2026 (Windows do dono, Node 24.22.3, pnpm 10.34.9,
PostgreSQL 17.12 em 127.0.0.1:5433, bancos `donalinna_dev` e `donalinna_test` separados):
473 testes de aplicação + 24 verificações do guard aprovados (4 skips por privilégio/ambiente,
que **não** contam como aprovados); 309 testes de integração (14 arquivos, 23 casos OAuth);
E2E `melhorenvio-oauth` no Chrome do Windows 11/11 etapas, provedor **simulado**; limpeza do
arquivo de tokens no Windows recusada por desenho (`platform_without_anchored_delete`). Detalhes
no "Marco de homologação" do roadmap.

## 4. Onde paramos exatamente — Rodada 05.2

Objetivo (roadmap): conectar uma conta **real do Sandbox** do Melhor Envio, receber o callback
real, confirmar tokens e renovação sem expor segredos, fazer uma cotação real de **uma** bolsa,
confirmar o formato real da resposta (a documentação oficial não publica o schema do 200), conferir
preço/prazo/modalidades e registrar evidências com credenciais ocultadas.

Os três megaprompts estão em `docs/prompts/` e devem ser seguidos **na ordem**, um por vez,
cada um parando no seu gate até aprovação do dono:

1. **`RODADA-05-2-MEGAPROMPT-01-PREFLIGHT.md` — próximo passo.** Pré-flight independente:
   investigação e entregáveis **exclusivamente documentais** (evidências, lacunas, riscos,
   dependências, parecer). Sem alterar código, instalar pacotes, mexer em Git, banco ou Docker e
   sem conectar ao Sandbox. Termina no "GATE DE PARADA": entregar o relatório e esperar.
   **Ainda não foi executado.**
2. **`RODADA-05-2-MEGAPROMPT-02-EXECUCAO.md`** — execução controlada (gates 0–6: inventário,
   configuração do Sandbox pelo operador, início dos serviços, OAuth real com ação humana,
   cotação real de uma bolsa, evidências, encerramento). Escrito para **Windows PowerShell 5.1**;
   executar em outro ambiente (ex.: servidor Linux) só com adaptação aprovada pelo dono.
3. **`RODADA-05-2-MEGAPROMPT-03-AUDITORIA.md`** — auditoria da cadeia de evidências, revisão de
   segurança, correção mínima só se autorizada, parecer e roadmap.

Pendências que o pré-flight deve considerar:

- Túnel HTTPS com endereço fixo para o callback e cadastro idêntico no aplicativo do Sandbox
  (`docs/MELHOR_ENVIO_OAUTH.md` §4–§5, §7).
- Variáveis no servidor (somente nomes; valores nunca na conversa): `MELHOR_ENVIO_CLIENT_ID`,
  `MELHOR_ENVIO_CLIENT_SECRET`, `MELHOR_ENVIO_REDIRECT_URI`, `MELHOR_ENVIO_ADMIN_RETURN_URL`,
  `MELHOR_ENVIO_CONTACT_EMAIL`, `SHIPPING_ORIGIN_CEP` (CEP **real** de postagem),
  `SHIPPING_QUOTE_SECRET`.
- Leitura da resposta de cotação é defensiva; confirmar campos reais (`custom_price`,
  `custom_delivery_range`, `company.name`, `error`, `packages`).
- Embalagem para **2+ bolsas** continua bloqueada (`single_unit_only`) até haver dimensões e
  estratégia validadas.
- Regras de frete grátis e prazo de manuseio: escopo remanescente, decidir antes do lançamento.

## 5. Ressalvas conhecidas (não esquecer)

- No Windows a limpeza do arquivo de tokens do E2E sempre recusa por desenho (fail-closed): os
  arquivos temporários de teste ficam no tmpdir e **não devem ser apagados por rotina genérica**,
  só após verificar identidade e conteúdo (`docs/MELHOR_ENVIO_OAUTH.md`).
- 4 skips do guard (dependentes de privilégio/ambiente) precisam continuar documentados; reconciliar
  a contagem documental de casos do guard com a observada (ressalva da homologação).
- Aviso de depreciação do `pg` na integração (sem falhas).
- `pnpm test:integration` precisa que o Prisma obtenha o binário do schema-engine; se o ambiente
  bloquear o download, registrar o bloqueio — `INTEGRATION_SKIP_MIGRATE=1` **não é equivalente**.
- States OAuth ficam em memória (uma instância) e a conexão OAuth é bloqueada com
  `NODE_ENV=production` até existir armazenamento compartilhado; tokens em arquivo local
  (`.secrets/melhor-envio.json`, ignorado pelo Git). Itens de produção em
  `docs/MELHOR_ENVIO_OAUTH.md` §10.
- Auditoria da conexão usa o evento `settings_updated` (sem migration); eventos dedicados ficam
  para antes de produção.
- Embalagem multi-bolsa e formato real da resposta do Melhor Envio: pendentes da 05.2.

## 6. Próximas rodadas (depois da 05.2)

06 Pedidos e estoque transacional · 07 Pagamentos (Mercado Pago) · 08 Operação do pedido
(etiquetas, rastreio, reembolsos) · 09 Administração completa · 10 Conformidade e endurecimento ·
11 Lançamento. Escopo e critérios em `docs/DEVELOPMENT_ROADMAP.md`.

## 7. Primeiros passos no servidor

1. `node -v` (24.x) e `pnpm -v` (10.34.x); `pnpm install --frozen-lockfile`.
2. Criar `apps/api/.env` e `infra/.env` a partir dos `.env.example` **no servidor** (valores reais
   só lá). Nunca commitar.
3. `pnpm db:up` → `pnpm db:migrate:deploy` → `pnpm check` → `pnpm test:integration`.
4. Conferir a versão (seção 2).
5. Ler o roadmap (começando pelo "Marco de homologação — 23/11/2026") e o Megaprompt 01, e
   executar **apenas** o pré-flight, entregando o relatório para aprovação. Os passos 1–3 acima
   envolvem instalação e banco: no pré-flight, fazê-los só se o dono autorizar (o Megaprompt 01 é
   somente leitura).
