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
    /**
     * Origens do PAINEL ADMIN. Requisições que alteram estado em /v1/admin/* só são
     * aceitas com Origin (ou Referer) nesta lista. Padrão: Vite local (dev 5173, preview 4173).
     */
    ADMIN_ORIGINS: z
      .string()
      .default(
        'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173',
      )
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    /** Segredo para derivar o token CSRF da sessão (HMAC). Mínimo 32 caracteres. */
    ADMIN_SESSION_SECRET: z
      .string({ error: 'ADMIN_SESSION_SECRET é obrigatória' })
      .min(32, 'ADMIN_SESSION_SECRET deve ter ao menos 32 caracteres')
      .refine((v) => !/^TROQUE/i.test(v), 'ADMIN_SESSION_SECRET ainda é o valor de exemplo'),
    /** Tentativas de login por IP por minuto (além do bloqueio persistente por conta). */
    ADMIN_LOGIN_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(10),
    /** Expiração por inatividade da sessão administrativa. */
    ADMIN_SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(240).default(30),
    /** Expiração absoluta da sessão administrativa. */
    ADMIN_SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(24).default(12),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
    /** Cotações da sacola por IP por minuto (rota pública, sem efeitos; Rodada 04). */
    CHECKOUT_QUOTE_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(30),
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
    /**
     * Armazenamento das fotos: "local" (pasta no disco, servida pela API em /media)
     * ou "r2" (Cloudflare R2). Produção exige "r2".
     */
    STORAGE_DRIVER: z.enum(['local', 'r2']).default('local'),
    LOCAL_STORAGE_DIR: z.string().trim().min(1).default('.storage'),
    R2_ACCOUNT_ID: z.string().trim().optional(),
    R2_ACCESS_KEY_ID: z.string().trim().optional(),
    R2_SECRET_ACCESS_KEY: z.string().trim().optional(),
    R2_BUCKET: z.string().trim().optional(),
    /**
     * Revalidação da vitrine após alterações no painel (opcional em desenvolvimento).
     * Ex.: http://127.0.0.1:3000/api/revalidate — o mesmo segredo vai no storefront.
     */
    STOREFRONT_REVALIDATE_URL: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v : undefined))
      .pipe(z.url({ protocol: /^https?$/ }).optional()),
    REVALIDATE_SECRET: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v : undefined))
      .pipe(z.string().min(32, 'REVALIDATE_SECRET deve ter ao menos 32 caracteres').optional()),
    /** Atrás de proxy reverso (Cloudflare, Nginx) precisa ser true para obter o IP real. */
    TRUST_PROXY: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
  })
  .superRefine((env, ctx) => {
    for (const key of ['CORS_ORIGINS', 'ADMIN_ORIGINS'] as const) {
      for (const origin of env[key]) {
        // Com credenciais, curinga é proibido e cada origem precisa ser exata.
        if (origin === '*' || !/^https?:\/\/[^/\s*]+$/.test(origin)) {
          ctx.addIssue({ code: 'custom', path: [key], message: `origem inválida: ${origin}` })
        }
      }
    }
    if (env.STORAGE_DRIVER === 'r2') {
      for (const key of [
        'R2_ACCOUNT_ID',
        'R2_ACCESS_KEY_ID',
        'R2_SECRET_ACCESS_KEY',
        'R2_BUCKET',
      ] as const) {
        if (!env[key])
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'obrigatória com STORAGE_DRIVER=r2',
          })
      }
      if (!env.ASSETS_PUBLIC_BASE_URL) {
        ctx.addIssue({
          code: 'custom',
          path: ['ASSETS_PUBLIC_BASE_URL'],
          message: 'obrigatória com STORAGE_DRIVER=r2 (domínio público do bucket)',
        })
      }
    }
    if (Boolean(env.STOREFRONT_REVALIDATE_URL) !== Boolean(env.REVALIDATE_SECRET)) {
      ctx.addIssue({
        code: 'custom',
        path: ['REVALIDATE_SECRET'],
        message: 'defina STOREFRONT_REVALIDATE_URL e REVALIDATE_SECRET juntos',
      })
    }
    if (env.ADMIN_SESSION_IDLE_MINUTES > env.ADMIN_SESSION_ABSOLUTE_HOURS * 60) {
      ctx.addIssue({
        code: 'custom',
        path: ['ADMIN_SESSION_IDLE_MINUTES'],
        message: 'não pode ser maior que a expiração absoluta',
      })
    }
    if (env.NODE_ENV === 'production') {
      if (env.STORAGE_DRIVER !== 'r2') {
        ctx.addIssue({
          code: 'custom',
          path: ['STORAGE_DRIVER'],
          message: 'produção exige STORAGE_DRIVER=r2',
        })
      }
      if (env.ADMIN_ORIGINS.some((o) => !o.startsWith('https://'))) {
        ctx.addIssue({
          code: 'custom',
          path: ['ADMIN_ORIGINS'],
          message: 'em produção todas as origens do admin devem usar https://',
        })
      }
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
