/**
 * Testes da proteção do arquivo de tokens do E2E (Rodadas 05.1.1 e 05.1.1.2). `node --test`.
 *
 * Tudo acontece em pastas temporárias criadas aqui. Cada cenário com arquivo "externo" confere a
 * EXISTÊNCIA e o CONTEÚDO desse arquivo depois da limpeza — não só o retorno da função.
 *
 * Plataformas: a exclusão ancorada no descritor da pasta só existe no Linux. Em Windows/macOS a
 * limpeza é sempre recusada (fail-closed) e estes testes verificam isso. Links simbólicos no
 * Windows exigem Modo de Desenvolvedor/admin: sem permissão, esses casos são pulados com aviso, e
 * a cobertura equivalente vem dos casos de junction (sem privilégio) e de troca de pasta.
 */
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import {
  RUN_DIR_PREFIX,
  TOKEN_FILE_NAME,
  UnsafeTokenFileError,
  anchoredDeleteSupported,
  assertSafeTokenFile,
  cleanupMessage,
  cleanupTokenFile,
  createRunTokenFile,
  recordCreatedTokenFile,
} from './token-file-guard.mjs'

const ANCHORED = anchoredDeleteSupported()
const TMP = realpathSync(tmpdir())
const cleanup = []
after(() => {
  // Remove só pastas criadas por este arquivo de teste.
  for (const d of cleanup.reverse()) rmSync(d, { recursive: true, force: true })
})
const track = (p) => (cleanup.push(p), p)
const refused = (fn, re) =>
  assert.throws(fn, (e) => e instanceof UnsafeTokenFileError && re.test(e.message))
/** Pasta "externa" com um tokens.json importante (o que NUNCA pode ser apagado). */
function externalTokens(content = `EXTERNO-${Math.random().toString(36).slice(2)}`) {
  const dir = track(mkdtempSync(join(TMP, 'dl-externo-')))
  const file = join(dir, TOKEN_FILE_NAME)
  writeFileSync(file, content)
  return { dir, file, content }
}
const intact = (ext) => {
  assert.equal(existsSync(ext.file), true, 'arquivo externo precisa continuar existindo')
  assert.equal(readFileSync(ext.file, 'utf8'), ext.content, 'conteúdo externo inalterado')
}
/** Execução legítima: pasta validada, "API" grava o arquivo, identidade registrada. */
function legitRun(content = '{"access_token":"token-de-teste-da-execucao"}') {
  const { dir, file } = createRunTokenFile()
  track(dir)
  const guard = assertSafeTokenFile(file)
  writeFileSync(file, content)
  return { dir, file, guard: recordCreatedTokenFile(guard) }
}
/** Link simbólico/junction; no Windows sem privilégio devolve false (caso pulado). */
function trySymlink(target, path, type) {
  try {
    symlinkSync(target, path, type)
    track(path)
    return true
  } catch (err) {
    if (process.platform === 'win32' && err.code === 'EPERM') return false
    throw err
  }
}
/** Nada apagado: recusa com motivo ou verificação impossível (05.1.1.2: 'unverifiable'). */
const expectRefused = (r) =>
  assert.ok(['refused', 'unverifiable'].includes(r.result), JSON.stringify(r))

