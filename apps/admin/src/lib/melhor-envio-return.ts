/**
 * Retorno da conexão com o Melhor Envio (?melhorEnvio=…): só quatro resultados genéricos.
 * Nunca transporta code, state ou tokens.
 */
export const RETURN_NOTICE = {
  connected: { tone: 'success', text: 'Melhor Envio conectado.' },
  denied: { tone: 'warning', text: 'A autorização foi cancelada no Melhor Envio.' },
  expired: {
    tone: 'warning',
    text: 'O pedido de conexão expirou. Clique em conectar e conclua em até 10 minutos.',
  },
  failed: {
    tone: 'danger',
    text: 'Não foi possível concluir a conexão com o Melhor Envio. Tente novamente.',
  },
} as const
export type ReturnResult = keyof typeof RETURN_NOTICE

/** Só os quatro resultados próprios (Object.hasOwn: nada herdado do protótipo). */
export function parseReturnResult(v: string | null): ReturnResult | null {
  return v !== null && Object.hasOwn(RETURN_NOTICE, v) ? (v as ReturnResult) : null
}
