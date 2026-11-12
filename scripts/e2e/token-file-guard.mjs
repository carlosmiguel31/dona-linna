#!/usr/bin/env node
/**
 * Proteção do arquivo de tokens usado pelo E2E da conexão OAuth (Rodada 05.1.1).
 *
 * Regras (o E2E só toca em um arquivo que comprovadamente criou):
 *  - o arquivo se chama exatamente TOKEN_FILE_NAME;
 *  - fica num diretório exclusivo da execução, FILHO DIRETO de os.tmpdir() (caminho real), com
 *    prefixo RUN_DIR_PREFIX — diretórios simbólicos que apontem para fora são recusados;
 *  - o arquivo NÃO pode existir antes do E2E (nem como link simbólico): se existir, aborta sem
 *    mexer nele;
 *  - na limpeza, remove só esse arquivo, se for arquivo comum criado depois do início; nunca
 *    exclusão recursiva (o diretório só sai se estiver vazio).
 *
 * Uso pela linha de comando (cria o diretório único da execução e imprime o caminho do arquivo):
 *   node scripts/e2e/token-file-guard.mjs new
 */
import { lstatSync, mkdtempSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const TOKEN_FILE_NAME = 'tokens.json'
export const RUN_DIR_PREFIX = 'dl-me-oauth-e2e-'

export class UnsafeTokenFileError extends Error {
  constructor(reason) {
    super(`arquivo de tokens do E2E recusado: ${reason}`)
    this.name = 'UnsafeTokenFileError'
    this.reason = reason
  }
}

const lstatOrNull = (p) => {
  try {
    return lstatSync(p)
  } catch (err) {
    if (err.code === 'ENOENT') return null
    throw err
  }
}

/** Cria o diretório exclusivo desta execução dentro do tmpdir real e devolve os caminhos. */
export function createRunTokenFile(base = tmpdir()) {
  const dir = mkdtempSync(join(realpathSync(base), RUN_DIR_PREFIX))
  return { dir, file: join(dir, TOKEN_FILE_NAME) }
}

/**
 * Valida o caminho ANTES do E2E. Devolve um "guard" com o caminho real e o instante de início,
 * usado depois por cleanupTokenFile. Lança UnsafeTokenFileError sem tocar em nada.
 */
export function assertSafeTokenFile(raw, opts = {}) {
  if (typeof raw !== 'string' || raw.trim() === '') throw new UnsafeTokenFileError('caminho vazio')
  if (raw.includes('\0')) throw new UnsafeTokenFileError('caminho inválido')
  // Segmentos ".." são recusados antes de resolver: nada de "escapar" e voltar.
  if (raw.split(/[\\/]+/).includes('..')) throw new UnsafeTokenFileError('contém ".."')
  const abs = resolve(raw)
  if (!isAbsolute(abs)) throw new UnsafeTokenFileError('caminho não absoluto')
  if (basename(abs) !== TOKEN_FILE_NAME)
    throw new UnsafeTokenFileError(`o arquivo precisa se chamar ${TOKEN_FILE_NAME}`)

  const realTmp = realpathSync(opts.tmp ?? tmpdir())
  const parent = dirname(abs)
  const parentStat = lstatOrNull(parent)
  if (!parentStat) throw new UnsafeTokenFileError('diretório da execução não existe')
  if (parentStat.isSymbolicLink()) throw new UnsafeTokenFileError('diretório é link simbólico')
  if (!parentStat.isDirectory()) throw new UnsafeTokenFileError('diretório inválido')
  const realParent = realpathSync(parent)
  if (dirname(realParent) !== realTmp)
    throw new UnsafeTokenFileError('o diretório precisa ser filho direto do tmpdir do sistema')
  if (!basename(realParent).startsWith(RUN_DIR_PREFIX))
    throw new UnsafeTokenFileError(`o diretório precisa começar com ${RUN_DIR_PREFIX}`)
  if (!(realParent + sep).startsWith(realTmp + sep))
    throw new UnsafeTokenFileError('fora do tmpdir do sistema')

  const file = join(realParent, TOKEN_FILE_NAME)
  const existing = lstatOrNull(file)
  if (existing?.isSymbolicLink()) throw new UnsafeTokenFileError('o arquivo é link simbólico')
  if (existing) throw new UnsafeTokenFileError('o arquivo já existe (nada foi alterado)')
  return Object.freeze({ file, dir: realParent, startedAtMs: Date.now() })
}

/**
 * Remove SOMENTE o arquivo criado durante a execução validada por `guard`.
 * Resultado: 'removed' | 'absent' | 'refused' (nunca lança por causa do arquivo).
 */
export function cleanupTokenFile(guard) {
  const st = lstatOrNull(guard.file)
  let result = 'absent'
  if (st) {
    // Link simbólico, diretório ou arquivo mais antigo que o início: não é nosso.
    // birthtime (Windows/macOS/Linux com statx); sem ele, ctime (o TokenStore cria por rename).
    const created = st.birthtimeMs > 0 ? st.birthtimeMs : st.ctimeMs
    const ours = st.isFile() && !st.isSymbolicLink() && created >= guard.startedAtMs - 1000
    if (!ours) return 'refused'
    unlinkSync(guard.file)
    result = 'removed'
  }
  try {
    rmdirSync(guard.dir) // não recursivo: só sai se estiver vazio
  } catch {
    // diretório com outros arquivos: fica como está
  }
  return result
}

// CLI: `node scripts/e2e/token-file-guard.mjs new` → imprime o caminho do arquivo da execução.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] !== 'new') {
    console.error('uso: node scripts/e2e/token-file-guard.mjs new')
    process.exit(2)
  }
  console.log(createRunTokenFile().file)
}