describe('validação inicial (assertSafeTokenFile)', () => {
  it('caminho externo ao tmpdir é recusado (mesmo contendo "e2e")', () => {
    const outside = track(mkdtempSync(join(TMP, 'dl-guard-fora-')))
    const fakeTmp = track(mkdtempSync(join(TMP, 'dl-guard-tmp-')))
    const dir = join(outside, `${RUN_DIR_PREFIX}abc`)
    mkdirSync(dir)
    refused(
      () => assertSafeTokenFile(join(dir, TOKEN_FILE_NAME), { tmp: fakeTmp }),
      /filho direto do tmpdir/,
    )
    refused(() => assertSafeTokenFile('/home/qualquer/e2e/tokens.json'), /não existe|tmpdir/)
  })

  it('caminho com ".." é recusado', () => {
    const { dir } = createRunTokenFile()
    track(dir)
    refused(() => assertSafeTokenFile(`${dir}/../../etc/${TOKEN_FILE_NAME}`), /\.\./)
    refused(() => assertSafeTokenFile(`${dir}/../${RUN_DIR_PREFIX}x/${TOKEN_FILE_NAME}`), /\.\./)
    refused(() => assertSafeTokenFile(`${dir}\\..\\${TOKEN_FILE_NAME}`), /\.\.|tokens\.json/)
    refused(
      () => assertSafeTokenFile(join(dir, '..', '..', 'etc', TOKEN_FILE_NAME)),
      /filho direto|não existe/,
    )
  })

  it('nome diferente de tokens.json é recusado', () => {
    const { dir } = createRunTokenFile()
    track(dir)
    for (const name of ['melhor-envio-e2e.json', 'tokens.json.bak', 'TOKENS.JSON'])
      refused(() => assertSafeTokenFile(join(dir, name)), /tokens\.json/)
  })

  it('pasta sem o prefixo exclusivo ou que não é filha direta do tmpdir é recusada', () => {
    const other = track(mkdtempSync(join(TMP, 'dl-outro-')))
    refused(() => assertSafeTokenFile(join(other, TOKEN_FILE_NAME)), /começar com/)
    const { dir } = createRunTokenFile()
    track(dir)
    const nested = join(dir, `${RUN_DIR_PREFIX}neto`)
    mkdirSync(nested)
    refused(() => assertSafeTokenFile(join(nested, TOKEN_FILE_NAME)), /filho direto/)
  })

  it('arquivo preexistente: recusado e preservado byte a byte', () => {
    const { dir, file } = createRunTokenFile()
    track(dir)
    const original = Buffer.from('{"access_token":"conteudo-preexistente"}\n')
    writeFileSync(file, original)
    refused(() => assertSafeTokenFile(file), /já existe/)
    assert.deepEqual(readFileSync(file), original)
  })

  it('arquivo e pasta como link simbólico são recusados', (t) => {
    const { dir, file } = createRunTokenFile()
    track(dir)
    const ext = externalTokens()
    if (!trySymlink(ext.file, file, 'file')) return t.skip('Windows sem privilégio de symlink')
    refused(() => assertSafeTokenFile(file), /link simbólico/)
    intact(ext)
    const linkDir = join(TMP, `${RUN_DIR_PREFIX}link-${process.pid}`)
    if (!trySymlink(ext.dir, linkDir, 'dir')) return t.skip('Windows sem privilégio de symlink')
    refused(() => assertSafeTokenFile(join(linkDir, TOKEN_FILE_NAME)), /link simbólico/)
    intact(ext)
  })

  it('pasta como junction é recusada (junction no Windows; link de pasta nos demais)', () => {
    const ext = externalTokens()
    unlinkSync(ext.file)
    const junction = join(TMP, `${RUN_DIR_PREFIX}junction-${process.pid}`)
    symlinkSync(ext.dir, junction, 'junction') // junction não exige privilégio no Windows
    track(junction)
    refused(() => assertSafeTokenFile(join(junction, TOKEN_FILE_NAME)), /link simbólico/)
  })
})

