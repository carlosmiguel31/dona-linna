import { BRAND, adminLoginSchema } from '@dona-linna/shared'
import { useId, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/context'
import { Alert, Button, Field, Input } from '../components/ui'
import { ApiError } from '../lib/api'

const SERVER_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'E-mail ou senha incorretos.',
  TOO_MANY_ATTEMPTS: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
  RATE_LIMITED: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
  CSRF_REJECTED:
    'Não foi possível validar a origem do acesso. Abra o painel pelo endereço oficial.',
  NETWORK: 'Não foi possível conectar ao servidor. Verifique sua conexão.',
  API_UNAVAILABLE: 'O servidor ainda está iniciando ou indisponível. Tente novamente em instantes.',
  HTTP_502: 'O servidor ainda está iniciando ou indisponível. Tente novamente em instantes.',
  HTTP_503: 'O servidor ainda está iniciando ou indisponível. Tente novamente em instantes.',
}

export function LoginPage({ reason }: { reason?: 'expired' | 'logged_out' }) {
  const { login } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const pwId = useId()

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setServerError(null)
    const parsed = adminLoginSchema.safeParse({ email, password })
    if (!parsed.success) {
      const fieldErrors: typeof errors = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as 'email' | 'password'
        fieldErrors[key] ??= issue.message
      }
      setErrors(fieldErrors)
      ;(fieldErrors.email ? emailRef : passwordRef).current?.focus()
      return
    }
    setErrors({})
    setLoading(true)
    try {
      await login(parsed.data.email, parsed.data.password)
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'NETWORK'
      setServerError(SERVER_MESSAGES[code] ?? 'Não foi possível entrar agora. Tente novamente.')
      setPassword('')
      passwordRef.current?.focus()
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[radial-gradient(120%_70%_at_50%_0%,var(--color-rose-light),var(--color-cream)_70%)] px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <p className="text-[0.85rem] font-medium uppercase tracking-[0.38em] text-cocoa">
            {BRAND.name}
          </p>
          <span className="inline-flex items-center gap-3" aria-hidden="true">
            <span className="h-px w-8 bg-rose-burnt/60" />
            <span className="size-1.5 rotate-45 bg-rose-burnt/80" />
            <span className="h-px w-8 bg-rose-burnt/60" />
          </span>
          <h1 className="font-serif text-3xl font-medium italic text-ink">Painel administrativo</h1>
        </div>

        <form
          noValidate
          onSubmit={onSubmit}
          className="flex flex-col gap-5 rounded-card border border-line bg-white p-6 shadow-soft"
          aria-describedby={serverError ? 'login-erro' : undefined}
        >
          {reason === 'expired' && (
            <Alert tone="warning" title="Sua sessão expirou">
              Por segurança, entre novamente.
            </Alert>
          )}
          {reason === 'logged_out' && <Alert title="Você saiu do painel." />}
          {serverError && (
            <div id="login-erro">
              <Alert tone="danger" title={serverError} />
            </div>
          )}

          <Field id="email" label="E-mail" {...(errors.email ? { error: errors.email } : {})}>
            <Input
              ref={emailRef}
              id="email"
              type="email"
              name="email"
              autoComplete="username"
              inputMode="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={errors.email ? 'true' : undefined}
              disabled={loading}
            />
          </Field>

          <Field id={pwId} label="Senha" {...(errors.password ? { error: errors.password } : {})}>
            <div className="relative">
              <Input
                ref={passwordRef}
                id={pwId}
                type={show ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={errors.password ? 'true' : undefined}
                disabled={loading}
                className="pr-20"
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                aria-pressed={show}
                aria-controls={pwId}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-control px-2 py-1 text-xs font-medium text-cocoa hover:bg-rose-mist"
              >
                {show ? 'Ocultar' : 'Mostrar'}
                <span className="sr-only"> senha</span>
              </button>
            </div>
          </Field>

          <Button type="submit" disabled={loading} aria-busy={loading} className="w-full">
            {loading && (
              <span
                className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                aria-hidden="true"
              />
            )}
            {loading ? 'Entrando…' : 'Entrar'}
          </Button>
        </form>
        <p className="mt-6 text-center text-xs text-muted">
          Acesso restrito à equipe da {BRAND.name}.
        </p>
      </div>
    </main>
  )
}
