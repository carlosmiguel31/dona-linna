import type { AdminImage, AdminProductDetail } from '@dona-linna/shared'
import { useEffect, useId, useRef, useState } from 'react'
import { useConfirm, useNotice } from '../../components/overlay-hooks'
import { Badge, Button, Card, EmptyState, Field, Input, Select } from '../../components/ui'
import { request } from '../../lib/api'
import { UPLOAD_RULES, precheck } from '../../lib/upload'
import { errorMessage } from '../../lib/useLoad'

type Pending = {
  key: string
  file: File
  preview: string
  alt: string
  variantId: string
  error?: string
}

/** Envio múltiplo com pré-visualização, texto alternativo e cor; ordenar, principal e remover. */
export function ImagesManager({
  product,
  onChange,
  canWrite,
}: {
  product: AdminProductDetail
  onChange: (p: AdminProductDetail) => void
  canWrite: boolean
}) {
  const [pending, setPending] = useState<Pending[]>([])
  const [uploading, setUploading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const notice = useNotice()
  const { confirm, element: confirmEl } = useConfirm()
  const images = product.images

  // Libera as URLs temporárias das pré-visualizações.
  const previews = useRef(new Set<string>())
  useEffect(() => {
    const set = previews.current
    return () => set.forEach((u) => URL.revokeObjectURL(u))
  }, [])
  const drop = (p: Pending) => {
    URL.revokeObjectURL(p.preview)
    previews.current.delete(p.preview)
  }

  function addFiles(files: FileList | null) {
    if (!files) return
    const next: Pending[] = []
    for (const file of Array.from(files)) {
      const preview = URL.createObjectURL(file)
      previews.current.add(preview)
      const error = precheck(file)
      next.push({
        key: `${file.name}-${file.size}-${Math.random()}`,
        file,
        preview,
        alt: `${product.name}`,
        variantId: '',
        ...(error ? { error } : {}),
      })
    }
    setPending((p) => [...p, ...next])
    if (inputRef.current) inputRef.current.value = ''
  }

  async function uploadAll() {
    setUploading(true)
    let latest = product
    let ok = 0
    const failed: Pending[] = []
    for (const p of pending) {
      if (p.error || !p.alt.trim()) {
        failed.push({ ...p, error: p.error ?? 'Descreva a foto antes de enviar.' })
        continue
      }
      const form = new FormData()
      form.append('alt', p.alt.trim()) // campos ANTES do arquivo
      if (p.variantId) form.append('variantId', p.variantId)
      form.append('file', p.file, p.file.name)
      try {
        const r = await request<{ data: AdminImage }>(
          'POST',
          `/v1/admin/products/${product.id}/images`,
          form,
        )
        latest = { ...latest, images: [...latest.images, r.data] }
        ok++
        drop(p)
      } catch (err) {
        failed.push({ ...p, error: errorMessage(err) })
      }
    }
    setPending(failed)
    if (ok > 0) {
      const fresh = await request<{ data: AdminProductDetail }>(
        'GET',
        `/v1/admin/products/${product.id}`,
      ).catch(() => null)
      onChange(fresh?.data ?? latest)
    }
    notice.show(
      failed.length ? 'danger' : 'success',
      failed.length
        ? `${ok} foto(s) enviada(s); ${failed.length} com problema.`
        : `${ok} foto(s) enviada(s).`,
    )
    setUploading(false)
  }

  async function act(fn: () => Promise<{ data: AdminProductDetail }>, success: string) {
    try {
      const r = await fn()
      onChange(r.data)
      notice.show('success', success)
    } catch (err) {
      notice.show('danger', errorMessage(err))
    }
  }

  function move(index: number, delta: number) {
    const ids = images.map((i) => i.id)
    const [item] = ids.splice(index, 1)
    ids.splice(index + delta, 0, item!)
    void act(
      () => request('PUT', `/v1/admin/products/${product.id}/images/order`, { imageIds: ids }),
      'Ordem atualizada.',
    )
  }

  const variantName = (id: string | null) => {
    const v = product.variants.find((x) => x.id === id)
    return v ? v.color : 'Todas as cores'
  }

  return (
    <Card title={`Fotos (${images.length})`}>
      {confirmEl}
      <div className="flex flex-col gap-4">
        {notice.element}
        {images.length === 0 ? (
          <EmptyState
            title="Nenhuma foto ainda"
            description="Sem foto, a loja mostra “Foto em breve”. A primeira foto enviada vira a principal."
          />
        ) : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {images.map((img, i) => (
              <ImageTile
                key={img.id}
                img={img}
                index={i}
                total={images.length}
                variants={product.variants}
                variantLabel={variantName(img.variantId)}
                canWrite={canWrite}
                onMove={move}
                onPrimary={() =>
                  act(
                    () =>
                      request('POST', `/v1/admin/products/${product.id}/images/${img.id}/primary`),
                    'Foto principal definida.',
                  )
                }
                onUpdate={async (patch) => {
                  try {
                    await request(
                      'PATCH',
                      `/v1/admin/products/${product.id}/images/${img.id}`,
                      patch,
                    )
                    onChange({
                      ...product,
                      images: images.map((x) => (x.id === img.id ? { ...x, ...patch } : x)),
                    })
                    notice.show('success', 'Foto atualizada.')
                  } catch (err) {
                    notice.show('danger', errorMessage(err))
                  }
                }}
                onDelete={() =>
                  confirm({
                    title: 'Remover foto',
                    message: (
                      <div className="flex items-center gap-3">
                        {img.url && (
                          <img
                            src={img.url}
                            alt=""
                            className="size-16 rounded-control object-cover"
                          />
                        )}
                        <p>A foto será removida desta bolsa. Esta ação não pode ser desfeita.</p>
                      </div>
                    ),
                    confirmLabel: 'Remover',
                    tone: 'danger',
                    action: async () => {
                      const r = await request<{ data: AdminProductDetail }>(
                        'DELETE',
                        `/v1/admin/products/${product.id}/images/${img.id}`,
                      )
                      onChange(r.data)
                      notice.show('success', 'Foto removida.')
                    },
                  })
                }
              />
            ))}
          </ul>
        )}

        {canWrite && (
          <div className="flex flex-col gap-3 rounded-card border border-dashed border-line p-4">
            <label htmlFor={inputId} className="text-sm font-medium text-ink">
              Adicionar fotos
            </label>
            <p className="text-xs text-muted">
              JPG, PNG, WebP ou AVIF · até 10 MB · mínimo 400 px no menor lado. As fotos são
              otimizadas automaticamente (sem metadados de câmera).
            </p>
            <input
              ref={inputRef}
              id={inputId}
              type="file"
              multiple
              accept={UPLOAD_RULES.accept}
              disabled={uploading}
              onChange={(e) => addFiles(e.target.files)}
              className="text-sm file:mr-3 file:min-h-10 file:rounded-control file:border file:border-line file:bg-white file:px-4 file:text-sm file:text-ink"
            />
            {pending.length > 0 && (
              <>
                <ul className="flex flex-col gap-3">
                  {pending.map((p) => (
                    <li
                      key={p.key}
                      className="flex flex-col gap-3 rounded-control bg-cream p-3 sm:flex-row sm:items-start"
                    >
                      <img
                        src={p.preview}
                        alt="Pré-visualização"
                        className="size-24 shrink-0 rounded-control object-cover"
                      />
                      <div className="grid flex-1 gap-3 sm:grid-cols-2">
                        <Field
                          id={`alt-${p.key}`}
                          label="Descrição da foto (texto alternativo) *"
                          hint="Ex.: Bolsa Gisa caramelo, vista frontal"
                          {...(p.error ? { error: p.error } : {})}
                        >
                          <Input
                            id={`alt-${p.key}`}
                            value={p.alt}
                            maxLength={250}
                            onChange={(e) =>
                              setPending((all) =>
                                all.map((x) =>
                                  x.key === p.key ? { ...x, alt: e.target.value } : x,
                                ),
                              )
                            }
                          />
                        </Field>
                        <Field id={`var-${p.key}`} label="Cor da foto">
                          <Select
                            id={`var-${p.key}`}
                            value={p.variantId}
                            onChange={(e) =>
                              setPending((all) =>
                                all.map((x) =>
                                  x.key === p.key ? { ...x, variantId: e.target.value } : x,
                                ),
                              )
                            }
                          >
                            <option value="">Todas as cores</option>
                            {product.variants.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.color}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <p className="text-xs text-muted sm:col-span-2">
                          {p.file.name} · {(p.file.size / 1024 / 1024).toFixed(1)} MB
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        disabled={uploading}
                        onClick={() => {
                          drop(p)
                          setPending((all) => all.filter((x) => x.key !== p.key))
                        }}
                      >
                        Descartar
                      </Button>
                    </li>
                  ))}
                </ul>
                <div>
                  <Button onClick={uploadAll} disabled={uploading}>
                    {uploading ? 'Enviando…' : `Enviar ${pending.length} foto(s)`}
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

function ImageTile({
  img,
  index,
  total,
  variants,
  variantLabel,
  canWrite,
  onMove,
  onPrimary,
  onUpdate,
  onDelete,
}: {
  img: AdminImage
  index: number
  total: number
  variants: AdminProductDetail['variants']
  variantLabel: string
  canWrite: boolean
  onMove: (index: number, delta: number) => void
  onPrimary: () => void
  onUpdate: (patch: { alt?: string; variantId?: string | null }) => void
  onDelete: () => void
}) {
  const [alt, setAlt] = useState(img.alt)
  return (
    <li className="flex flex-col gap-2 rounded-card border border-line bg-white p-2">
      <div className="relative">
        {img.url ? (
          <img
            src={img.url}
            alt={img.alt}
            className="aspect-[3/4] w-full rounded-control bg-rose-mist object-cover"
          />
        ) : (
          <div className="flex aspect-[3/4] items-center justify-center rounded-control bg-rose-mist text-xs text-muted">
            sem URL pública
          </div>
        )}
        {img.isPrimary && (
          <span className="absolute left-2 top-2">
            <Badge tone="brand">Principal</Badge>
          </span>
        )}
      </div>
      <p className="text-xs text-muted">
        {variantLabel}
        {img.width && img.height ? ` · ${img.width}×${img.height}` : ''}
      </p>
      {canWrite ? (
        <>
          <label className="sr-only" htmlFor={`alt-${img.id}`}>
            Texto alternativo
          </label>
          <Input
            id={`alt-${img.id}`}
            value={alt}
            maxLength={250}
            onChange={(e) => setAlt(e.target.value)}
            onBlur={() => alt.trim() && alt !== img.alt && onUpdate({ alt: alt.trim() })}
          />
          <label className="sr-only" htmlFor={`v-${img.id}`}>
            Cor da foto
          </label>
          <Select
            id={`v-${img.id}`}
            value={img.variantId ?? ''}
            onChange={(e) => onUpdate({ variantId: e.target.value || null })}
          >
            <option value="">Todas as cores</option>
            {variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.color}
              </option>
            ))}
          </Select>
          <div className="flex flex-wrap gap-1">
            <Button
              variant="ghost"
              disabled={index === 0}
              onClick={() => onMove(index, -1)}
              aria-label="Mover para a esquerda"
            >
              ←
            </Button>
            <Button
              variant="ghost"
              disabled={index === total - 1}
              onClick={() => onMove(index, 1)}
              aria-label="Mover para a direita"
            >
              →
            </Button>
            {!img.isPrimary && (
              <Button variant="ghost" onClick={onPrimary}>
                Principal
              </Button>
            )}
            <Button variant="ghost" className="text-danger" onClick={onDelete}>
              Remover
            </Button>
          </div>
        </>
      ) : (
        <p className="text-xs text-ink">{img.alt}</p>
      )}
    </li>
  )
}
