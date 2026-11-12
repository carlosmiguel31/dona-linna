#!/usr/bin/env node
/**
 * Proteção do arquivo de tokens usado pelo E2E da conexão OAuth (Rodadas 05.1.1 e 05.1.1.2).
 *
 * PRINCÍPIO: na dúvida, NÃO apagar. Deixar um arquivo temporário órfão é aceitável; apagar um
 * arquivo que não pertence à execução, nunca.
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
 *    - Windows, macOS e outros (sem âncora por descritor no Node): FAIL-CLOSED — NUNCA apaga. O
 *      Node não oferece unlinkat nem exclusão por identidade nesses sistemas. A função só
 *      classifica o estado (nunca criado / arquivo da execução / substituído), conferindo a
 *      identidade da pasta antes e depois de olhar o arquivo.
 *    - Divergência comprovada → 'refused' com motivo; qualquer erro → 'unverifiable'. Nenhuma
 *      exclusão em ambos.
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

/** Divergência comprovada de identidade (recusa com motivo específico). */
class Mismatch extends Error {
  constructor(reason) {
    super(reason)
    this.reason = reason
  }
}
const GONE = new Set(['ENOENT', 'ENOTDIR', 'ELOOP'])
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
  let fd
  try {
    fd = openSync(guard.dir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  } catch (err) {
    // Sumiu, virou arquivo, link ou junction: não é mais a pasta da execução.
    if (GONE.has(err.code)) throw new Mismatch('dir_replaced')
    throw err
  }
  try {
    const st = fstatSync(fd, { bigint: true })
    if (!st.isDirectory() || !sameId(st, guard.dirId)) throw new Mismatch('dir_replaced')
    // Só o próprio usuário escreve na pasta (mkdtemp cria com 0700).
    if (typeof process.getuid === 'function' && st.uid !== BigInt(process.getuid()))
      throw new Mismatch('dir_untrusted')
    if ((st.mode & 0o077n) !== 0n) throw new Mismatch('dir_untrusted')
    const anchor = `/proc/self/fd/${fd}`
    // A pasta aberta continua no lugar original (não foi movida para outro ponto).
    if (readlinkSync(anchor) !== guard.dir) throw new Mismatch('dir_replaced')
    const parent = lstatBig(guard.tmp)
    if (!parent || !sameId(parent, guard.tmpId)) throw new Mismatch('tmp_replaced')
    return { fd, anchor }
  } catch (err) {
    closeSync(fd)
    throw err
  }
}

