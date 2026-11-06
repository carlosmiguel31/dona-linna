import { useId, useRef, useState, type DragEvent } from 'react'
import { readImage, releasePicked, type PickedImage } from '../lib/image-pick'
import { UPLOAD_RULES, precheck } from '../lib/upload'
import { Button } from './ui'

const kb = (n: number) =>
  n >= 1024 * 1024
    ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
    : `${Math.ceil(n / 1024)} KB`

/**
 * Seletor de imagem visível e acessível: botão "Selecionar imagem" (abre o seletor nativo),
 * arrastar e soltar, nome/tamanho/dimensões do arquivo e prévia real. O <input type=file>
 * fica no DOM (acessível por teclado pelo botão e pelo rótulo), mas não depende do estilo
 * nativo do navegador — que o reset do Tailwind deixava parecendo texto comum.
 */
export function ImageFilePicker({
  label,
  hint,
  minWidth,
  disabled = false,
  value,
  onChange,
}: {
  label: string
  hint: string
  /** Largura recomendada: abaixo disso, aviso (não bloqueia). */
  minWidth?: number
  disabled?: boolean
  value: PickedImage | null
  onChange: (picked: PickedImage | null, error: string | null) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const hintId = useId()
  const [dragging, setDragging] = useState(false)
  const [reading, setReading] = useState(false)

  async function take(file: File | undefined) {
    // Permite escolher o MESMO arquivo de novo depois de limpar/enviar.
    if (inputRef.current) inputRef.current.value = ''
    if (!file) return
    releasePicked(value)
    const invalid = precheck(file)
    if (invalid) return onChange(null, invalid)
    setReading(true)
    try {
      const picked = await readImage(file)
      if (Math.min(picked.width, picked.height) < UPLOAD_RULES.minSide) {
        URL.revokeObjectURL(picked.url)
        return onChange(
          null,
          `Imagem pequena demais (${picked.width}×${picked.height} px): o menor lado precisa ter ao menos ${UPLOAD_RULES.minSide} px.`,
        )
      }
      onChange(picked, null)
    } catch (err) {
      onChange(null, (err as Error).message)
    } finally {
      setReading(false)
    }
  }

  function drop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    if (!disabled) void take(e.dataTransfer.files?.[0])
  }

  return (
    <div
      className={`flex flex-col gap-3 rounded-card border border-dashed p-4 transition-colors ${dragging ? 'border-cocoa bg-rose-mist' : 'border-line bg-white'}`}
      onDragOver={(e) => {
        e.preventDefault()
        if (!disabled) setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
    >
      <label htmlFor={inputId} className="text-sm font-medium text-ink">
        {label}
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={UPLOAD_RULES.acceptAttr}
        aria-describedby={hintId}
        disabled={disabled}
        onChange={(e) => void take(e.target.files?.[0])}
        className="sr-only"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          disabled={disabled || reading}
          onClick={() => inputRef.current?.click()}
        >
          {value ? 'Escolher outra imagem' : 'Selecionar imagem'}
        </Button>
        <span className="text-sm text-muted" aria-live="polite">
          {reading
            ? 'Lendo arquivo…'
            : value
              ? `${value.file.name} · ${kb(value.file.size)} · ${value.width}×${value.height} px`
              : 'Nenhum arquivo selecionado. Você também pode arrastar a imagem até aqui.'}
        </span>
      </div>
      <p id={hintId} className="text-xs text-muted">
        {hint} JPG, PNG, WebP ou AVIF, até 10 MB.
      </p>
      {value && (
        <div className="flex flex-col gap-2">
          <img
            src={value.url}
            alt="Pré-visualização da imagem selecionada (ainda não enviada)"
            className="max-h-64 w-auto max-w-full self-start rounded-control border border-line object-contain"
          />
          {minWidth && value.width < minWidth && (
            <p className="text-xs text-warning">
              Largura de {value.width} px: abaixo dos {minWidth} px recomendados, a imagem pode
              ficar pouco nítida em telas grandes.
            </p>
          )}
          <div>
            <Button
              variant="ghost"
              disabled={disabled}
              onClick={() => {
                releasePicked(value)
                onChange(null, null)
              }}
            >
              Cancelar seleção
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
