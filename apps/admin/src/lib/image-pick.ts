/** Seleção local de imagens para envio (sem dependências de React). */
/** Arquivo escolhido e já conferido no navegador (a API confere de novo). */
export type PickedImage = { file: File; url: string; width: number; height: number }

/** Lê as dimensões reais; recusa o que o navegador não consegue abrir como imagem. */
export function readImage(file: File): Promise<PickedImage> {
  const url = URL.createObjectURL(file)
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ file, url, width: img.naturalWidth, height: img.naturalHeight })
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('O arquivo não é uma imagem válida ou está corrompido.'))
    }
    img.src = url
  })
}

/** Libera a prévia local (chamado ao trocar, cancelar ou depois do envio). */
export function releasePicked(p: PickedImage | null) {
  if (p) URL.revokeObjectURL(p.url)
}
