# Conexão OAuth 2.0 com o Melhor Envio (Rodada 05.1)

A proprietária conecta a conta do Melhor Envio pelo painel (**Configurações → Frete**). A API
recebe o retorno, troca o código pelos tokens e os grava **só no servidor**. A cotação de frete da
Rodada 05 passa a usar esse token, com renovação automática.

> **Situação:** fluxo validado com testes automatizados e E2E contra um **provedor HTTP
> simulado**. **A conexão com o Sandbox real ainda não foi feita.** Só depois de conectar uma
> conta Sandbox, receber o callback, gravar os tokens e obter uma cotação real (seção 7) a
> integração pode ser considerada homologada.

## 1. Arquitetura

```
Painel (OWNER)                    API                                     Melhor Envio
──────────────                    ───                                     ────────────
"Conectar" ── POST /v1/admin/shipping/oauth/start ──►
              (sessão + origem + token CSRF + settings:write + OWNER)
                                   gera state (32 bytes, 10 min, uso único, ligado à OWNER)
          ◄── { authorizeUrl }     auditoria: authorization_started
navegador vai até authorizeUrl ─────────────────────────────────────────► /oauth/authorize
                                                                           (login + autorizar)
          ◄──────────────────── redirect para MELHOR_ENVIO_REDIRECT_URI?code&state ──
GET /v1/shipping/melhor-envio/oauth/callback ──►
                                   consome o state → POST /oauth/token ──► (authorization_code)
                                   valida resposta → grava par (escrita atômica)
          ◄── 303 MELHOR_ENVIO_ADMIN_RETURN_URL?melhorEnvio=connected|denied|expired|failed
painel mostra aviso genérico, limpa a query e recarrega o estado
```

| Peça                        | Arquivo                                                                   |
| --------------------------- | ------------------------------------------------------------------------- |
| Estados pendentes (memória) | `apps/api/src/modules/shipping/oauth-state.ts`                            |
| Troca do código e gravação  | `token-store.ts` (`exchangeCode`, mesma escrita atômica da renovação)     |
| Início, conclusão e estado  | `service.ts` (`startAuthorization`, `completeAuthorization`, `status`)    |
| Rotas                       | `routes.ts` (`adminShippingOAuthRoutes`, `shippingOAuthCallbackRoutes`)   |
| Validação da configuração   | `apps/api/src/config/env.ts`                                              |
| Logs sem `code`/`state`     | `apps/api/src/lib/logger.ts` (`safeLogUrl`)                               |
| Painel                      | `apps/admin/src/pages/commercial/SettingsPage.tsx` (`ShippingStatusCard`) |

Não há segundo armazenamento de tokens: o mesmo arquivo `MELHOR_ENVIO_TOKEN_FILE` (padrão
`.secrets/melhor-envio.json`, fora do Git) serve à conexão, à renovação e ao comando
`pnpm melhorenvio:token`.

## 2. Fluxo OAuth (documentação oficial)

- Autorização: `{host}/oauth/authorize?client_id&redirect_uri&response_type=code&state&scope`.
  Escopo solicitado: **apenas `shipping-calculate`**.
- Troca: `POST {host}/oauth/token` com `grant_type=authorization_code`, `client_id` (inteiro),
  `client_secret`, `redirect_uri` (idêntico ao cadastrado) e `code`; cabeçalho `User-Agent`
  "Aplicação (e-mail técnico)".
- Resposta: `token_type` Bearer, `expires_in` (2592000 s = 30 dias), `access_token`,
  `refresh_token` (45 dias). Validados antes de gravar; `expires_at` calculado no servidor.
- `host` vem **só** de `MELHOR_ENVIO_ENV` (`sandbox` → `https://sandbox.melhorenvio.com.br`,
  `production` → `https://melhorenvio.com.br`). Sem redirecionamento seguido, com tempo limite.
- Recusa da proprietária: o padrão OAuth devolve `error=access_denied`; a documentação do
  Melhor Envio não descreve esse retorno, então ele é tratado de forma defensiva (qualquer
  `error` encerra a tentativa sem troca).

