import { z } from 'zod'

/** CEP brasileiro normalizado para 8 dígitos ("30130-010" → "30130010"). */
export const cepSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ''))
  .pipe(z.string().regex(/^\d{8}$/, 'CEP deve ter 8 dígitos'))
  .refine((v) => !/^(\d)\1{7}$/.test(v), 'CEP inválido')

export type Cep = z.infer<typeof cepSchema>

export function formatCep(cep: Cep): string {
  return `${cep.slice(0, 5)}-${cep.slice(5)}`
}
