// Verificação de arquivos sensíveis: falha se encontrar arquivos .env reais,
// chaves privadas ou padrões de credenciais nos arquivos do projeto.
// Uso: pnpm check:secrets
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = process.cwd()
const skipDirs = new Set(['node_modules', '.git', '.next', 'dist', 'coverage', 'generated'])
const forbiddenNames = [/^\.env$/, /^\.env\.(?!example$).+/, /\.pem$/, /\.key$/, /\.p12$/]
const forbiddenContent = [
  { name: 'chave privada', re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'token Mercado Pago de produção', re: /APP_USR-\d{6,}-\d{6}-[a-f0-9]{20,}/ },
  { name: 'token Mercado Pago de teste', re: /TEST-\d{6,}-\d{6}-[a-f0-9]{20,}/ },
  { name: 'AWS/R2 access key', re: /AKIA[0-9A-Z]{16}/ },
  { name: 'JWT', re: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
]

const problems = []

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (skipDirs.has(entry)) continue
    const full = join(dir, entry)
    const rel = relative(root, full)
    const st = statSync(full)
    if (st.isDirectory()) {
      // Pasta local de tokens (ex.: Melhor Envio): nunca versionar nem entregar.
      if (entry === '.secrets') {
        problems.push(`${rel}/: pasta de tokens locais (não deve ser versionada nem entregue)`)
        continue
      }
      walk(full)
      continue
    }
    if (forbiddenNames.some((re) => re.test(entry))) {
      problems.push(`${rel}: arquivo sensível (não deve ser versionado nem entregue)`)
    }
    if (st.size > 1_000_000) continue
    const text = readFileSync(full, 'utf8')
    for (const { name, re } of forbiddenContent) {
      if (re.test(text)) problems.push(`${rel}: possível ${name}`)
    }
  }
}

walk(root)

if (problems.length > 0) {
  console.error('Arquivos sensíveis encontrados:\n' + problems.map((p) => `  - ${p}`).join('\n'))
  process.exit(1)
}
console.log('Nenhum arquivo sensível encontrado.')
