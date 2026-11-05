import type { PrismaClient } from '../../generated/prisma/client.js'
import { sha256Hex } from './crypto.js'

/**
 * Limitação PERSISTENTE de tentativas de login por e-mail (no PostgreSQL):
 *  - vale para e-mails existentes e inexistentes (mesmo comportamento → sem enumeração);
 *  - funciona com várias instâncias da API (não depende de memória);
 *  - bloqueio progressivo: 5 falhas em 15 min → 1 min; cada novo bloqueio dobra (até 60 min).
 * Complementa o rate limit por IP da rota de login (@fastify/rate-limit).
 */
export const THROTTLE_POLICY = {
  maxFailures: 5,
  windowMinutes: 15,
  baseLockSeconds: 60,
  maxLockSeconds: 3_600,
} as const

export function throttleKey(normalizedEmail: string): string {
  return sha256Hex(`admin-login:${normalizedEmail}`)
}

/** Segundos restantes de bloqueio (0 = liberado). */
export async function lockRemainingSeconds(prisma: PrismaClient, key: string): Promise<number> {
  const rows = await prisma.$queryRaw<{ remaining: number }[]>`
    SELECT CEIL(EXTRACT(EPOCH FROM (locked_until - now())))::int AS remaining
    FROM admin_login_throttles
    WHERE key_hash = ${key} AND locked_until > now()
  `
  return rows[0]?.remaining ?? 0
}

/** Registra uma falha de forma atômica. Retorna os segundos de bloqueio aplicados (0 se nenhum). */
export async function recordFailure(prisma: PrismaClient, key: string): Promise<number> {
  const p = THROTTLE_POLICY
  return prisma.$transaction(async (tx) => {
    // Upsert com trava de linha: tentativas simultâneas são serializadas pelo PostgreSQL.
    const [row] = await tx.$queryRaw<{ failures: number; lock_count: number }[]>`
      INSERT INTO admin_login_throttles (key_hash, failures, window_started_at, lock_count, updated_at)
      VALUES (${key}, 1, now(), 0, now())
      ON CONFLICT (key_hash) DO UPDATE SET
        failures = CASE
          WHEN admin_login_throttles.window_started_at < now() - make_interval(mins => ${p.windowMinutes}::int)
          THEN 1 ELSE admin_login_throttles.failures + 1 END,
        window_started_at = CASE
          WHEN admin_login_throttles.window_started_at < now() - make_interval(mins => ${p.windowMinutes}::int)
          THEN now() ELSE admin_login_throttles.window_started_at END,
        updated_at = now()
      RETURNING failures, lock_count
    `
    if (!row || row.failures < p.maxFailures) return 0
    const lockSeconds = Math.min(p.baseLockSeconds * 2 ** row.lock_count, p.maxLockSeconds)
    await tx.$executeRaw`
      UPDATE admin_login_throttles SET
        locked_until = now() + make_interval(secs => ${lockSeconds}::int),
        lock_count = lock_count + 1,
        failures = 0,
        window_started_at = now(),
        updated_at = now()
      WHERE key_hash = ${key}
    `
    return lockSeconds
  })
}

export async function resetThrottle(prisma: PrismaClient, key: string): Promise<void> {
  await prisma.adminLoginThrottle.deleteMany({ where: { keyHash: key } })
}