/** Identidade do arquivo por lstat E por descritor (detecta troca por link entre as chamadas). */
function fileIdentity(path) {
  const l = lstatSync(path, { bigint: true })
  if (l.isSymbolicLink() || !l.isFile()) throw new Mismatch('file_replaced')
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)
  const fd = openSync(path, flags)
  try {
    const f = fstatSync(fd, { bigint: true })
    if (!f.isFile() || !sameId(f, l)) throw new Mismatch('file_replaced')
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

/** Estado do arquivo na pasta: null = ausente; identidade = presente; Mismatch = não é o nosso. */
function presentIdentity(path) {
  try {
    return fileIdentity(path)
  } catch (err) {
    if (err.code === 'ENOENT') return null
    throw err
  }
}

/**
 * Sem exclusão ancorada (Windows/macOS): NUNCA apaga. Só classifica o estado, conferindo a
 * identidade da pasta antes E depois de olhar o arquivo (lstat; junction aparece como link).
 * Se a pasta não puder ser confirmada nas duas leituras, nada é afirmado sobre o arquivo.
 */
function inspectWithoutAnchor(guard) {
  const dirOk = () => {
    const d = lstatBig(guard.dir)
    if (!d || d.isSymbolicLink() || !d.isDirectory() || !sameId(d, guard.dirId))
      throw new Mismatch('dir_replaced')
    if (realpathSync(guard.dir) !== guard.dir) throw new Mismatch('dir_replaced')
    const t = lstatBig(guard.tmp)
    if (!t || !sameId(t, guard.tmpId)) throw new Mismatch('tmp_replaced')
  }
  dirOk()
  const now = presentIdentity(guard.file)
  dirOk()
  if (!now) return { result: 'absent', reason: 'not_created' }
  if (!guard.fileId) return { result: 'refused', reason: 'file_not_recorded' }
  if (!sameFile(now, guard.fileId)) return { result: 'refused', reason: 'file_replaced' }
  // É o arquivo da execução, mas este sistema não permite excluí-lo com segurança.
  return { result: 'refused', reason: 'platform_without_anchored_delete' }
}

/**
 * Remove SOMENTE o arquivo registrado desta execução. Nunca lança.
 * Resultado:
 *  - removed       → arquivo da execução apagado (só Linux, identidade conferida);
 *  - absent        → o arquivo nunca foi criado (ausência conferida na pasta da execução);
 *  - refused       → nada apagado; `reason` diz por quê (pasta/arquivo substituído, arquivo não
 *                    registrado, ou sistema sem exclusão ancorada para o arquivo da execução);
 *  - unverifiable  → nada apagado e nada afirmado: a verificação falhou.
 * `hooks` existe só para testes determinísticos de corrida (TOCTOU).
 */
export function cleanupTokenFile(guard, hooks = {}) {
  try {
    hooks.beforeOpenDir?.()
    if (!anchoredDeleteSupported()) {
      hooks.afterOpenDir?.()
      return inspectWithoutAnchor(guard)
    }
    const { fd, anchor } = openAnchoredDir(guard)
    try {
      hooks.afterOpenDir?.()
      const target = `${anchor}/${TOKEN_FILE_NAME}`
      const now = presentIdentity(target)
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
    if (err instanceof Mismatch) return { result: 'refused', reason: err.reason }
    return { result: 'unverifiable', reason: `check_failed:${err.code ?? 'erro'}` }
  }
}

const REASON_TEXT = {
  platform_without_anchored_delete:
    'este sistema operacional não permite exclusão segura por identidade (sem âncora de pasta)',
  file_not_recorded: 'a identidade do arquivo não foi registrada durante a execução',
  file_replaced: 'o arquivo atual não corresponde ao registrado pela execução',
  dir_replaced: 'a pasta atual não corresponde à registrada pela execução',
  dir_untrusted: 'a pasta não tem o dono ou as permissões esperadas',
  tmp_replaced: 'o diretório temporário não corresponde ao registrado',
}

/**
 * Mensagem da limpeza para o terminal. Nunca lê nem mostra conteúdo; nunca afirma o que o
 * arquivo contém; nunca recomenda apagar sem verificar.
 */
export function cleanupMessage(r, recordedPath) {
  if (r.result === 'removed')
    return ['Arquivo de tokens da execução removido (identidade da pasta e do arquivo conferida).']
  if (r.result === 'absent')
    return [
      'Nenhum arquivo de tokens foi criado nesta execução (ausência conferida na pasta registrada).',
    ]
  const why =
    r.result === 'unverifiable'
      ? 'não foi possível verificar a pasta e o arquivo'
      : (REASON_TEXT[r.reason] ?? 'a verificação de identidade não foi concluída')
  const ours = r.result === 'refused' && r.reason === 'platform_without_anchored_delete'
  return [
    `Limpeza automática RECUSADA: ${why}. Nada foi removido.`,
    ours
      ? `O arquivo registrado pela execução permanece em: ${recordedPath}`
      : `Caminho registrado no início da execução: ${recordedPath} — ele pode NÃO apontar mais para um arquivo desta execução.`,
    'Antes de qualquer remoção manual, verifique a identidade da pasta e do arquivo e confira o conteúdo. Não remova sem essa verificação.',
  ]
}

// CLI: `node scripts/e2e/token-file-guard.mjs new` → imprime o caminho do arquivo da execução.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] !== 'new') {
    console.error('uso: node scripts/e2e/token-file-guard.mjs new')
    process.exit(2)
  }
  console.log(createRunTokenFile().file)
}
