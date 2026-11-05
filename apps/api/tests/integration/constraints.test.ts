import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createCollection, createProduct, createVariant } from './factories.js'
import { openTestDb, resetData } from './test-db.js'

/**
 * O banco é a última linha de defesa: estas regras valem mesmo se alguém
 * escrever direto no PostgreSQL, sem passar pela API ou pelo Zod.
 */
const db = openTestDb()
const prisma = db.prisma

beforeEach(() => resetData(db))
afterAll(() => db.close())

const variantData = (productId: string, sku: string) => ({
  productId,
  sku,
  color: 'Preto',
  weightG: 400,
  heightMm: 200,
  widthMm: 100,
  lengthMm: 300,
})

describe('unicidade', () => {
  it('rejeita slug duplicado', async () => {
    await createProduct(prisma, { slug: 'bolsa-unica' })
    await expect(createProduct(prisma, { slug: 'bolsa-unica' })).rejects.toMatchObject({
      code: 'P2002',
    })
  })

  it('rejeita SKU duplicado, mesmo em produtos diferentes', async () => {
    const a = await createProduct(prisma)
    const b = await createProduct(prisma)
    await createVariant(prisma, a.id, { sku: 'DL-SKU-1' })
    await expect(createVariant(prisma, b.id, { sku: 'DL-SKU-1' })).rejects.toMatchObject({
      code: 'P2002',
    })
  })

  it('rejeita slug de coleção duplicado', async () => {
    await createCollection(prisma, { slug: 'verao' })
    await expect(createCollection(prisma, { slug: 'verao' })).rejects.toMatchObject({
      code: 'P2002',
    })
  })
})

describe('preços e formatos', () => {
  it.each([
    ['preço zero', { priceCents: 0 }, /products_price_positive_chk/],
    ['preço negativo', { priceCents: -500 }, /products_price_positive_chk/],
    [
      'preço "de" menor que o preço',
      { priceCents: 20000, compareAtPriceCents: 15000 },
      /products_compare_at_gt_price_chk/,
    ],
    ['slug fora do padrão', { slug: 'Bolsa Com Espaço' }, /products_slug_format_chk/],
  ])('rejeita %s', async (_label, opts, constraint) => {
    await expect(createProduct(prisma, opts)).rejects.toThrow(constraint)
  })

  it('rejeita produto publicado sem data de publicação', async () => {
    await expect(
      prisma.product.create({
        data: { slug: 'sem-data', name: 'X', description: 'Y', priceCents: 100, status: 'active' },
      }),
    ).rejects.toThrow(/products_active_requires_published_at_chk/)
  })

  it('só aceita o tipo de produto "bolsa"', async () => {
    await expect(
      prisma.$executeRaw`INSERT INTO products (id, slug, name, description, price_cents, product_type, updated_at)
        VALUES (gen_random_uuid(), 'carteira-x', 'Carteira', 'x', 100, 'carteira', now())`,
    ).rejects.toThrow(/ProductType|invalid input value for enum/)
  })

  it('rejeita preço próprio de variação inválido e SKU fora do padrão', async () => {
    const p = await createProduct(prisma)
    await expect(createVariant(prisma, p.id, { priceCents: 0 })).rejects.toThrow(
      /product_variants_price_positive_chk/,
    )
    await expect(createVariant(prisma, p.id, { sku: 'sku minúsculo' })).rejects.toThrow(
      /product_variants_sku_format_chk/,
    )
  })
})

describe('peso e dimensões (frete)', () => {
  it.each([
    ['peso zero', { weightG: 0 }, /product_variants_weight_range_chk/],
    ['peso acima de 30 kg', { weightG: 30001 }, /product_variants_weight_range_chk/],
    ['altura zero', { heightMm: 0 }, /product_variants_height_range_chk/],
    ['largura negativa', { widthMm: -1 }, /product_variants_width_range_chk/],
    ['comprimento acima de 1 m', { lengthMm: 1001 }, /product_variants_length_range_chk/],
  ])('rejeita %s', async (_label, patch, constraint) => {
    const p = await createProduct(prisma)
    await expect(
      prisma.productVariant.create({ data: { ...variantData(p.id, 'DIM-1'), ...patch } }),
    ).rejects.toThrow(constraint)
  })
})

