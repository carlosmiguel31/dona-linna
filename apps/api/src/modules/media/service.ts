import type { FastifyBaseLogger, FastifyInstance } from 'fastify'
import type { PrismaClient } from '../../generated/prisma/client.js'
import { STORAGE_KEY_PATTERN, type StorageDriver } from './storage.js'

/** Quantos registros ainda usam o objeto (fotos de bolsas, capas de coleções e banners). */
export async function countReferences(prisma: PrismaClient, key: string): Promise<number> {
  const [images, covers, banners] = await Promise.all([
    prisma.productImage.count({ where: { storageKey: key } }),
    prisma.collection.count({ where: { coverImageKey: key } }),
    prisma.banner.count({ where: { OR: [{ desktopImageKey: key }, { mobileImageKey: key }] } }),
  ])
  return images + covers + banners
}

/**
 * Remove o objeto do armazenamento SOMENTE se nenhum registro o usa mais.
 * Chamado depois que a transação do banco foi confirmada. Falha ao apagar não
 * desfaz a operação: o objeto vira órfão e é registrado no log para limpeza.
 */
export async function deleteObjectIfUnreferenced(
  prisma: PrismaClient,
  storage: StorageDriver,
  key: string,
  log: FastifyBaseLogger,
): Promise<'deleted' | 'kept' | 'orphaned'> {
  if ((await countReferences(prisma, key)) > 0) return 'kept'
  try {
    await storage.delete(key)
    return 'deleted'
  } catch (err) {
    log.error(
      { err: (err as Error).message, key },
      'objeto órfão no armazenamento (remover depois)',
    )
    return 'orphaned'
  }
}

/**
 * Serve as imagens do armazenamento LOCAL (desenvolvimento). Em produção (R2),
 * as imagens são servidas pelo domínio público do bucket, não pela API.
 */
export async function localMediaRoutes(app: FastifyInstance, opts: { storage: StorageDriver }) {
  app.get('/media/:prefix/:file', { config: { rateLimit: false } }, async (request, reply) => {
    const { prefix, file } = request.params as { prefix: string; file: string }
    const key = `${prefix}/${file}`
    if (!STORAGE_KEY_PATTERN.test(key)) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Imagem não encontrada', requestId: request.id },
      })
    }
    const body = await opts.storage.get(key)
    if (!body)
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Imagem não encontrada', requestId: request.id },
      })
    return (
      reply
        .header('content-type', 'image/webp')
        .header('cache-control', 'public, max-age=31536000, immutable')
        .header('x-content-type-options', 'nosniff')
        .header('content-security-policy', "default-src 'none'")
        // A loja (outra porta/origem) precisa exibir a imagem.
        .header('cross-origin-resource-policy', 'cross-origin')
        .send(body)
    )
  })
}
