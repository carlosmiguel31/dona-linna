import { createHash, randomBytes } from 'node:crypto'

/**
 * Estados pendentes da autorização OAuth do Melhor Envio (Rodada 05.1).
 *
 * Armazenamento TEMPORÁRIO EM MEMÓRIA, aceito apenas para homologação local com uma única
 * instância da API: o serviço recusa iniciar a conexão em produção (docs/MELHOR_ENVIO_OAUTH.md).
 *
 *  - state: 32 bytes aleatórios (base64url, 43 caracteres), associado à OWNER que iniciou;
 *  - guardamos só o hash SHA-256 do state (nunca o valor);
 *  - validade máxima de 10 minutos; expirados são removidos a cada operação;
 *  - uso único: consumir remove; uma segunda chegada do mesmo state é tratada como replay;
 *  - limite de tentativas pendentes (global e por administradora).
 */

export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000
export const MAX_PENDING_STATES = 20
export const MAX_PENDING_PER_ADMIN = 3
const STATE_RE = /^[A-Za-z0-9_-]{43}$/

export type ConsumeResult =
  | { ok: true; adminUserId: string }
  | { ok: false; reason: 'missing' | 'malformed' | 'unknown' | 'expired' | 'replayed' }

type Pending = { adminUserId: string; expiresAt: number }

const digest = (state: string) => createHash('sha256').update(state).digest('base64url')

export class OAuthStateError extends Error {
  constructor(readonly kind: 'too_many_pending') {
    super(`state OAuth: ${kind}`)
    this.name = 'OAuthStateError'
  }
}

export function createOAuthStateStore(
  opts: {
    ttlMs?: number
    maxPending?: number
    maxPerAdmin?: number
    now?: () => number
    random?: (n: number) => Buffer
  } = {},
) {
  const ttl = opts.ttlMs ?? OAUTH_STATE_TTL_MS
  const maxPending = opts.maxPending ?? MAX_PENDING_STATES
  const maxPerAdmin = opts.maxPerAdmin ?? MAX_PENDING_PER_ADMIN
  const now = opts.now ?? Date.now
  const random = opts.random ?? randomBytes
  const pending = new Map<string, Pending>()
  /** Hashes já consumidos (ou expirados) até o fim da janela original: detecta replay. */
  const spent = new Map<string, { until: number; reason: 'expired' | 'replayed' }>()

  function purge() {
    const t = now()
    for (const [k, v] of pending)
      if (v.expiresAt <= t) {
        pending.delete(k)
        spent.set(k, { until: v.expiresAt + ttl, reason: 'expired' })
      }
    for (const [k, v] of spent) if (v.until <= t) spent.delete(k)
    // Teto de memória para a lista de replay.
    while (spent.size > maxPending * 10) spent.delete(spent.keys().next().value!)
  }

  return {
    /** Novo state para a administradora. Mais antigas dela são descartadas acima do limite. */
    issue(adminUserId: string): { state: string; expiresAt: Date } {
      purge()
      const mine = [...pending].filter(([, v]) => v.adminUserId === adminUserId)
      while (mine.length >= maxPerAdmin) {
        const [k, v] = mine.shift()!
        pending.delete(k)
        // Substituída por uma tentativa mais nova: tratada como vencida.
        spent.set(k, { until: v.expiresAt + ttl, reason: 'expired' })
      }
      if (pending.size >= maxPending) throw new OAuthStateError('too_many_pending')
      const state = random(32).toString('base64url')
      const expiresAt = now() + ttl
      pending.set(digest(state), { adminUserId, expiresAt })
      return { state, expiresAt: new Date(expiresAt) }
    },

    /** Consome o state (uso único). */
    consume(state: string | undefined | null): ConsumeResult {
      if (!state) return { ok: false, reason: 'missing' }
      if (!STATE_RE.test(state)) return { ok: false, reason: 'malformed' }
      const key = digest(state)
      const t = now()
      const entry = pending.get(key)
      if (entry) {
        pending.delete(key)
        const expired = entry.expiresAt <= t
        spent.set(key, { until: entry.expiresAt + ttl, reason: expired ? 'expired' : 'replayed' })
        if (expired) {
          purge()
          return { ok: false, reason: 'expired' }
        }
        purge()
        return { ok: true, adminUserId: entry.adminUserId }
      }
      purge()
      const prior = spent.get(key)
      if (prior) return { ok: false, reason: prior.reason }
      return { ok: false, reason: 'unknown' }
    },

    /** Somente diagnóstico/testes. */
    size: () => {
      purge()
      return pending.size
    },
  }
}

export type OAuthStateStore = ReturnType<typeof createOAuthStateStore>
