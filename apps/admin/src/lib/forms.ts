/** Erros do Zod por campo ("firstVariant.sku" → mensagem), primeiro erro de cada campo. */
export function fieldErrors(error: {
  issues: { path: PropertyKey[]; message: string }[]
}): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.') || '_'
    out[key] ??= issue.message
  }
  return out
}

/** "250" → 250; vazio → undefined; texto → NaN (o schema recusa com mensagem clara). */
export const intOrUndefined = (v: string) =>
  v.trim() === '' ? undefined : Number(v.replace(',', '.'))

/** Remove chaves com undefined (para PATCH só com o que mudou). */
export function compact<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>
}
