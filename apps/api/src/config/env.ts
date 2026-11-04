import { z } from 'zod'

/**
 * Validação estrita das variáveis de ambiente. A API não sobe com
 * configuração inválida: falhar cedo é melhor do que vender com erro.
 */
const csv = z
  .string()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3333),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z
      .string()
      .min(1, 'DATABASE_URL é obrigatória')
      .refine((v) => /^postgres(ql)?:\/\//.test(v), 'DATABASE_URL deve ser uma URL postgresql://'),
    /** Origens autorizadas (storefront e admin), separadas por vírgula. */
    CORS_ORIGINS: csv,
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
    /** URL pública base das imagens (ex.: domínio público do bucket R2). Vazio = sem URL. */
    ASSETS_PUBLIC_BASE_URL: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v : undefined))
      .pipe(
        z
          .url({ protocol: /^https?$/, error: 'ASSETS_PUBLIC_BASE_URL deve ser uma URL' })
          .optional(),
      ),
    /** Atrás de proxy reverso (Cloudflare, Nginx) precisa ser true para obter o IP real. */
    TRUST_PROXY: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.CORS_ORIGINS.length === 0) {
        ctx.addIssue({ code: 'custom', path: ['CORS_ORIGINS'], message: 'obrigatória em produção' })
      }
      if (env.CORS_ORIGINS.some((o) => !o.startsWith('https://'))) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message: 'em produção todas as origens devem usar https://',
        })
      }
      if (env.ASSETS_PUBLIC_BASE_URL && !env.ASSETS_PUBLIC_BASE_URL.startsWith('https://')) {
        ctx.addIssue({
          code: 'custom',
          path: ['ASSETS_PUBLIC_BASE_URL'],
          message: 'em produção deve usar https://',
        })
      }
    }
  })

export type Env = z.infer<typeof envSchema>

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source)
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join('.') || '(raiz)'}: ${i.message}`)
      .join('\n')
    throw new Error(`Configuração de ambiente inválida:\n${issues}`)
  }
  return result.data
}
