/**
 * Tokens do Melhor Envio no servidor local (Rodada 05). Nunca imprime tokens.
 *
 *   pnpm melhorenvio:token status    → ambiente, origem do token e validade
 *   pnpm melhorenvio:token set       → grava access_token (e refresh_token opcional) digitados
 *                                      sem eco no terminal, no arquivo MELHOR_ENVIO_TOKEN_FILE
 *   pnpm melhorenvio:token refresh   → renova com refresh_token + credenciais do aplicativo
 *
 * O token NÃO pode ser passado como argumento (ficaria no histórico do terminal).
 */
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { loadEnv } from '../config/env.js'
import { MELHOR_ENVIO_HOSTS } from '../modules/shipping/melhor-envio.js'
import { createTokenStore, jwtExpiry, TokenRefreshError } from '../modules/shipping/token-store.js'

/** Lê uma linha sem mostrar o que é digitado (TTY) ou da entrada padrão (automação). */
function readSecret(question: string): Promise<string> {
  return new Promise((resolve) => {
    const tty = Boolean(stdin.isTTY)
    const rl = createInterface({ input: stdin, output: stdout, terminal: tty })
    if (tty) {
      const internal = rl as unknown as { _writeToOutput: (s: string) => void }
      let prompted = false
      internal._writeToOutput = (s: string) => {
        if (!prompted) {
          stdout.write(s)
          prompted = true
        } else if (s.includes('\n') || s.includes('\r')) stdout.write('\n')
      }
    }
    rl.question(question, (a) => {
      rl.close()
      resolve(a.trim())
    })
  })
}

export async function main(argv = process.argv.slice(2)) {
  const cmd = argv[0]
  if (argv.slice(1).some((a) => a.length > 40 || /^eyJ/.test(a))) {
    console.error('Por segurança o token não pode ser passado como argumento.')
    return 2
  }
  const env = loadEnv()
  if (env.MELHOR_ENVIO_ENV === 'fake') {
    console.error('MELHOR_ENVIO_ENV=fake não usa token.')
    return 2
  }
  const host = MELHOR_ENVIO_HOSTS[env.MELHOR_ENVIO_ENV]
  const store = createTokenStore({
    file: env.MELHOR_ENVIO_TOKEN_FILE,
    envToken: env.MELHOR_ENVIO_ACCESS_TOKEN,
    clientId: env.MELHOR_ENVIO_CLIENT_ID,
    clientSecret: env.MELHOR_ENVIO_CLIENT_SECRET,
    host,
    userAgent: `${env.MELHOR_ENVIO_APP_NAME} (${env.MELHOR_ENVIO_CONTACT_EMAIL ?? 'sem-contato'})`,
    timeoutMs: env.MELHOR_ENVIO_TIMEOUT_MS,
  })
  console.log(`Ambiente: ${env.MELHOR_ENVIO_ENV} (${host})`)

  if (cmd === 'status') {
    const s = await store.status()
    console.log(
      `Token: ${s.source === 'none' ? 'não configurado' : s.source === 'file' ? `arquivo ${env.MELHOR_ENVIO_TOKEN_FILE}` : 'variável MELHOR_ENVIO_ACCESS_TOKEN'}`,
    )
    console.log(`Validade: ${s.expiresAt ?? 'desconhecida'}`)
    console.log(
      `Renovação automática: ${s.refreshable ? 'sim' : 'não (faltam refresh_token ou credenciais do aplicativo)'}`,
    )
    return 0
  }
  if (cmd === 'set') {
    const access = await readSecret('access_token (não aparece na tela): ')
    if (access.split('.').length !== 3) {
      console.error('Isto não parece um token do Melhor Envio (JWT). Nada foi gravado.')
      return 1
    }
    const refresh = await readSecret('refresh_token (opcional, Enter para pular): ')
    const exp = jwtExpiry(access)
    await store.writeTokens({
      access_token: access,
      refresh_token: refresh || null,
      expires_at: exp ? exp.toISOString() : null,
    })
    console.log(
      `Gravado em ${env.MELHOR_ENVIO_TOKEN_FILE}. Validade: ${exp?.toISOString() ?? 'desconhecida'}.`,
    )
    return 0
  }
  if (cmd === 'refresh') {
    try {
      await store.refresh()
    } catch (err) {
      const kind = err instanceof TokenRefreshError ? err.kind : 'unavailable'
      console.error(
        kind === 'not_refreshable'
          ? 'Sem refresh_token no arquivo ou sem MELHOR_ENVIO_CLIENT_ID/SECRET.'
          : kind === 'rejected'
            ? 'O Melhor Envio recusou a renovação. Autorize o aplicativo de novo e use "set".'
            : 'Melhor Envio indisponível. Tente mais tarde.',
      )
      return 1
    }
    const s = await store.status()
    console.log(`Token renovado. Validade: ${s.expiresAt ?? 'desconhecida'}.`)
    return 0
  }
  console.error('Uso: pnpm melhorenvio:token status | set | refresh')
  return 2
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(
    (code) => process.exit(code),
    () => {
      console.error('Falha inesperada (detalhes omitidos para não expor dados).')
      process.exit(1)
    },
  )
}
