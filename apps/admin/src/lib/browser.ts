/**
 * Navegação de página inteira (separada para os testes poderem observá-la).
 * Usada para ir à tela de autorização do Melhor Envio: redirecionamento real do navegador,
 * nunca AJAX.
 */
export const browser = {
  assign(url: string) {
    window.location.assign(url)
  },
  /** Remove a query de retorno (?melhorEnvio=…) sem recarregar nem mexer na rota (hash). */
  clearSearch() {
    const { pathname, hash } = window.location
    window.history.replaceState(window.history.state, '', `${pathname}${hash}`)
  },
}
