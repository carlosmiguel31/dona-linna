/** Limites do catálogo (sem dependências: podem ir ao navegador). */
export const LIMITS = {
  priceCentsMax: 100_000_000, // R$ 1.000.000,00 — teto de sanidade contra erros de digitação
  weightG: { min: 1, max: 30_000 },
  dimensionMm: { min: 1, max: 1_000 },
  pageSize: { default: 12, max: 48 },
  pageMax: 1_000,
  searchMaxLength: 80,
  colorMaxLength: 60,
  relatedMax: 4,
} as const
