import type { Permission } from '@dona-linna/shared'

export type NavItem = {
  id: string
  label: string
  /** Permissão exigida (a API também verifica — isto só organiza a navegação). */
  permission?: Permission
  /** Rodada de entrega. Itens com `round` ficam desabilitados. */
  round?: string
}

/**
 * Estrutura do painel (PRODUCT_REQUIREMENTS.md §2). Itens sem permissão do papel
 * atual não aparecem; acesso direto pela URL mostra "acesso negado".
 */
export const ADMIN_NAV: { section: string; items: NavItem[] }[] = [
  {
    section: 'Geral',
    items: [
      { id: 'inicio', label: 'Início' },
      { id: 'painel', label: 'Indicadores', permission: 'reports:read', round: '09' },
    ],
  },
  {
    section: 'Catálogo',
    items: [
      { id: 'produtos', label: 'Bolsas', permission: 'catalog:read' },
      { id: 'colecoes', label: 'Coleções', permission: 'catalog:read' },
      { id: 'estoque', label: 'Estoque', permission: 'inventory:read' },
    ],
  },
  {
    section: 'Vendas',
    items: [
      { id: 'pedidos', label: 'Pedidos', permission: 'orders:read', round: '06' },
      { id: 'clientes', label: 'Clientes', permission: 'customers:read', round: '09' },
    ],
  },
  {
    section: 'Marketing',
    items: [
      { id: 'banners', label: 'Banners', permission: 'marketing:read' },
      { id: 'campanhas', label: 'Campanhas', permission: 'marketing:read' },
      { id: 'cupons', label: 'Cupons', permission: 'marketing:read' },
    ],
  },
  {
    section: 'Loja',
    items: [
      { id: 'administradores', label: 'Administradores', permission: 'admins:manage' },
      // Estado e conexão do frete: Configurações → Frete (Rodadas 05/05.1). Operação (etiquetas,
      // rastreio): Rodada 08.
      { id: 'frete', label: 'Frete', permission: 'settings:write', round: '08' },
      { id: 'configuracoes', label: 'Configurações', permission: 'settings:read' },
      { id: 'paginas', label: 'Páginas institucionais', permission: 'settings:read' },
      { id: 'auditoria', label: 'Auditoria', permission: 'audit:read', round: '09' },
    ],
  },
]

export function findNavItem(id: string): NavItem | undefined {
  return ADMIN_NAV.flatMap((s) => s.items).find((i) => i.id === id)
}
