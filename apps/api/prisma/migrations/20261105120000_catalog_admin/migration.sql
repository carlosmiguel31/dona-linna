-- Rodada 01.C — gestão administrativa do catálogo (somente alterações aditivas)
-- Parte 1: gerada pelo schema engine do Prisma 7.10.1 (commit d1b3f377) a partir de schema.prisma.

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AdminAuditEvent" ADD VALUE 'product_created';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'product_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'product_status_changed';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'variant_created';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'variant_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'image_uploaded';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'image_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'image_deleted';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'images_reordered';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'collection_created';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'collection_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'collection_status_changed';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'collection_products_changed';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'collections_reordered';
ALTER TYPE "AdminAuditEvent" ADD VALUE 'inventory_movement_recorded';

-- AlterEnum
ALTER TYPE "CollectionStatus" ADD VALUE 'archived';

-- AlterTable
ALTER TABLE "collections" ADD COLUMN     "cover_image_alt" VARCHAR(250),
ADD COLUMN     "cover_image_key" VARCHAR(255);

-- AlterTable
ALTER TABLE "inventory_movements" ADD COLUMN     "idempotency_key" VARCHAR(80);

-- AlterTable
ALTER TABLE "product_images" ADD COLUMN     "byte_size" INTEGER,
ADD COLUMN     "mime_type" VARCHAR(40);

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "short_description" VARCHAR(300);

-- CreateIndex
CREATE UNIQUE INDEX "inventory_movements_idempotency_key_key" ON "inventory_movements"("idempotency_key");

-- =====================================================================
-- Parte 2: restrições que o schema Prisma não descreve (todas aditivas).
-- =====================================================================

ALTER TABLE "products"
  ADD CONSTRAINT "products_short_description_not_blank_chk"
  CHECK ("short_description" IS NULL OR btrim("short_description") <> '');

-- Chaves de imagem geradas pela API: prefixo fixo + UUID + .webp (sem caminho
-- vindo do usuário → sem path traversal). NOT VALID: vale para linhas novas e
-- alteradas, sem reprocessar registros antigos.
ALTER TABLE "product_images"
  ADD CONSTRAINT "product_images_storage_key_format_chk"
  CHECK ("storage_key" ~ '^products/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$') NOT VALID,
  ADD CONSTRAINT "product_images_file_meta_chk"
  CHECK (("byte_size" IS NULL OR "byte_size" > 0) AND ("mime_type" IS NULL OR "mime_type" = 'image/webp'));

ALTER TABLE "collections"
  ADD CONSTRAINT "collections_cover_key_format_chk"
  CHECK ("cover_image_key" IS NULL OR "cover_image_key" ~ '^collections/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'),
  ADD CONSTRAINT "collections_cover_alt_consistent_chk"
  CHECK (("cover_image_key" IS NULL) = ("cover_image_alt" IS NULL) AND ("cover_image_alt" IS NULL OR btrim("cover_image_alt") <> ''));

ALTER TABLE "inventory_movements"
  ADD CONSTRAINT "inventory_movements_idempotency_key_format_chk"
  CHECK ("idempotency_key" IS NULL OR "idempotency_key" ~ '^[A-Za-z0-9_-]{16,80}$');

-- Identificação da variação: a mesma cor+modelo não se repete dentro da bolsa
-- (sem diferenciar maiúsculas; modelo vazio conta como um valor).
CREATE UNIQUE INDEX "product_variants_identity_idx"
  ON "product_variants" ("product_id", lower("color"), lower(coalesce("model", '')));