Proteções do callback: state obrigatório, formato fixo, validade de 10 min, uso único (o state é
consumido mesmo quando há erro), replay detectado, limite por IP
(`MELHOR_ENVIO_OAUTH_CALLBACK_RATE_LIMIT_PER_MINUTE`), `Cache-Control: no-store`,
`Referrer-Policy: no-referrer`. A query nunca vai para logs e a URL final leva só o resultado
genérico. Até 3 tentativas pendentes por administradora (a mais antiga deixa de valer) e 20 no
total.

Por que o callback não exige a sessão: o cookie do painel é `SameSite=Strict` e não acompanha um
redirecionamento vindo de outro site. A ligação com a OWNER é feita pelo state, emitido só para
ela.

### Revalidação da OWNER no callback (Rodada 05.1.1, D-062)

O state identifica **quem iniciou** a conexão, mas não é uma autorização permanente. Depois de
consumir o state e **antes de qualquer chamada externa**, a API consulta o banco e exige que a
administradora ainda exista, seja `OWNER` e esteja `active`.

Se ela foi rebaixada ou desativada durante a autorização (entre clicar em "Conectar" e voltar do
Melhor Envio):

- nenhuma troca do código é feita (`/oauth/token` não é chamado);
- os tokens anteriores ficam exatamente como estavam e o cache de cotações não é limpo;
- o state já foi consumido: repetir o callback também é recusado (replay);
- o painel recebe só `melhorEnvio=failed`; a auditoria registra `failure` com
  `reason=owner_not_active`, sem code, state ou tokens.

Outra OWNER ativa pode iniciar uma nova conexão normalmente.

### Classificação na auditoria

| Situação                                                                                                   | `result`  |
| ---------------------------------------------------------------------------------------------------------- | --------- |
| Conectado                                                                                                  | `success` |
| Recusa explícita no Melhor Envio (`access_denied`), mesmo com administradora                               | `denied`  |
| State ausente, inválido, expirado ou repetido (sem administradora válida)                                  | `denied`  |
| Falha técnica ligada a uma administradora (troca recusada, indisponível, resposta inválida, OWNER inativa) | `failure` |

## 3. Variáveis (`apps/api/.env`, somente servidor)

| Variável                                            | Regra                                                                                                                                  |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `MELHOR_ENVIO_ENV`                                  | `sandbox` para homologar                                                                                                               |
| `MELHOR_ENVIO_CLIENT_ID`                            | inteiro positivo (Área Dev. do Melhor Envio)                                                                                           |
| `MELHOR_ENVIO_CLIENT_SECRET`                        | secret do aplicativo — nunca em `.env.example`, painel ou conversa                                                                     |
| `MELHOR_ENVIO_REDIRECT_URI`                         | `https://<seu-túnel>/v1/shipping/melhor-envio/oauth/callback` — absoluto, https, sem `?`/`#`, **idêntico** ao cadastrado no aplicativo |
| `MELHOR_ENVIO_ADMIN_RETURN_URL`                     | página fixa do painel, origem em `ADMIN_ORIGINS`, sem query. Ex.: `http://localhost:5173/#/configuracoes`                              |
| `MELHOR_ENVIO_CONTACT_EMAIL`                        | e-mail técnico do `User-Agent`                                                                                                         |
| `MELHOR_ENVIO_TOKEN_FILE`                           | onde o par é gravado (padrão `.secrets/melhor-envio.json`)                                                                             |
| `MELHOR_ENVIO_OAUTH_CALLBACK_RATE_LIMIT_PER_MINUTE` | padrão 20                                                                                                                              |

Nada disso é obrigatório para a API subir: faltando algo, o painel mostra "Conexão pelo painel
indisponível. Falta no servidor: …" (só nomes, nunca valores) e o início responde 503.
`MELHOR_ENVIO_FAKE_HOST` existe só para o E2E (provedor simulado em `http://127.0.0.1:porta`,
aceito apenas com `MELHOR_ENVIO_ENV=fake`, que já exige banco `*_test`).

## 4. Túnel HTTPS (homologação local)

O Melhor Envio precisa redirecionar o navegador para um endereço **https público** que chegue à
API local (porta 3333). Use um túnel com **endereço fixo**: o callback cadastrado no aplicativo
precisa ser idêntico ao `MELHOR_ENVIO_REDIRECT_URI`, então endereços aleatórios exigiriam editar o
aplicativo a cada execução.

Exemplo com Cloudflare Tunnel nomeado (recomendado — dá para expor **só** o callback):