describe('limpeza (cleanupTokenFile)', () => {
  it('arquivo legítimo da execução: limpeza permitida (Linux) ou recusada (fail-closed)', () => {
    const { dir, file, guard } = legitRun()
    const sibling = join(dir, 'outro-arquivo.txt')
    writeFileSync(sibling, 'não pode sumir')
    const r = cleanupTokenFile(guard)
    if (ANCHORED) {
      assert.deepEqual(r, { result: 'removed', reason: 'ok' })
      assert.equal(existsSync(file), false)
    } else {
      assert.deepEqual(r, { result: 'refused', reason: 'platform_without_anchored_delete' })
      assert.equal(existsSync(file), true)
    }
    assert.equal(readFileSync(sibling, 'utf8'), 'não pode sumir')
    assert.equal(existsSync(dir), true) // a pasta nunca é removida
  })

  it('REGRESSÃO DA AUDITORIA: pasta movida e trocada por link para tokens.json externo', (t) => {
    // 1–2. pasta legítima + arquivo de tokens da execução
    const { dir, file, guard } = legitRun()
    // 3–4. substitui a pasta original por um link para uma pasta com tokens.json EXTERNO
    const ext = externalTokens('ARQUIVO-EXTERNO-IMPORTANTE')
    const moved = track(`${dir}-movido`)
    renameSync(dir, moved)
    if (!trySymlink(ext.dir, dir, 'dir')) return t.skip('Windows sem privilégio de symlink')
    // 5. limpeza
    const r = cleanupTokenFile(guard)
    // 6. recusada  7. externo existe com conteúdo idêntico
    expectRefused(r)
    intact(ext)
    assert.equal(existsSync(join(moved, TOKEN_FILE_NAME)), true) // nada apagado em lugar algum
    void file
  })

  it('pasta original substituída por OUTRA pasta (mesmo nome, com tokens.json): recusada', () => {
    const { dir, guard } = legitRun()
    track(`${dir}-movido`)
    renameSync(dir, `${dir}-movido`)
    mkdirSync(dir)
    const ext = { dir, file: join(dir, TOKEN_FILE_NAME), content: 'OUTRA-PASTA' }
    writeFileSync(ext.file, ext.content)
    expectRefused(cleanupTokenFile(guard))
    intact(ext)
  })

  it('pasta substituída por junction (Windows) / link de pasta (demais): recusada', () => {
    const { dir, guard } = legitRun()
    track(`${dir}-movido`)
    renameSync(dir, `${dir}-movido`)
    const ext = externalTokens('ALVO-DA-JUNCTION')
    symlinkSync(ext.dir, dir, 'junction')
    track(dir)
    expectRefused(cleanupTokenFile(guard))
    intact(ext)
  })

  it('arquivo substituído por link simbólico: recusado e alvo intacto', (t) => {
    const { file, guard } = legitRun()
    unlinkSync(file)
    const ext = externalTokens('ALVO-DO-LINK')
    if (!trySymlink(ext.file, file, 'file')) return t.skip('Windows sem privilégio de symlink')
    expectRefused(cleanupTokenFile(guard))
    intact(ext)
  })

  it('arquivo substituído por outro arquivo (mesmo nome, outra identidade): recusado', () => {
    const { file, guard } = legitRun('{"a":1}')
    unlinkSync(file)
    writeFileSync(file, 'OUTRO-ARQUIVO-COM-O-MESMO-NOME')
    expectRefused(cleanupTokenFile(guard))
    assert.equal(readFileSync(file, 'utf8'), 'OUTRO-ARQUIVO-COM-O-MESMO-NOME')
  })

  it('arquivo alterado depois do registro (mesmo inode, outro conteúdo): recusado', () => {
    const { file, guard } = legitRun('{"a":1}')
    writeFileSync(file, '{"a":1, "b": "maior agora"}')
    expectRefused(cleanupTokenFile(guard))
    assert.equal(existsSync(file), true)
  })

  it('arquivo de OUTRA execução é preservado', () => {
    const a = legitRun('{"exec":"A"}')
    const b = legitRun('{"exec":"B"}')
    // A pasta de A dá lugar à pasta de B (mesmo caminho): a limpeza de A não pode apagar B.
    track(`${a.dir}-movido`)
    renameSync(a.dir, `${a.dir}-movido`)
    renameSync(b.dir, a.dir)
    expectRefused(cleanupTokenFile(a.guard))
    assert.equal(readFileSync(join(a.dir, TOKEN_FILE_NAME), 'utf8'), '{"exec":"B"}')
  })

  it('arquivo presente mas nunca registrado pela execução: preservado', () => {
    const { dir, file } = createRunTokenFile()
    track(dir)
    const guard = assertSafeTokenFile(file)
    writeFileSync(file, 'CRIADO-SEM-REGISTRO')
    const r = cleanupTokenFile(guard)
    expectRefused(r)
    assert.equal(readFileSync(file, 'utf8'), 'CRIADO-SEM-REGISTRO')
  })

  it('arquivo nunca criado: nada a remover', () => {
    const { dir, file } = createRunTokenFile()
    track(dir)
    const r = cleanupTokenFile(assertSafeTokenFile(file))
    // 05.1.1.2: a ausência também é conferida fora do Linux (antes era 'refused').
    assert.deepEqual(r, { result: 'absent', reason: 'not_created' })
  })

  it('falha durante a validação da limpeza: nenhuma exclusão', () => {
    const { file, guard } = legitRun()
    const r = cleanupTokenFile(guard, {
      afterOpenDir() {
        throw new Error('falha simulada')
      },
    })
    expectRefused(r)
    assert.equal(existsSync(file), true)
    // guard adulterado (sem identidade da pasta) também não apaga
    const broken = { ...guard, dirId: { dev: 0n, ino: 0n } }
    expectRefused(cleanupTokenFile(broken))
    assert.equal(existsSync(file), true)
  })
})

describe('plataformas sem exclusão ancorada (Windows/macOS): fail-closed', () => {
  it('simulando win32 e darwin: a limpeza é recusada e o arquivo legítimo fica', () => {
    const real = Object.getOwnPropertyDescriptor(process, 'platform')
    for (const platform of ['win32', 'darwin']) {
      const { file, guard } = legitRun()
      Object.defineProperty(process, 'platform', { value: platform })
      try {
        assert.equal(anchoredDeleteSupported(), false)
        assert.deepEqual(cleanupTokenFile(guard), {
          result: 'refused',
          reason: 'platform_without_anchored_delete',
        })
      } finally {
        Object.defineProperty(process, 'platform', real)
      }
      assert.equal(existsSync(file), true)
    }
  })
})

