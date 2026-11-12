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
    // --- Frete (Rodada 05). Tudo só no servidor; nada disso vai para NEXT_PUBLIC_*. ---
    /**
     * Ambiente do Melhor Envio. Os endereços são FIXOS no código (sem URL configurável):
     * sandbox (padrão) ou production (só quando escolhido explicitamente).
     * fake = provedor simulado, permitido apenas com banco *_test (E2E); nunca em produção.
     */
    MELHOR_ENVIO_ENV: z.enum(['sandbox', 'production', 'fake']).default('sandbox'),
    /** Arquivo local com os tokens (fora do Git). Gerencie com `pnpm melhorenvio:token`. */
    MELHOR_ENVIO_TOKEN_FILE: z.string().default('.secrets/melhor-envio.json'),
    /** Alternativa simples ao arquivo (sem renovação automática). */
    MELHOR_ENVIO_ACCESS_TOKEN: z
      .string()
      .optional()
      .transform((v) => (v ? v.trim() : undefined)),
    /**
     * Credenciais do aplicativo (Área Dev. do Melhor Envio): conexão OAuth pelo painel
     * (Rodada 05.1) e renovação do token. Client ID = inteiro positivo.
     */
    MELHOR_ENVIO_CLIENT_ID: z
      .string()
      .optional()
      .transform((v) => (v ? v.trim() : undefined))
      .pipe(
        z
          .string()
          .regex(/^[1-9]\d{0,9}$/, 'MELHOR_ENVIO_CLIENT_ID deve ser um número inteiro positivo')
          .optional(),
      ),
    MELHOR_ENVIO_CLIENT_SECRET: z
      .string()
      .optional()
      .transform((v) => (v ? v.trim() : undefined)),
    /**
     * URL de callback OAuth cadastrada no aplicativo do Melhor Envio (idêntica). Absoluta,
     * https, sem query/fragmento e terminando em /v1/shipping/melhor-envio/oauth/callback.
     * Em homologação local: o endereço https público do túnel que encaminha para a API.
     */
    MELHOR_ENVIO_REDIRECT_URI: z
      .string()
      .optional()
      .transform((v) => (v ? v.trim() : undefined)),
    /**
     * Página do painel para onde a proprietária volta após a autorização (fixa). A origem
     * precisa estar em ADMIN_ORIGINS. Ex.: http://localhost:5173/#/configuracoes
     */
    MELHOR_ENVIO_ADMIN_RETURN_URL: z
      .string()
      .optional()
      .transform((v) => (v ? v.trim() : undefined)),
    /**
     * SOMENTE TESTES (E2E): endereço http://127.0.0.1:porta de um provedor HTTP simulado.
     * Aceito apenas com MELHOR_ENVIO_ENV=fake (que já exige banco *_test).
     */
    MELHOR_ENVIO_FAKE_HOST: z
      .string()
      .optional()
      .transform((v) => (v ? v.trim() : undefined)),
    /** Callbacks OAuth por IP por minuto. */
    MELHOR_ENVIO_OAUTH_CALLBACK_RATE_LIMIT_PER_MINUTE: z.coerce
      .number()
      .int()
      .min(1)
      .max(1000)
      .default(20),
    /** User-Agent exigido pelo Melhor Envio: "Aplicação (e-mail técnico)". */
    MELHOR_ENVIO_APP_NAME: z.string().trim().min(2).max(60).default('Dona Linna Loja'),
    MELHOR_ENVIO_CONTACT_EMAIL: z
      .string()
      .optional()
      .transform((v) => (v ? v.trim() : undefined))
      .pipe(z.email('MELHOR_ENVIO_CONTACT_EMAIL inválido').optional()),
    MELHOR_ENVIO_TIMEOUT_MS: z.coerce.number().int().min(1000).max(15000).default(5000),
    /** Ids de serviços aceitos (ex.: "1,2"). Vazio = os ativos na conta do Melhor Envio. */
    MELHOR_ENVIO_SERVICES: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.string().regex(/^\d{1,6}$/, 'MELHOR_ENVIO_SERVICES: use ids numéricos'))),
    /** Teto de chamadas ao Melhor Envio por minuto (o provedor limita 250/min por conta). */
    MELHOR_ENVIO_MAX_CALLS_PER_MINUTE: z.coerce.number().int().min(1).max(240).default(120),
    /** CEP do local REAL de postagem da Dona Linna. Sem ele, não há cotação de frete. */
    SHIPPING_ORIGIN_CEP: z
      .string()
      .optional()
      .transform((v) => (v ? v.replace(/\D/g, '') : undefined))
      .pipe(
        z
          .string()
          .regex(/^\d{8}$/, 'SHIPPING_ORIGIN_CEP deve ter 8 dígitos')
          .refine((v) => !/^(\d)\1{7}$/.test(v), 'SHIPPING_ORIGIN_CEP inválido')
          .optional(),
      ),
    /** Segredo para assinar a modalidade escolhida (vale de seleção). Mínimo 32 caracteres. */
    SHIPPING_QUOTE_SECRET: z
      .string()
      .optional()
      .transform((v) => (v ? v : undefined))
      .pipe(z.string().min(32, 'SHIPPING_QUOTE_SECRET deve ter ao menos 32 caracteres').optional()),
    /**
     * Embalagem: single_unit_only (padrão seguro: só cota 1 bolsa) ou one_volume_per_unit
     * (cada bolsa embalada é um volume; ligar só após validar no Sandbox). docs/SHIPPING.md.
     */
    SHIPPING_PACKING_STRATEGY: z
      .enum(['single_unit_only', 'one_volume_per_unit'])
      .default('single_unit_only'),
    /** Validade da cotação/seleção (segundos). */
    SHIPPING_QUOTE_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(900),
    /** Cotações de frete por IP por minuto (rota pública). */
    SHIPPING_QUOTE_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(10),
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
    if (env.MELHOR_ENVIO_ENV === 'fake') {
      const db = (() => {
        try {
          return new URL(env.DATABASE_URL).pathname.replace(/^\//, '')
        } catch {
          return ''
        }
      })()
      if (env.NODE_ENV === 'production' || (env.NODE_ENV !== 'test' && !db.endsWith('_test'))) {
        ctx.addIssue({
          code: 'custom',
          path: ['MELHOR_ENVIO_ENV'],
          message: 'provedor simulado (fake) só é permitido em testes com banco *_test',
        })
      }
    }
    if (Boolean(env.MELHOR_ENVIO_CLIENT_ID) !== Boolean(env.MELHOR_ENVIO_CLIENT_SECRET)) {
      ctx.addIssue({
        code: 'custom',
        path: ['MELHOR_ENVIO_CLIENT_SECRET'],
        message: 'defina MELHOR_ENVIO_CLIENT_ID e MELHOR_ENVIO_CLIENT_SECRET juntos',
      })
    }
    if (env.MELHOR_ENVIO_FAKE_HOST !== undefined) {
      if (
        env.MELHOR_ENVIO_ENV !== 'fake' ||
        !/^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(env.MELHOR_ENVIO_FAKE_HOST)
      )
        ctx.addIssue({
          code: 'custom',
          path: ['MELHOR_ENVIO_FAKE_HOST'],
          message: 'só com MELHOR_ENVIO_ENV=fake e no formato http://127.0.0.1:porta',
        })
    }
    if (env.MELHOR_ENVIO_REDIRECT_URI !== undefined) {
      const why = redirectUriProblem(env.MELHOR_ENVIO_REDIRECT_URI, env.MELHOR_ENVIO_ENV === 'fake')
      if (why) ctx.addIssue({ code: 'custom', path: ['MELHOR_ENVIO_REDIRECT_URI'], message: why })
    }
    if (env.MELHOR_ENVIO_ADMIN_RETURN_URL !== undefined) {
      const why = adminReturnUrlProblem(env.MELHOR_ENVIO_ADMIN_RETURN_URL, env.ADMIN_ORIGINS)
      if (why)
        ctx.addIssue({ code: 'custom', path: ['MELHOR_ENVIO_ADMIN_RETURN_URL'], message: why })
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

/** Caminho fixo do callback OAuth do Melhor Envio na API. */
export const MELHOR_ENVIO_CALLBACK_PATH = '/v1/shipping/melhor-envio/oauth/callback'

/**
 * Callback: absoluto, https (http só para 127.0.0.1 no provedor simulado de testes), sem
 * credenciais, query ou fragmento, e apontando para a rota fixa da API.
 */
export function redirectUriProblem(value: string, allowLoopbackHttp: boolean): string | null {
  let u: URL
  try {
    u = new URL(value)
  } catch {
    return 'deve ser uma URL absoluta'
  }
  const loopback = allowLoopbackHttp && u.protocol === 'http:' && u.hostname === '127.0.0.1'
  if (u.protocol !== 'https:' && !loopback) return 'deve usar https://'
  if (u.username || u.password) return 'não pode conter usuário ou senha'
  if (u.search || u.hash || value.includes('?') || value.includes('#'))
    return 'não pode conter query (?) nem fragmento (#)'
  if (u.pathname !== MELHOR_ENVIO_CALLBACK_PATH)
    return `o caminho deve ser exatamente ${MELHOR_ENVIO_CALLBACK_PATH}`
  return null
}

/** Retorno ao painel: URL absoluta fixa cuja origem é uma das ADMIN_ORIGINS; sem query. */
export function adminReturnUrlProblem(value: string, adminOrigins: string[]): string | null {
  let u: URL
  try {
    u = new URL(value)
  } catch {
    return 'deve ser uma URL absoluta'
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'deve usar http(s)://'
  if (u.username || u.password) return 'não pode conter usuário ou senha'
  if (u.search || value.includes('?')) return 'não pode conter query (?)'
  if (!adminOrigins.includes(u.origin)) return 'a origem precisa estar em ADMIN_ORIGINS'
  return null
}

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