```yaml
# ~/.cloudflared/config.yml  (fora do repositório)
tunnel: <id-do-tunel>
credentials-file: C:\Users\<voce>\.cloudflared\<id-do-tunel>.json
ingress:
  - hostname: frete-dev.<seu-dominio>
    path: ^/v1/shipping/melhor-envio/oauth/callback$
    service: http://127.0.0.1:3333
  - service: http_status:404
```

```powershell
cloudflared tunnel run <nome-do-tunel>
```

Alternativa: ngrok com domínio fixo (`ngrok http 3333 --url=<seu-dominio-fixo>`) — neste caso a
API inteira fica pública enquanto o túnel estiver aberto. Em qualquer caso: abra o túnel só
para conectar e feche em seguida.

O painel continua em `http://localhost:5173`. Só o callback passa pelo túnel.

## 5. Cadastro do callback no Melhor Envio

1. Entre no **Sandbox** (`https://sandbox.melhorenvio.com.br`) → Integrações → Área Dev.
2. Crie o aplicativo (ou edite) com o callback **exatamente**
   `https://frete-dev.<seu-dominio>/v1/shipping/melhor-envio/oauth/callback`.
3. Copie o Client ID e o Secret **direto para o `apps/api/.env`** do servidor (nunca para
   conversas, documentos compartilhados ou Git).

Erro "client invalid" no Melhor Envio = callback cadastrado diferente do `redirect_uri` ou Client
ID errado (FAQ oficial).

## 6. Recuperação de falhas

| Aviso no painel                                          | Causa provável                                                                                                                                                                      | O que fazer                                                          |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| "A autorização foi cancelada no Melhor Envio."           | a proprietária recusou                                                                                                                                                              | Conectar de novo                                                     |
| "O pedido de conexão expirou…"                           | mais de 10 min, ou outra tentativa mais nova                                                                                                                                        | Conectar e concluir logo                                             |
| "Não foi possível concluir a conexão…"                   | state inválido/repetido, API reiniciada no meio, OWNER rebaixada/desativada durante a autorização (`owner_not_active`), code recusado, Melhor Envio indisponível, resposta inválida | Ver o log da API (`oauth_callback`, campo `reason`) e tentar de novo |
| "Conexão pelo painel indisponível. Falta no servidor: …" | variável ausente                                                                                                                                                                    | Preencher e reiniciar a API                                          |
| Botão não leva ao Melhor Envio                           | túnel fechado / callback diferente                                                                                                                                                  | Conferir túnel e cadastro                                            |

Os motivos técnicos ficam no log e na auditoria (`settings_updated`, `area=melhor_envio_oauth`,
`step`, `outcome`, `reason`) — sem code, state ou tokens. Em qualquer falha, **o par anterior
continua valendo**: ele só é substituído depois de uma resposta válida.

Reiniciar a API apaga os states pendentes (memória): basta clicar em conectar de novo.

## 7. Teste no Sandbox real (homologação)

1. Configure as variáveis da seção 3 e o túnel da seção 4; reinicie a API.
2. `pnpm melhorenvio:token status` deve mostrar o ambiente sandbox (o token pode ainda não
   existir).
3. Painel → Configurações → Frete: "Não conectado" e o botão **Conectar Melhor Envio**
   habilitado.
4. Clique, entre no Sandbox, autorize. Você volta ao painel com "Melhor Envio conectado." e o
   status "Conectado", validade (cerca de 30 dias) e renovação automática "Sim".
5. `pnpm melhorenvio:token status` mostra origem "arquivo", validade e renovação — nunca o
   token.
6. Na loja, sacola com 1 bolsa, CEP de teste, **Calcular frete**: modalidades reais do Sandbox
   (sem o selo de simulação).
7. Registre aqui a data, os serviços retornados e o formato da resposta (pendência da Rodada 05,
   docs/SHIPPING.md §9). Só então a integração pode ser classificada como homologada.

## 7.1. Testes automatizados (provedor simulado)