describe(
  'corrida (TOCTOU) — substituição determinística da pasta',
  { skip: !ANCHORED && 'exclusão ancorada só no Linux; nos demais a limpeza é sempre recusada' },
  () => {
    it('troca da pasta ENTRE o registro e a limpeza: recusada, externo intacto', () => {
      const { dir, guard } = legitRun()
      const ext = externalTokens('EXTERNO-ENTRE-REGISTRO-E-LIMPEZA')
      track(`${dir}-movido`)
      let swapped = false
      const r = cleanupTokenFile(guard, {
        beforeOpenDir() {
          renameSync(dir, `${dir}-movido`)
          symlinkSync(ext.dir, dir, 'dir')
          track(dir)
          swapped = true
        },
      })
      assert.equal(swapped, true)
      expectRefused(r)
      intact(ext)
    })

    it('troca da pasta DEPOIS de todas as verificações, imediatamente antes do unlink: o unlink atinge a pasta original (descritor), nunca o externo', () => {
      const { dir, guard } = legitRun()
      const ext = externalTokens('EXTERNO-NO-ULTIMO-INSTANTE')
      const moved = track(`${dir}-movido`)
      const r = cleanupTokenFile(guard, {
        beforeUnlink() {
          renameSync(dir, moved)
          symlinkSync(ext.dir, dir, 'dir')
          track(dir)
        },
      })
      // O arquivo apagado é o da execução (agora em "-movido"), pelo descritor da pasta original.
      assert.deepEqual(r, { result: 'removed', reason: 'ok' })
      assert.equal(existsSync(join(moved, TOKEN_FILE_NAME)), false)
      intact(ext)
    })
  },
)

// ---------------------------------------------------------------------------------------------
// Rodada 05.1.1.2 (ajustes finais): estados distinguíveis sem exclusão ancorada e mensagens.
// O Windows é SIMULADO (process.platform = 'win32'): o caminho de código é o mesmo que roda no
// Windows, mas o sistema de arquivos é o do Linux deste ambiente.
// ---------------------------------------------------------------------------------------------
function asPlatform(platform, fn) {
  const real = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { value: platform })
  try {
    return fn()
  } finally {
    Object.defineProperty(process, 'platform', real)
  }
}
const SECRET_LIKE = 'eyJhbGciOiJub25lIn0.CONTEUDO-SENSIVEL-NAO-PODE-APARECER'
/** Mensagem nunca afirma o conteúdo, nunca mostra conteúdo, nunca manda apagar sem verificar. */
function assertSafeMessage(lines, r) {
  const text = lines.join('\n')
  assert.ok(!text.includes(SECRET_LIKE), 'mensagem não pode mostrar conteúdo')
  assert.doesNotMatch(text, /tokens? de teste|simulad|só tokens|somente tokens|apenas tokens/i)
  assert.doesNotMatch(text, /remova manualmente|pode remover|apague/i)
  if (r.result === 'refused' || r.result === 'unverifiable') {
    assert.match(text, /Limpeza automática RECUSADA/)
    assert.match(text, /Nada foi removido/)
    assert.match(text, /verifique a identidade da pasta e do arquivo e confira o conteúdo/)
    assert.match(text, /Não remova sem essa verificação/)
  }
}

