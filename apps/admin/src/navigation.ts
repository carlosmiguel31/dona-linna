export type NavItem = {
  id: string
  label: string
  /** Rodada em que o módulo será entregue. Itens com `round` ficam desabilitados. */
  round?: string
}

/**
 * Estrutura de navegação planejada (PRODUCT_REQUIREMENTS.md §2).
 * Nenhum módulo de escrita está disponível: todos exigem autenticação (Rodada 01.B).
 */
export const ADMIN_NAV: { section: string; items: NavItem[] }[] = [
  {
    section: 'Geral',
    items: [
      { id: 'inicio', label: 'Início' },
      { id: 'painel', label: 'Indicadores', round: '07' },
    ],
  },
  {
    section: 'Catálogo',
    items: [
      { id: 'produtos', label: 'Bolsas', round: '01.B' },
      { id: 'colecoes', label: 'Coleções', round: '01.B' },
      { id: 'estoque', label: 'Estoque', round: '01.B' },
    ],
  },
  {
    section: 'Vendas',
    items: [
      { id: 'pedidos', label: 'Pedidos', round: '03' },
      { id: 'clientes', label: 'Clientes', round: '07' },
      { id: 'cupons', label: 'Cupons', round: '07' },
    ],
  },
  {
    section: 'Loja',
    items: [
      { id: 'frete', label: 'Frete', round: '04' },
      { id: 'banners', label: 'Banners', round: '07' },
      { id: 'configuracoes', label: 'Configurações', round: '07' },
      { id: 'auditoria', label: 'Auditoria', round: '01.B' },
    ],
  },
]
