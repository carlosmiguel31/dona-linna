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
      { id: 'painel', label: 'Indicadores', permission: 'reports:read', round: '07' },
    ],
  },
  {
    section: 'Catálogo',
    items: [
      { id: 'produtos', label: 'Bolsas', permission: 'catalog:read', round: '01.C' },
      { id: 'colecoes', label: 'Coleções', permission: 'catalog:read', round: '01.C' },
      { id: 'estoque', label: 'Estoque', permission: 'inventory:read', round: '01.C' },
    ],
  },
  {
    section: 'Vendas',
    items: [
      { id: 'pedidos', label: 'Pedidos', permission: 'orders:read', round: '03' },
      { id: 'clientes', label: 'Clientes', permission: 'customers:read', round: '07' },
      { id: 'cupons', label: 'Cupons', permission: 'catalog:write', round: '07' },
    ],
  },
  {
    section: 'Loja',
    items: [
      { id: 'administradores', label: 'Administradores', permission: 'admins:manage' },
      { id: 'frete', label: 'Frete', permission: 'settings:write', round: '04' },
      { id: 'banners', label: 'Banners', permission: 'catalog:write', round: '07' },
      { id: 'configuracoes', label: 'Configurações', permission: 'settings:write', round: '07' },
      { id: 'auditoria', label: 'Auditoria', permission: 'audit:read', round: '07' },
    ],
  },
]

export function findNavItem(id: string): NavItem | undefined {
  return ADMIN_NAV.flatMap((s) => s.items).find((i) => i.id === id)
}
