import { useCallback, useEffect, useState } from 'react'
import { ApiError, request } from './api'

export type Load<T> =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'ok'; data: T }

/**
 * Carrega um recurso da API; 401 é tratado pelo AuthContext (volta ao login).
 * Ao trocar de endereço (filtro, página) volta a "carregando" sem setState
 * síncrono: o resultado guardado é de OUTRO endereço e fica ignorado.
 */
export function useLoad<T, R = { data: T }>(
  path: string | null,
  pick: (r: R) => T = (r) => (r as { data: T }).data,
) {
  const [version, setVersion] = useState(0)
  const [result, setResult] = useState<{ key: string; state: Load<T> } | null>(null)
  const key = `${path}#${version}`
  useEffect(() => {
    if (!path) return
    let cancelled = false
    request<R>('GET', path)
      .then((r) => !cancelled && setResult({ key, state: { status: 'ok', data: pick(r) } }))
      .catch((err: unknown) => {
        if (cancelled || (err instanceof ApiError && err.status === 401)) return
        setResult({
          key,
          state: {
            status: 'error',
            message: err instanceof ApiError ? err.message : 'Erro ao carregar',
          },
        })
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pick é estável por chamada
  }, [key])
  const reload = useCallback(() => setVersion((v) => v + 1), [])
  const state: Load<T> = result?.key === key ? result.state : { status: 'loading' }
  return { state, reload }
}

/** Mensagem amigável de um erro da API (401 já foi tratado globalmente). */
export function errorMessage(
  err: unknown,
  fallback = 'Não foi possível concluir a operação.',
): string {
  return err instanceof ApiError ? err.message : fallback
}
