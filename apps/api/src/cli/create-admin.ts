/**
 * Comando LOCAL para criar administradores (não existe endpoint público).
 *
 *   pnpm admin:create                       → interativo (primeiro uso cria o OWNER)
 *   pnpm admin:create -- --role VIEWER      → depois do bootstrap: só MANAGER ou VIEWER
 *   ... --password-stdin                    → lê a senha da entrada padrão (automação)
 *
 * Segurança:
 *  - a senha NUNCA é aceita como argumento (ficaria no histórico do terminal);
 *  - no modo interativo é digitada sem eco e confirmada;
 *  - nada é impresso com a senha; falha de forma segura se o banco estiver inacessível.
 */
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { ADMIN_ROLES, type AdminRole } from '@dona-linna/shared'
import { ZodError } from 'zod'
import { AppError } from '../lib/app-error.js'
import { createDatabase } from '../lib/database.js'
import { createAdmin } from '../modules/auth/admins.js'

type Args = { role?: AdminRole; email?: string; name?: string; passwordStdin: boolean }

export function parseArgs(argv: string[]): Args {
  const out: Args = { passwordStdin: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (/^--pass(word)?(=|$)/i.test(a) && a !== '--password-stdin') {
      throw new Error(
        'Por segurança a senha não pode ser passada como argumento. Use o modo interativo ou --password-stdin.',
      )
    }
    const value = () => {
      const v = argv[++i]
      if (!v || v.startsWith('--')) throw new Error(`Valor ausente para ${a}`)
      return v
    }
    if (a === '--password-stdin') out.passwordStdin = true
    else if (a === '--role') {
      const r = value().toUpperCase()
      if (!(ADMIN_ROLES as readonly string[]).includes(r)) throw new Error(`Papel inválido: ${r}`)
      out.role = r as AdminRole
    } else if (a === '--email') out.email = value()
    else if (a === '--name') out.name = value()
    else if (a === '--') continue
    else throw new Error(`Argumento desconhecido: ${a}`)
  }
  return out
}

function ask(question: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout, terminal: stdin.isTTY })
  return new Promise((resolve) => rl.question(question, (a) => (rl.close(), resolve(a.trim()))))
}

/** Lê uma linha sem mostrar o que é digitado. */
function askHidden(question: string): Promise<string> {
  if (!stdin.isTTY) throw new Error('Entrada não interativa: use --password-stdin')
  return new Promise((resolve) => {
    const rl = createInterface({ input: stdin, output: stdout, terminal: true })
    const internal = rl as unknown as { _writeToOutput: (s: string) => void }
    let prompted = false
    internal._writeToOutput = (s: string) => {
      if (!prompted) {
        stdout.write(s)
        prompted = true
      } else if (s.includes('\n') || s.includes('\r')) stdout.write('\n')
    }
    rl.question(question, (a) => {
      rl.close()
      resolve(a)
    })
  })
}

async function readStdinPassword(): Promise<string> {
  let data = ''
  for await (const chunk of stdin) data += chunk
  const first = data.split(/\r?\n/)[0] ?? ''
  return first
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  let args: Args
  try {
    args = parseArgs(argv)
  } catch (err) {
    console.error((err as Error).message)
    return 2
  }

  const url = process.env.DATABASE_URL
  if (!url) {
    console.error('DATABASE_URL não definida (apps/api/.env). Nada foi feito.')
    return 1
  }

  const db = createDatabase(url)
  try {
    try {
      await db.ping()
    } catch {
      console.error(
        'Banco de dados inacessível. Verifique `pnpm db:ps` e `pnpm db:check-env`. Nada foi feito.',
      )
      return 1
    }

    const total = await db.prisma.adminUser.count()
    const role: AdminRole = args.role ?? (total === 0 ? 'OWNER' : 'VIEWER')
    console.log(
      total === 0
        ? 'Bootstrap: criando o primeiro administrador (OWNER).'
        : `Criando administrador com papel ${role}.`,
    )

    const name = args.name ?? (await ask('Nome: '))
    const email = args.email ?? (await ask('E-mail: '))
    let password: string
    if (args.passwordStdin) {
      password = await readStdinPassword()
    } else {
      password = await askHidden('Senha (não aparece ao digitar): ')
      const confirm = await askHidden('Confirme a senha: ')
      if (password !== confirm) {
        console.error('As senhas não conferem. Nada foi feito.')
        return 1
      }
    }

    const admin = await createAdmin(db.prisma, { name, email, password, role })
    console.log(`Administrador criado: ${admin.email} (${admin.role}).`)
    return 0
  } catch (err) {
    if (err instanceof ZodError)
      console.error('Dados inválidos:\n' + err.issues.map((i) => `  - ${i.message}`).join('\n'))
    else if (err instanceof AppError) console.error(err.message)
    else console.error('Falha ao criar administrador. Nada foi feito.')
    return 1
  } finally {
    await db.close()
  }
}

// Executado diretamente (não quando importado pelos testes).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code))
}
