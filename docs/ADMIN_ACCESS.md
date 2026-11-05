# Acesso administrativo — bootstrap, login e homologação (Windows)

Rodada 01.B. Detalhes de segurança em `SECURITY.md` §7; decisões D-023 a D-029 em `DECISIONS.md`.

## 1. Configuração (uma vez)

`apps/api/.env` precisa das variáveis do painel (veja `apps/api/.env.example`):

| Variável                                                      | Uso                                                                                            |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `ADMIN_SESSION_SECRET`                                        | Segredo do token CSRF (≥ 32 caracteres aleatórios). **Obrigatória** — a API não sobe sem ela   |
| `ADMIN_ORIGINS`                                               | Origens do painel aceitas em requisições que alteram estado (padrão: Vite 5173 e preview 4173) |
| `ADMIN_SESSION_IDLE_MINUTES` / `ADMIN_SESSION_ABSOLUTE_HOURS` | Expiração por inatividade (30 min) e absoluta (12 h)                                           |
| `ADMIN_LOGIN_RATE_LIMIT_PER_MINUTE`                           | Tentativas de login por IP por minuto (10)                                                     |

Gerar o segredo (gerador criptográfico do Node):

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## 2. Aplicar a migration da 01.B

```powershell
pnpm db:check-env
pnpm db:ps                      # container da Dona Linna "healthy"
pnpm db:port                    # 127.0.0.1:5433
pnpm db:migrate:deploy          # aplica 20261104210000_admin_auth (não altera o catálogo)
pnpm db:status                  # "Database schema is up to date!"
```

## 3. Criar o primeiro OWNER (bootstrap)

Comando **local**, sem endpoint público. O primeiro administrador é obrigatoriamente OWNER; depois
dele o comando só cria MANAGER ou VIEWER.

```powershell
pnpm admin:create
# Nome: ...
# E-mail: ...
# Senha (não aparece ao digitar): ...
# Confirme a senha: ...
```

- A senha **não** é aceita como argumento (`--password` é recusado) — não fica no histórico do
  PowerShell nem em logs. É digitada sem eco e confirmada.
- Política: 12 a 128 caracteres, sem espaço no início/fim, não repetitiva, sem o e-mail.
- Banco inacessível: o comando para com "Banco de dados inacessível… Nada foi feito."
- Outros administradores (após o bootstrap):
  `pnpm admin:create -- --role MANAGER` ou `pnpm admin:create -- --role VIEWER`.
- Automação (sem terminal interativo): `--password-stdin` lê a senha da entrada padrão.

## 4. Usar o painel

```powershell
pnpm dev                        # API :3333, admin :5173, loja :3000
```

Abra **http://localhost:5173**. O navegador fala só com o painel; o Vite repassa `/api` para a
API (proxy). O cookie de sessão é `HttpOnly` e `SameSite=Strict`; o token CSRF fica só em memória.

## 5. Homologação manual no navegador

1. Sem sessão → tela de login.
2. Senha errada → "E-mail ou senha incorretos." (mesma mensagem para e-mail inexistente).
3. Login correto → nome e papel no topo; cards "Catálogo" e "Sessões ativas".
4. F12 → Application → Cookies → `dl_admin`: **HttpOnly ✓**, **SameSite Strict**; Local/Session
   Storage vazios.
5. Recarregar (F5) mantém a sessão; "Sair" volta ao login.
6. 5 senhas erradas seguidas → "Muitas tentativas" (mesmo com a senha certa na 6ª).
7. Criar um VIEWER e entrar com ele: "Administradores" não aparece; `#/administradores` →
   "Acesso negado".

## 6. Testes automatizados

```powershell
pnpm test                       # unitários (inclui interface do painel)
pnpm test:integration           # PostgreSQL real em donalinna_test (116 testes)
pnpm check
```

## 7. Incidentes

| Situação                        | Ação                                                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Suspeita de sessão comprometida | Painel → "Encerrar outras sessões"; ou no banco: `UPDATE admin_sessions SET revoked_at = now(), revoked_reason = 'incident' WHERE revoked_at IS NULL;` |
| Conta bloqueada por tentativas  | Aguardar (1 min, dobrando até 60 min) — o bloqueio é por conta e persistente                                                                           |
| Esqueceu a senha do único OWNER | Não há recuperação por e-mail nesta rodada; procedimento local a definir na rodada de gestão de administradores                                        |

## 8. Permissões da administração comercial (Rodada 03)

Banners, campanhas e cupons: OWNER e MANAGER alteram; VIEWER só lê. Configurações e páginas
institucionais: todos leem os campos públicos; só OWNER altera, publica e lê os campos internos.
Detalhes: [`COMMERCIAL_ADMIN.md`](COMMERCIAL_ADMIN.md).