describe('sem exclusão ancorada (Windows simulado): estados distinguíveis, nada apagado', () => {
  it('arquivo nunca criado → absent (ausência conferida), sem afirmar nada além', () => {
    const { dir, file } = createRunTokenFile()
    track(dir)
    const guard = assertSafeTokenFile(file)
    const r = asPlatform('win32', () => cleanupTokenFile(guard))
    assert.deepEqual(r, { result: 'absent', reason: 'not_created' })
    const msg = cleanupMessage(r, file)
    assert.match(msg.join('\n'), /Nenhum arquivo de tokens foi criado/)
    assertSafeMessage(msg, r)
  })

  it('arquivo criado e limpeza recusada → refused/platform, arquivo intacto', () => {
    const { file, guard } = legitRun(SECRET_LIKE)
    const r = asPlatform('win32', () => cleanupTokenFile(guard))
    assert.deepEqual(r, { result: 'refused', reason: 'platform_without_anchored_delete' })
    assert.equal(readFileSync(file, 'utf8'), SECRET_LIKE)
    const msg = cleanupMessage(r, file)
    assert.match(msg.join('\n'), /arquivo registrado pela execução permanece em/)
    assertSafeMessage(msg, r)
  })

  it('pasta substituída por outra com tokens.json → refused/dir_replaced, externo intacto', () => {
    const { dir, file, guard } = legitRun()
    track(`${dir}-movido`)
    renameSync(dir, `${dir}-movido`)
    mkdirSync(dir)
    const ext = { dir, file: join(dir, TOKEN_FILE_NAME), content: SECRET_LIKE }
    writeFileSync(ext.file, ext.content)
    const r = asPlatform('win32', () => cleanupTokenFile(guard))
    assert.deepEqual(r, { result: 'refused', reason: 'dir_replaced' })
    intact(ext)
    const msg = cleanupMessage(r, file)
    assert.match(msg.join('\n'), /pode NÃO apontar mais para um arquivo desta execução/)
    assertSafeMessage(msg, r)
  })

  it('pasta substituída por pasta VAZIA → NÃO afirma "nunca criado" (dir_replaced)', () => {
    const { dir, guard } = legitRun()
    track(`${dir}-movido`)
    renameSync(dir, `${dir}-movido`)
    mkdirSync(dir)
    const r = asPlatform('win32', () => cleanupTokenFile(guard))
    assert.deepEqual(r, { result: 'refused', reason: 'dir_replaced' })
    assert.equal(existsSync(join(`${dir}-movido`, TOKEN_FILE_NAME)), true)
  })

  it('pasta substituída por junction → refused/dir_replaced, alvo intacto', () => {
    const { dir, guard } = legitRun()
    track(`${dir}-movido`)
    renameSync(dir, `${dir}-movido`)
    const ext = externalTokens(SECRET_LIKE)
    symlinkSync(ext.dir, dir, 'junction')
    track(dir)
    const r = asPlatform('win32', () => cleanupTokenFile(guard))
    assert.deepEqual(r, { result: 'refused', reason: 'dir_replaced' })
    intact(ext)
  })

  it('arquivo substituído → refused/file_replaced, substituto preservado', () => {
    const { file, guard } = legitRun('{"a":1}')
    unlinkSync(file)
    writeFileSync(file, SECRET_LIKE)
    const r = asPlatform('win32', () => cleanupTokenFile(guard))
    assert.deepEqual(r, { result: 'refused', reason: 'file_replaced' })
    assert.equal(readFileSync(file, 'utf8'), SECRET_LIKE)
    assertSafeMessage(cleanupMessage(r, file), r)
  })

  it('falha na verificação → unverifiable, nada apagado nem afirmado', () => {
    const { file, guard } = legitRun(SECRET_LIKE)
    const r = asPlatform('win32', () =>
      cleanupTokenFile(guard, {
        afterOpenDir() {
          const e = new Error('falha simulada')
          e.code = 'EIO'
          throw e
        },
      }),
    )
    assert.deepEqual(r, { result: 'unverifiable', reason: 'check_failed:EIO' })
    assert.equal(readFileSync(file, 'utf8'), SECRET_LIKE)
    const msg = cleanupMessage(r, file)
    assert.match(msg.join('\n'), /não foi possível verificar/)
    assertSafeMessage(msg, r)
  })
})

describe('mensagens de saída (todas as situações)', () => {
  it('nenhuma mensagem afirma conteúdo, mostra conteúdo ou manda apagar sem verificar', () => {
    const cases = [
      { result: 'removed', reason: 'ok' },
      { result: 'absent', reason: 'not_created' },
      { result: 'refused', reason: 'platform_without_anchored_delete' },
      { result: 'refused', reason: 'file_not_recorded' },
      { result: 'refused', reason: 'file_replaced' },
      { result: 'refused', reason: 'dir_replaced' },
      { result: 'refused', reason: 'dir_untrusted' },
      { result: 'refused', reason: 'tmp_replaced' },
      { result: 'refused', reason: 'motivo-desconhecido' },
      { result: 'unverifiable', reason: 'check_failed:EIO' },
    ]
    for (const r of cases) assertSafeMessage(cleanupMessage(r, '/tmp/x/tokens.json'), r)
  })

  it(
    'Linux real: pasta substituída também gera recusa segura e externo intacto',
    { skip: process.platform !== 'linux' },
    () => {
      const { dir, file, guard } = legitRun()
      track(`${dir}-movido`)
      renameSync(dir, `${dir}-movido`)
      const ext = externalTokens(SECRET_LIKE)
      symlinkSync(ext.dir, dir, 'dir')
      track(dir)
      const r = cleanupTokenFile(guard)
      assert.equal(r.result, 'refused')
      assert.equal(r.reason, 'dir_replaced')
      intact(ext)
      assertSafeMessage(cleanupMessage(r, file), r)
    },
  )
})
