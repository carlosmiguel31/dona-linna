/** Mesmos limites da API (a API valida de novo: assinatura real, dimensões, tamanho). */
export const UPLOAD_RULES = {
  maxBytes: 10 * 1024 * 1024,
  accept: 'image/jpeg,image/png,image/webp,image/avif',
  extensions: ['jpg', 'jpeg', 'png', 'webp', 'avif'],
}

export function precheck(file: File): string | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (!UPLOAD_RULES.extensions.includes(ext))
    return 'Formato não aceito. Use JPG, PNG, WebP ou AVIF.'
  if (file.size > UPLOAD_RULES.maxBytes) return 'Arquivo maior que 10 MB.'
  if (file.size === 0) return 'Arquivo vazio.'
  return null
}
