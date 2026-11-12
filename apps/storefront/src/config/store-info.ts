/**
 * Informações institucionais e de compra exibidas na loja.
 *
 * REGRA: nada aqui pode ser inventado. Cada item tem um status:
 *  - 'confirmed' — fato confirmado (lei, decisão aprovada em docs/DECISIONS.md)
 *  - 'planned'   — decidido, mas ainda não funciona no site (mostra "Em breve")
 *  - 'pending'   — depende de informação do proprietário (mostra "A confirmar")
 * Antes do lançamento, nenhum item pode estar 'pending' (checklist da Rodada 11 — Lançamento).
 */

export type InfoStatus = 'confirmed' | 'planned' | 'pending'

export type InfoItem = {
  title: string
  description: string
  status: InfoStatus
}

export const purchaseInfo: InfoItem[] = [
  {
    title: 'Pagamento pelo Mercado Pago',
    description: 'Pix e cartão de crédito em ambiente seguro do Mercado Pago.',
    status: 'planned',
  },
  {
    title: 'Frete calculado pelo CEP',
    description: 'Opções de entrega e prazos calculados na finalização da compra.',
    status: 'planned',
  },
  {
    title: 'Direito de arrependimento',
    description: 'Até 7 dias após o recebimento, conforme o Código de Defesa do Consumidor.',
    status: 'confirmed',
  },
  {
    title: 'Atendimento',
    description: 'Canal oficial de atendimento a ser informado pela loja.',
    status: 'pending',
  },
]

/** Dados obrigatórios pelo Decreto 7.962/2013 — aguardando o proprietário. */
export const companyInfo = {
  status: 'pending' as InfoStatus,
  legalName: null as string | null,
  cnpj: null as string | null,
  address: null as string | null,
  email: null as string | null,
}

/** Texto institucional da marca: deve ser fornecido pela Dona Linna. */
export const brandStory = {
  status: 'pending' as InfoStatus,
  text: null as string | null,
}

export const STATUS_LABEL: Record<Exclude<InfoStatus, 'confirmed'>, string> = {
  planned: 'Em breve',
  pending: 'A confirmar',
}