describe('estoque', () => {
  it('rejeita estoque físico negativo', async () => {
    const p = await createProduct(prisma)
    const v = await createVariant(prisma, p.id)
    await expect(
      prisma.inventory.create({ data: { variantId: v.id, onHand: -1 } }),
    ).rejects.toThrow(/inventory_on_hand_non_negative_chk/)
  })

  it('rejeita reservado maior que o físico', async () => {
    const p = await createProduct(prisma)
    const v = await createVariant(prisma, p.id)
    await expect(
      prisma.inventory.create({ data: { variantId: v.id, onHand: 2, reserved: 3 } }),
    ).rejects.toThrow(/inventory_reserved_le_on_hand_chk/)
  })

  it('histórico de movimentações é imutável', async () => {
    const p = await createProduct(prisma)
    const v = await createVariant(prisma, p.id, { stock: 3 })
    const [mov] = await prisma.inventoryMovement.findMany({ where: { variantId: v.id } })
    await expect(
      prisma.inventoryMovement.update({ where: { id: mov!.id }, data: { reason: 'alterado' } }),
    ).rejects.toThrow(/somente inserção/)
    await expect(prisma.inventoryMovement.delete({ where: { id: mov!.id } })).rejects.toThrow(
      /somente inserção/,
    )
  })

  it('rejeita movimentação com quantidade zero', async () => {
    const p = await createProduct(prisma)
    const v = await createVariant(prisma, p.id)
    await expect(
      prisma.inventoryMovement.create({
        data: {
          variantId: v.id,
          type: 'adjustment',
          quantityDelta: 0,
          onHandAfter: 0,
          reason: 'x',
          source: 'admin',
        },
      }),
    ).rejects.toThrow(/inventory_movements_delta_non_zero_chk/)
  })
})

describe('integridade referencial', () => {
  it('não permite excluir produto que tem variações', async () => {
    const p = await createProduct(prisma)
    await createVariant(prisma, p.id)
    await expect(prisma.product.delete({ where: { id: p.id } })).rejects.toThrow()
    expect(await prisma.product.count()).toBe(1)
  })

  it('não permite variação de produto inexistente', async () => {
    await expect(
      prisma.productVariant.create({
        data: variantData('00000000-0000-7000-8000-000000000000', 'ORFA-1'),
      }),
    ).rejects.toThrow()
  })

  it('imagem de variação precisa ser do mesmo produto', async () => {
    const a = await createProduct(prisma)
    const b = await createProduct(prisma)
    const vb = await createVariant(prisma, b.id)
    await expect(
      prisma.$executeRaw`INSERT INTO product_images (id, product_id, variant_id, storage_key, alt)
        VALUES (gen_random_uuid(), ${a.id}::uuid, ${vb.id}::uuid, 'products/00000000-0000-4000-8000-00000000000c.webp', 'alt')`,
    ).rejects.toThrow(/foreign key|product_images_variant_id_product_id_fkey/)
  })

  it('permite no máximo uma imagem principal por produto', async () => {
    const p = await createProduct(prisma)
    await prisma.productImage.create({
      data: {
        productId: p.id,
        storageKey: 'products/00000000-0000-4000-8000-00000000000a.webp',
        alt: 'Foto A',
        isPrimary: true,
      },
    })
    await expect(
      prisma.productImage.create({
        data: {
          productId: p.id,
          storageKey: 'products/00000000-0000-4000-8000-00000000000b.webp',
          alt: 'Foto B',
          isPrimary: true,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' })
  })
})
