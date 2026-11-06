import sharp, { type Metadata } from 'sharp'
import { AppError } from '../../lib/app-error.js'

/**
 * Validação e processamento de fotos enviadas pelo painel.
 *  1. extensão permitida (.jpg .jpeg .png .webp .avif)
 *  2. ASSINATURA REAL do arquivo (bytes iniciais) — o Content-Type do navegador é ignorado
 *  3. extensão e assinatura precisam concordar
 *  4. decodificação pelo sharp com limite de pixels (proteção contra "bombas")
 *  5. dimensões mínimas e máximas; imagens animadas recusadas
 *  6. saída SEMPRE regenerada: orientação aplicada, metadados (EXIF/GPS) removidos,
 *     redimensionada para no máximo 1600 px e convertida para WebP
 */

export const IMAGE_LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  minSide: 400,
  maxSide: 10_000,
  maxInputPixels: 50_000_000,
  outputMaxSide: 1600,
  webpQuality: 82,
} as const

type Detected = 'jpeg' | 'png' | 'webp' | 'avif'

const EXTENSIONS: Record<string, Detected> = {
  jpg: 'jpeg',
  jpeg: 'jpeg',
  jfif: 'jpeg', // extensão usada pelo Windows para JPEG; o conteúdo é conferido pela assinatura
  png: 'png',
  webp: 'webp',
  avif: 'avif',
}

export function detectImageFormat(buf: Buffer): Detected | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg'
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'png'
  if (
    buf.length >= 12 &&
    buf.toString('latin1', 0, 4) === 'RIFF' &&
    buf.toString('latin1', 8, 12) === 'WEBP'
  )
    return 'webp'
  if (buf.length >= 12 && buf.toString('latin1', 4, 8) === 'ftyp') {
    const brand = buf.toString('latin1', 8, 12)
    if (brand === 'avif' || brand === 'avis') return 'avif'
  }
  return null
}

const invalid = (message: string) => new AppError(400, 'VALIDATION_ERROR', message)

export type ProcessedImage = {
  body: Buffer
  width: number
  height: number
  byteSize: number
  mimeType: 'image/webp'
}

export async function processUploadedImage(
  filename: string,
  input: Buffer,
  /** Maior lado da saída. Banners de desktop usam 2400 (largura total em telas densas). */
  opts: { outputMaxSide?: number } = {},
): Promise<ProcessedImage> {
  const outputMaxSide = opts.outputMaxSide ?? IMAGE_LIMITS.outputMaxSide
  const ext = filename.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''
  const expected = EXTENSIONS[ext]
  if (!expected) throw invalid('Formato não permitido. Envie JPG, PNG, WebP ou AVIF.')
  if (input.length === 0) throw invalid('Arquivo vazio.')
  if (input.length > IMAGE_LIMITS.maxBytes) throw invalid('Arquivo maior que 10 MB.')

  const detected = detectImageFormat(input)
  if (!detected) throw invalid('O arquivo não é uma imagem válida.')
  if (detected !== expected) throw invalid('O conteúdo do arquivo não corresponde à extensão.')

  let meta: Metadata
  try {
    meta = await sharp(input, {
      limitInputPixels: IMAGE_LIMITS.maxInputPixels,
      failOn: 'error',
    }).metadata()
  } catch {
    throw invalid('Imagem corrompida ou grande demais para processar.')
  }
  const sharpFormat = meta.format === 'heif' ? 'avif' : meta.format
  if (sharpFormat !== detected) throw invalid('O conteúdo do arquivo não corresponde à extensão.')
  if ((meta.pages ?? 1) > 1) throw invalid('Imagens animadas não são aceitas.')
  const w = meta.autoOrient?.width ?? meta.width
  const h = meta.autoOrient?.height ?? meta.height
  if (!w || !h) throw invalid('Não foi possível ler as dimensões da imagem.')
  if (Math.min(w, h) < IMAGE_LIMITS.minSide) {
    throw invalid(
      `Imagem pequena demais: o menor lado precisa ter ao menos ${IMAGE_LIMITS.minSide} px.`,
    )
  }
  if (Math.max(w, h) > IMAGE_LIMITS.maxSide)
    throw invalid(`Imagem grande demais: máximo de ${IMAGE_LIMITS.maxSide} px por lado.`)

  try {
    const { data, info } = await sharp(input, {
      limitInputPixels: IMAGE_LIMITS.maxInputPixels,
      failOn: 'error',
    })
      .rotate() // aplica a orientação EXIF antes de descartar os metadados
      .resize({
        width: outputMaxSide,
        height: outputMaxSide,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: IMAGE_LIMITS.webpQuality })
      .toBuffer({ resolveWithObject: true })
    return {
      body: data,
      width: info.width,
      height: info.height,
      byteSize: data.length,
      mimeType: 'image/webp',
    }
  } catch {
    throw invalid('Não foi possível processar a imagem.')
  }
}
