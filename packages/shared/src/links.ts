/** Links de conteúdo comercial — sem dependências (podem ir ao navegador). */

const INTERNAL_PATH = /^\/([^/\\\s<>"][^\s<>"\\]*)?$/
const HTTPS_URL =
  /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?(\/[^\s<>"\\]*)?$/i

/** Destino de botão: caminho interno "/..." (não "//") ou https://domínio. Nada de javascript:, data:… */
export function isSafeHref(href: string): boolean {
  return href.length <= 500 && (INTERNAL_PATH.test(href) || HTTPS_URL.test(href))
}

export function isExternalHref(href: string): boolean {
  return href.startsWith('https://')
}
