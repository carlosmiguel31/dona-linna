/**
 * Cache curto de cotações de frete (em memória, por instância da API).
 *
 * A chave é um hash de tudo que muda o resultado: ambiente, CEP de origem e de destino,
 * produtos/medidas/pesos/valores declarados, estratégia de embalagem e serviços aceitos.
 * Guarda só as modalidades normalizadas — nenhum nome, telefone ou endereço. Entradas
 * vencidas nunca são devolvidas.
 */
export type CacheEntry<T> = { value: T; fetchedAt: number; expiresAt: number }

export class TtlCache<T> {
  private map = new Map<string, CacheEntry<T>>()

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries = 500,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): CacheEntry<T> | null {
    const e = this.map.get(key)
    if (!e) return null
    if (e.expiresAt <= this.now()) {
      this.map.delete(key)
      return null
    }
    // Mais recente no fim (LRU simples).
    this.map.delete(key)
    this.map.set(key, e)
    return e
  }

  set(key: string, value: T): CacheEntry<T> {
    const t = this.now()
    const e = { value, fetchedAt: t, expiresAt: t + this.ttlMs }
    this.map.delete(key)
    this.map.set(key, e)
    while (this.map.size > this.maxEntries) this.map.delete(this.map.keys().next().value!)
    return e
  }

  get size() {
    return this.map.size
  }

  clear() {
    this.map.clear()
  }
}
