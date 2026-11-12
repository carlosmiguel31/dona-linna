#!/usr/bin/env node
/**
 * Proteção do arquivo de tokens usado pelo E2E da conexão OAuth (Rodadas 05.1.1 e 05.1.1.2).
 *
 * PRINCÍPIO: na dúvida, NÃO apagar. Um arquivo temporário órfão (tokens de TESTE do provedor
 * simulado) é aceitável; apagar um arquivo que não pertence à execução, nunca.
 *
 * 1. Validação (assertSafeTokenFile), antes de qualquer efeito:
 *    - arquivo exatamente `tokens.json`; sem ".."; pasta exclusiva (prefixo RUN_DIR_PREFIX) FILHA
 *      DIRETA do tmpdir real; sem link simbólico/junction; arquivo ainda inexistente;
 *    - registra a IDENTIDADE da pasta (dev + inode, em bigint) e do tmpdir.
 * 2. Registro (recordCreatedTokenFile), quando o E2E confirma que a API gravou o arquivo:
 *    - registra a identidade do arquivo (dev, inode, tamanho, mtime em ns).
 * 3. Limpeza (cleanupTokenFile) — só remove se TUDO coincidir:
 *    - Linux: abre a pasta com O_DIRECTORY|O_NOFOLLOW e confere o inode pelo descritor. A exclusão
 *      é feita por /proc/self/fd/<fd>/tokens.json, isto é, ATRAVÉS do descritor da pasta original:
 *      mesmo que alguém troque a pasta por outra ou por um link depois da verificação, o unlink
 *      atinge a pasta original — nunca o novo destino. Antes, confere dono, permissões 0700,
 *      caminho atual da pasta, e a identidade do arquivo (lstat + open/fstat).
 *    - Windows, macOS e outros (sem âncora por descritor no Node): FAIL-CLOSED — a limpeza é
 *      recusada e o arquivo fica para remoção manual. O Node não oferece unlinkat nem exclusão por
 *      identidade nesses sistemas, e não é possível demonstrar ausência de corrida.
 *    - Qualquer erro durante a limpeza → 'refused' (nenhuma exclusão).
 *    - Nunca exclusão recursiva; a pasta não é removida (fica vazia no tmpdir).
 *
 * Risco residual (Linux): entre a última verificação do arquivo e o unlink, um processo com
 * permissão de escrita NA PRÓPRIA pasta da execução (0700: o mesmo usuário ou root) poderia trocar
 * o tokens.json dentro dela. A troca da PASTA (o cenário auditado) não afeta a exclusão.
 *
 * Linha de comando (cria a pasta única da execução e imprime o caminho do arquivo):
 *   node scripts/e2e/token-file-guard.mjs new
 */
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readlinkSync,
  realpathSync,
  unlinkSync,
} from 'node:fs'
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

/** Exclusão ancorada no descritor da pasta só é possível (e demonstrável) no Linux. */
export function anchoredDeleteSupported() {
  return (
    process.platform === 'linux' &&
    typeof constants.O_DIRECTORY === 'number' &&
    typeof constants.O_NOFOLLOW === 'number' &&
    existsSync('/proc/self/fd')
  )
}

const lstatBig = (p) => {
  try {
    return lstatSync(p, { bigint: true })
  } catch (err) {
    if (err.code === 'ENOENT') return null
    throw err
  }
}
const idOf = (st) => Object.freeze({ dev: st.dev, ino: st.ino })
const sameId = (a, b) => a.dev === b.dev && a.ino === b.ino

/** Cria a pasta exclusiva desta execução dentro do tmpdir real e devolve os caminhos. */
export function createRunTokenFile(base = tmpdir()) {
  const dir = mkdtempSync(join(realpathSync(base), RUN_DIR_PREFIX))
  return { dir, file: join(dir, TOKEN_FILE_NAME) }
}

/**
 * Valida o caminho ANTES do E2E e registra a identidade da pasta. Lança UnsafeTokenFileError
 * sem tocar em nada.
 */
export function assertSafeTokenFile(raw, opts = {}) {
  if (typeof raw !== 'string' || raw.trim() === '') throw new UnsafeTokenFileError('caminho vazio')
  if (raw.includes('\0')) throw new UnsafeTokenFileError('caminho inválido')
  if (raw.split(/[\\/]+/).includes('..')) throw new UnsafeTokenFileError('contém ".."')
  const abs = resolve(raw)
  if (!isAbsolute(abs)) throw new UnsafeTokenFileError('caminho não absoluto')
  if (basename(abs) !== TOKEN_FILE_NAME)
    throw new UnsafeTokenFileError(`o arquivo precisa se chamar ${TOKEN_FILE_NAME}`)

  const realTmp = realpathSync(opts.tmp ?? tmpdir())
  const tmpStat = lstatBig(realTmp)
  const parent = dirname(abs)
  const parentStat = lstatBig(parent)
  if (!parentStat) throw new UnsafeTokenFileError('diretório da execução não existe')
  // Junctions do Windows também aparecem como link simbólico no lstat do Node.
  if (parentStat.isSymbolicLink()) throw new UnsafeTokenFileError('diretório é link simbólico')
  if (!parentStat.isDirectory()) throw new UnsafeTokenFileError('diretório inválido')
  const realParent = realpathSync(parent)
  if (realParent !== parent)
    throw new UnsafeTokenFileError('o caminho do diretório passa por link simbólico')
  if (dirname(realParent) !== realTmp)
    throw new UnsafeTokenFileError('o diretório precisa ser filho direto do tmpdir do sistema')
  if (!basename(realParent).startsWith(RUN_DIR_PREFIX))
    throw new UnsafeTokenFileError(`o diretório precisa começar com ${RUN_DIR_PREFIX}`)
  if (!(realParent + sep).startsWith(realTmp + sep))
    throw new UnsafeTokenFileError('fora do tmpdir do sistema')

  const file = join(realParent, TOKEN_FILE_NAME)
  const existing = lstatBig(file)
  if (existing?.isSymbolicLink()) throw new UnsafeTokenFileError('o arquivo é link simbólico')
  if (existing) throw new UnsafeTokenFileError('o arquivo já existe (nada foi alterado)')
  return Object.freeze({
    file,
    dir: realParent,
    tmp: realTmp,
    tmpId: idOf(tmpStat),
    dirId: idOf(parentStat),
    fileId: null,
    startedAtMs: Date.now(),
  })
}