| Camada                       | Arquivo                                                             | Cobertura                                                                                                                                                                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unitário                     | `apps/api/tests/oauth.test.ts`                                      | state (geração, expiração, uso único, replay, limites), resposta de `/oauth/token`, falhas de rede, configuração, logs                                                                                                                                                      |
| Integração (PostgreSQL real) | `apps/api/tests/integration/shipping-oauth.test.ts`                 | início por OWNER, VIEWER/MANAGER/CSRF recusados, callback válido/sem state/expirado/repetido/negado, troca bem-sucedida e com falha, tokens antigos preservados, nenhum segredo em logs, **OWNER rebaixada e desativada (05.1.1)**, **classificação da auditoria (05.1.1)** |
| Painel                       | `apps/admin/tests/commercial.test.tsx`                              | conectar/reconectar, falhas, hosts permitidos, retorno — inclusive `constructor`, `toString`, `__proto__` ignorados (05.1.1)                                                                                                                                                |
| Arquivo de tokens do E2E     | `scripts/e2e/token-file-guard.test.mjs` (`pnpm test:scripts`)       | caminhos recusados, arquivo preexistente preservado, escape, links simbólicos, limpeza só do arquivo criado                                                                                                                                                                 |
| E2E (navegador)              | `scripts/e2e/melhor-envio-oauth.mjs` (`pnpm e2e:melhorenvio-oauth`) | fluxo completo contra o provedor HTTP simulado                                                                                                                                                                                                                              |

### Arquivo temporário de tokens do E2E (Rodadas 05.1.1 e 05.1.1.2)

O E2E faz a API gravar tokens de TESTE num arquivo próprio. Para que ele nunca apague nem altere
um arquivo de verdade (`scripts/e2e/token-file-guard.mjs`):

1. Crie o arquivo da execução — uma pasta nova, exclusiva, filha direta do diretório temporário
   do sistema:
   ```powershell
   $env:E2E_ME_TOKEN_FILE = node scripts/e2e/token-file-guard.mjs new
   ```
   Use o mesmo caminho em `MELHOR_ENVIO_TOKEN_FILE` da API iniciada para o E2E.
2. O script recusa, antes de qualquer efeito: nome diferente de `tokens.json`; pasta fora do
   tmpdir real (inclusive por link simbólico) ou sem o prefixo `dl-me-oauth-e2e-`; caminhos com
   `..`; arquivo que seja link simbólico; e **arquivo que já exista** (aborta sem tocá-lo).
3. Identidade: na validação, registra a identidade da pasta (dispositivo + inode/ID de arquivo,
   em `bigint`) e do tmpdir; quando o E2E confirma a conexão, registra a do `tokens.json`
   (dispositivo, inode, tamanho e mtime em ns, conferidos por `lstat` **e** por `open`+`fstat`).
4. Limpeza (**fail-closed** — na dúvida, não apaga):
   - **Linux:** abre a pasta com `O_DIRECTORY | O_NOFOLLOW`, confere pelo descritor que é a
     mesma pasta (inode), do mesmo usuário, com permissão 0700, ainda no caminho original e com o
     mesmo tmpdir; confere a identidade do arquivo; e apaga por
     `/proc/self/fd/<fd>/tokens.json` — **através do descritor da pasta original**. Assim, mesmo
     que a pasta seja trocada por outra, por link ou por junction depois das verificações, o
     `unlink` nunca alcança o novo destino.
   - **Windows e macOS:** o Node não oferece exclusão relativa a um descritor (`unlinkat`) nem
     por identidade; a ausência de corrida não pode ser demonstrada. **Nada é apagado.** A função
     apenas classifica o estado, conferindo a identidade da pasta (e do tmpdir) **antes e
     depois** de olhar o arquivo — se a pasta não puder ser confirmada nas duas leituras, nada é
     afirmado sobre o arquivo.
   - Divergência comprovada (pasta substituída, link/junction, arquivo trocado ou alterado,
     arquivo não registrado) → `refused` com motivo; erro na verificação → `unverifiable`. Nenhuma
     exclusão em ambos.

   | Resultado      | Motivo                                            | Significado                                                                        |
   | -------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------- |
   | `removed`      | `ok`                                              | arquivo da execução apagado (só Linux, identidade conferida)                       |
   | `absent`       | `not_created`                                     | o arquivo nunca foi criado (ausência conferida na pasta registrada)                |
   | `refused`      | `platform_without_anchored_delete`                | é o arquivo da execução, mas o sistema não permite exclusão segura (Windows/macOS) |
   | `refused`      | `dir_replaced` / `tmp_replaced` / `dir_untrusted` | a pasta não é mais a da execução                                                   |
   | `refused`      | `file_replaced` / `file_not_recorded`             | o arquivo não é (ou não se sabe se é) o da execução                                |
   | `unverifiable` | `check_failed:<código>`                           | a verificação falhou; nada é afirmado                                              |

   A mensagem do E2E (`cleanupMessage`) nunca lê nem mostra o conteúdo, não afirma o que o
   arquivo contém e não recomenda apagar: informa que a limpeza automática foi recusada, que nada
   foi removido e que **a identidade da pasta e do arquivo e o conteúdo precisam ser verificados
   antes de qualquer remoção manual**. Quando a pasta ou o arquivo foram substituídos, avisa que o
   caminho registrado pode não apontar mais para um arquivo da execução.
   - Nunca há exclusão recursiva e a pasta da execução não é removida (fica vazia no tmpdir).

