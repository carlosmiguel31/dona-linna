/**
 * Testes da proteção do arquivo de tokens do E2E (Rodada 05.1.1). `node --test`.
 * Tudo acontece em diretórios temporários criados aqui; nada fora deles é tocado.
 */
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  existsSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import {
  RUN_DIR_PREFIX,
  TOKEN_FILE_NAME,
  UnsafeTokenFileError,
  assertSafeTokenFile,
  cleanupTokenFile,
  createRunTokenFile,
} from './token-file-guard.mjs'

const cleanup = []
after(() => {
  for (const d of cleanup) rmSync(d, { recursive: true, force: true }) // só pastas criadas aqui
})
const refused = (fn, re) =>
  assert.throws(fn, (e) => e instanceof UnsafeTokenFileError && re.test(e.message))
// Um "tmpdir" falso, isolado, para os casos que precisam de algo FORA do tmpdir válido.
const sandbox = () => {
  const d = mkdtempSync(join(realpathSync(tmpdir()), 'dl-guard-test-'))
  cleanup.push(d)
  return d
}

describe('assertSafeTokenFile', () => {
  it('1. caminho com "e2e" fora do tmpdir é recusado', () => {
    const outside = sandbox() // fora do "tmp" informado abaixo
    const fakeTmp = sandbox()
    const dir = join(outside, `${RUN_DIR_PREFIX}abc`)
    mkdirSync(dir)
    refused(
      () => assertSafeTokenFile(join(dir, TOKEN_FILE_NAME), { tmp: fakeTmp }),
      /filho direto do tmpdir/,
    )
    refused(() => assertSafeTokenFile('/home/qualquer/e2e/tokens.json'), /não existe|tmpdir/)
    refused(() => assertSafeTokenFile(join(dir, 'melhor-envio-e2e.json')), /tokens\.json/)
  })

  it('2. arquivo preexistente: recusado e preservado byte a byte', () => {
    const { dir, file } = createRunTokenFile()
    cleanup.push(dir)
    const original = Buffer.from('{"access_token":"conteudo-preexistente"}\n')
    writeFileSync(file, original)
    refused(() => assertSafeTokenFile(file), /já existe/)
    assert.deepEqual(readFileSync(file), original)
  })

  it('3. tentativa de escapar do diretório permitido é recusada', () => {
    const { dir } = createRunTokenFile()
    cleanup.push(dir)
    refused(() => assertSafeTokenFile(`${dir}/../../etc/${TOKEN_FILE_NAME}`), /\.\./)
    refused(() => assertSafeTokenFile(`${dir}\\..\\${TOKEN_FILE_NAME}`), /\.\.|tokens\.json/)
    // Mesmo já normalizado (sem ".."), o destino fora do tmpdir é recusado.
    refused(
      () => assertSafeTokenFile(join(dir, '..', '..', 'etc', TOKEN_FILE_NAME)),
      /filho direto|não existe/,
    )
    refused(() => assertSafeTokenFile(`${dir}/../${RUN_DIR_PREFIX}x/${TOKEN_FILE_NAME}`), /\.\./)
    // Filho do tmpdir, mas sem o prefixo exclusivo.
    const other = mkdtempSync(join(realpathSync(tmpdir()), 'dl-outro-'))
    cleanup.push(other)
    refused(() => assertSafeTokenFile(join(other, TOKEN_FILE_NAME)), /começar com/)
    // Neto do tmpdir (não é filho direto).
    const nested = join(dir, `${RUN_DIR_PREFIX}neto`)
    mkdirSync(nested)
    refused(() => assertSafeTokenFile(join(nested, TOKEN_FILE_NAME)), /filho direto/)
  })

  it('4. caminho válido: só o arquivo criado na execução é removido', () => {
    const { dir, file } = createRunTokenFile()
    cleanup.push(dir)
    const guard = assertSafeTokenFile(file)
    assert.equal(guard.file, file)
    const sibling = join(dir, 'outro-arquivo.txt')
    writeFileSync(sibling, 'não pode sumir')
    writeFileSync(file, '{"access_token":"criado-pelo-teste"}') // simula a API gravando
    assert.equal(cleanupTokenFile(guard), 'removed')
    assert.equal(existsSync(file), false)
    assert.equal(readFileSync(sibling, 'utf8'), 'não pode sumir')
    assert.equal(existsSync(dir), true) // não vazio: diretório preservado (sem recursão)
    // Sem arquivo: nada a fazer; diretório vazio sai sem recursão.
    rmSync(sibling)
    const g2 = assertSafeTokenFile(file)
    assert.equal(cleanupTokenFile(g2), 'absent')
    assert.equal(existsSync(dir), false)
  })

  it('5. link simbólico: recusado (arquivo e diretório)', () => {
    const { dir, file } = createRunTokenFile()
    cleanup.push(dir)
    const target = join(sandbox(), 'importante.json')
    writeFileSync(target, 'importante')
    symlinkSync(target, file)
    refused(() => assertSafeTokenFile(file), /link simbólico/)
    assert.equal(readFileSync(target, 'utf8'), 'importante')

    // Diretório "da execução" que é link para fora do tmpdir.
    const real = sandbox()
    const linkDir = join(realpathSync(tmpdir()), `${RUN_DIR_PREFIX}link-${process.pid}`)
    symlinkSync(real, linkDir, 'dir')
    cleanup.push(linkDir)
    refused(() => assertSafeTokenFile(join(linkDir, TOKEN_FILE_NAME)), /link simbólico/)
  })

  it('limpeza recusa arquivo trocado por link durante a execução', () => {
    const { dir, file } = createRunTokenFile()
    cleanup.push(dir)
    const guard = assertSafeTokenFile(file)
    const target = join(sandbox(), 'alvo.json')
    writeFileSync(target, 'alvo')
    symlinkSync(target, file)
    assert.equal(cleanupTokenFile(guard), 'refused')
    assert.equal(readFileSync(target, 'utf8'), 'alvo')
  })

  it('limpeza recusa arquivo anterior ao início da execução', () => {
    const { dir, file } = createRunTokenFile()
    cleanup.push(dir)
    const guard = { ...assertSafeTokenFile(file), startedAtMs: Date.now() + 60_000 }
    writeFileSync(file, 'antigo')
    assert.equal(cleanupTokenFile(guard), 'refused')
    assert.equal(readFileSync(file, 'utf8'), 'antigo')
  })
})