/** Abre a pasta pelo descritor (Linux) e confirma que é a MESMA pasta registrada. */
function openAnchoredDir(guard) {
  const fd = openSync(guard.dir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try {
    const st = fstatSync(fd, { bigint: true })
    if (!st.isDirectory() || !sameId(st, guard.dirId)) throw new Error('pasta substituída')
    // Só o próprio usuário escreve na pasta (mkdtemp cria com 0700).
    if (typeof process.getuid === 'function' && st.uid !== BigInt(process.getuid()))
      throw new Error('pasta de outro usuário')
    if ((st.mode & 0o077n) !== 0n) throw new Error('pasta com permissões abertas')
    const anchor = `/proc/self/fd/${fd}`
    // A pasta aberta continua no lugar original (não foi movida para outro ponto).
    if (readlinkSync(anchor) !== guard.dir) throw new Error('pasta movida')
    const parent = lstatBig(guard.tmp)
    if (!parent || !sameId(parent, guard.tmpId)) throw new Error('tmpdir substituído')
    return { fd, anchor }
  } catch (err) {
    closeSync(fd)
    throw err
  }
}

/** Identidade do arquivo por lstat E por descritor (detecta troca por link entre as chamadas). */
function fileIdentity(path) {
  const l = lstatSync(path, { bigint: true })
  if (l.isSymbolicLink() || !l.isFile()) throw new Error('não é arquivo comum')
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)
  const fd = openSync(path, flags)
  try {
    const f = fstatSync(fd, { bigint: true })
    if (!f.isFile() || !sameId(f, l)) throw new Error('arquivo trocado durante a leitura')
    return Object.freeze({ dev: f.dev, ino: f.ino, size: f.size, mtimeNs: f.mtimeNs })
  } finally {
    closeSync(fd)
  }
}
const sameFile = (a, b) =>
  a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs

/**
 * Registra a identidade do arquivo que a API acabou de gravar nesta execução. Devolve um novo
 * guard. Lança se a pasta ou o arquivo não forem os da execução.
 */
export function recordCreatedTokenFile(guard) {
  if (anchoredDeleteSupported()) {
    const { fd, anchor } = openAnchoredDir(guard)
    try {
      return Object.freeze({ ...guard, fileId: fileIdentity(`${anchor}/${TOKEN_FILE_NAME}`) })
    } finally {
      closeSync(fd)
    }
  }
  const dirNow = lstatBig(guard.dir)
  if (!dirNow || dirNow.isSymbolicLink() || !sameId(dirNow, guard.dirId))
    throw new UnsafeTokenFileError('pasta da execução substituída')
  return Object.freeze({ ...guard, fileId: fileIdentity(guard.file) })
}

/**
 * Remove SOMENTE o arquivo registrado desta execução. Nunca lança.
 * Resultado: { result: 'removed' | 'absent' | 'refused', reason }.
 * `hooks` existe só para testes determinísticos de corrida (TOCTOU).
 */
export function cleanupTokenFile(guard, hooks = {}) {
  try {
    if (!anchoredDeleteSupported())
      return { result: 'refused', reason: 'platform_without_anchored_delete' }
    hooks.beforeOpenDir?.()
    const { fd, anchor } = openAnchoredDir(guard)
    try {
      hooks.afterOpenDir?.()
      const target = `${anchor}/${TOKEN_FILE_NAME}`
      const now = (() => {
        try {
          return fileIdentity(target)
        } catch (err) {
          if (err.code === 'ENOENT') return null
          throw err
        }
      })()
      if (!now) return { result: 'absent', reason: 'not_created' }
      if (!guard.fileId) return { result: 'refused', reason: 'file_not_recorded' }
      if (!sameFile(now, guard.fileId)) return { result: 'refused', reason: 'file_replaced' }
      hooks.beforeUnlink?.()
      // Exclusão pelo descritor da pasta ORIGINAL: troca de pasta não muda o alvo.
      unlinkSync(target)
      return { result: 'removed', reason: 'ok' }
    } finally {
      closeSync(fd)
    }
  } catch (err) {
    return { result: 'refused', reason: `check_failed: ${err.message}` }
  }
}

// CLI: `node scripts/e2e/token-file-guard.mjs new` → imprime o caminho do arquivo da execução.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] !== 'new') {
    console.error('uso: node scripts/e2e/token-file-guard.mjs new')
    process.exit(2)
  }
  console.log(createRunTokenFile().file)
}