5. Risco residual (Linux): entre a última verificação do arquivo e o `unlink`, um processo com
   escrita na **própria pasta da execução** (0700: o mesmo usuário ou root) poderia trocar o
   `tokens.json` dentro dela. A troca da **pasta** — o cenário encontrado na auditoria — não altera
   o alvo da exclusão. A implementação **não** é declarada livre de corrida em sentido absoluto.

| Sistema | `lstat` em link/junction               | Exclusão ancorada     | Comportamento da limpeza          |
| ------- | -------------------------------------- | --------------------- | --------------------------------- |
| Linux   | link aparece como link                 | sim (`/proc/self/fd`) | apaga só com identidade conferida |
| Windows | link **e junction** aparecem como link | não                   | nunca apaga; classifica o estado  |
| macOS   | link aparece como link                 | não                   | nunca apaga; classifica o estado  |

No Windows, criar links simbólicos exige Modo de Desenvolvedor/administrador: os testes desses
casos são pulados sem a permissão, e a cobertura equivalente vem dos casos de **junction** (sem
privilégio) e de troca de pasta. Testes: `scripts/e2e/token-file-guard.test.mjs` (30 casos,
incluindo a reprodução exata do problema da auditoria, duas substituições determinísticas da
pasta — antes da abertura e imediatamente antes do `unlink` — e o caminho de Windows/macOS
**simulado** via `process.platform`, que executa o mesmo código mas sobre o sistema de arquivos
do Linux; a execução no Windows real fica a cargo da homologação humana).

## 8. Renovação dos tokens

Sem mudança em relação à Rodada 05: com `refresh_token` no arquivo e Client ID/Secret
configurados, a API renova quando faltam menos de 3 dias ou após um 401 (uma vez, sem chamadas
paralelas), gravando o novo par no mesmo arquivo. Renovação e nova conexão são serializadas
(nenhuma sobrescreve a outra). O `refresh_token` vale 45 dias: se a loja ficar mais de 45 dias
sem cotar nem renovar, reconecte pelo painel.

## 9. Limitações da homologação local

- States pendentes só na memória do processo: **uma única instância** da API.
- Por isso a conexão pelo painel fica **bloqueada com `NODE_ENV=production`** (o painel mostra o
  motivo) até existir armazenamento compartilhado e persistente.
- O túnel expõe a API (ou só o callback, no exemplo recomendado) enquanto estiver aberto.
- Tokens em arquivo local: adequado para uma máquina; não sincroniza entre instâncias.
- A auditoria reaproveita o evento existente `settings_updated` (com `area=melhor_envio_oauth`)
  para não criar migration nesta rodada.

## 10. Antes de produção

1. Armazenamento compartilhado e persistente para states (ex.: tabela própria com expiração ou
   Redis) — e remover o bloqueio de produção.
2. Tokens em cofre de segredos ou criptografados em repouso (não em arquivo local), com
   rotação do `client_secret`.
3. Aplicativo de **produção** separado no Melhor Envio, com callback no domínio definitivo
   (sem túnel) e `MELHOR_ENVIO_ENV=production` por decisão explícita.
4. `TRUST_PROXY=true` atrás do proxy, para o limite por IP do callback usar o IP real.
5. Eventos de auditoria dedicados (`shipping_oauth_*`) via migration.
6. Alerta operacional para falha de renovação e para `refresh_token` perto de vencer.
7. Revalidar no provedor a cotação escolhida antes de cobrar (Rodada 06).
