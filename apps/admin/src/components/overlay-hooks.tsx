import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Modal } from './overlay'
import { Alert, Button } from './ui'

export type ConfirmOptions = {
  title: string
  message: ReactNode
  confirmLabel: string
  tone?: 'danger' | 'primary'
  action: () => Promise<unknown>
}

/** Confirmação antes de ações críticas. Mostra o erro da API na própria janela. */
export function useConfirm() {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = useCallback(() => {
    if (!busy) {
      setOpts(null)
      setError(null)
    }
  }, [busy])
  const element = opts ? (
    <Modal
      title={opts.title}
      onClose={close}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            Cancelar
          </Button>
          <Button
            variant={opts.tone === 'danger' ? 'danger' : 'primary'}
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setError(null)
              try {
                await opts.action()
                setOpts(null)
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Não foi possível concluir.')
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? 'Aguarde…' : opts.confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm text-ink">
        {opts.message}
        {error && <Alert tone="danger" title={error} />}
      </div>
    </Modal>
  ) : null
  return { confirm: setOpts, element }
}

/** Aviso de sucesso/erro que some sozinho (sucesso) ou fica até fechar (erro). */
export function useNotice() {
  const [notice, setNotice] = useState<{
    tone: 'success' | 'danger'
    text: string
    id: number
  } | null>(null)
  useEffect(() => {
    if (notice?.tone !== 'success') return
    const t = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(t)
  }, [notice])
  const show = useCallback(
    (tone: 'success' | 'danger', text: string) => setNotice({ tone, text, id: Date.now() }),
    [],
  )
  const element = notice ? (
    <div className="flex items-start gap-2" key={notice.id}>
      <div className="flex-1">
        <Alert tone={notice.tone} title={notice.text} />
      </div>
      <Button variant="ghost" onClick={() => setNotice(null)} aria-label="Fechar aviso">
        ×
      </Button>
    </div>
  ) : null
  return { show, element }
}
