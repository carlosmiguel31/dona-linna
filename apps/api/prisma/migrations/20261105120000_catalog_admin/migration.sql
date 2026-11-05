-- Rodada 01.C — gestão administrativa do catálogo (somente alterações aditivas).
--
-- ATOMICIDADE (ver docs/MIGRATION_01C.md — testado no PostgreSQL 17.11):
--  * O `prisma migrate deploy` (schema engine nativo do Prisma 7.10.1) envia este arquivo
--    inteiro ao PostgreSQL numa única mensagem do protocolo simples. O PostgreSQL executa
--    todos os comandos de uma mensagem como UMA transação implícita: se qualquer comando
--    falhar, tudo é desfeito — inclusive os ALTER TYPE ... ADD VALUE (transacionais desde o
--    PostgreSQL 12).
--  * NÃO usamos BEGIN/COMMIT explícitos de propósito: com eles, uma falha deixaria a conexão
--    em "transação abortada" e o Prisma não conseguiria registrar a falha em _prisma_migrations.
--  * Defesa extra: a pré-verificação abaixo aborta ANTES de qualquer alteração se houver dados
--    incompatíveis, e todos os comandos são idempotentes (IF NOT EXISTS / DROP ... IF EXISTS),
--    então reaplicar após uma interrupção inesperada é seguro.
--  * Os novos valores de enum NÃO são usados neste arquivo (o PostgreSQL proíbe usar um valor
--    adicionado na mesma transação).

-- =====================================================================
-- Parte 0: pré-verificação (somente leitura; aborta sem alterar nada).
-- =====================================================================
DO $preflight$
DECLARE
  dup_groups integer;
  dup_list text;
  bad_keys integer;
BEGIN
  -- Variações repetidas (mesma bolsa, mesma cor e modelo, sem diferenciar maiúsculas):
  -- impediriam o índice único product_variants_identity_idx.
  SELECT count(*), string_agg(format('%s [%s]', g.product_slug, g.skus), '; ')
    INTO dup_groups, dup_list
    FROM (
      SELECT p.slug AS product_slug, string_agg(v.sku, ', ' ORDER BY v.sku) AS skus
        FROM product_variants v
        JOIN products p ON p.id = v.product_id
       GROUP BY v.product_id, p.slug, lower(v.color), lower(coalesce(v.model, ''))
      HAVING count(*) > 1
       ORDER BY p.slug
       LIMIT 20
    ) g;
  IF dup_groups > 0 THEN
    RAISE EXCEPTION 'Rodada 01.C: % grupo(s) de variações com a mesma cor e modelo na mesma bolsa: %', dup_groups, dup_list
      USING HINT = 'Nada foi alterado. Diferencie a cor ou o modelo dessas variações e aplique de novo (docs/MIGRATION_01C.md).';
  END IF;

  -- Chaves de imagem fora do formato gerado pela API (products/<uuid>.webp).
  SELECT count(*) INTO bad_keys
    FROM product_images
   WHERE storage_key !~ '^products/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$';
  IF bad_keys > 0 THEN
    RAISE EXCEPTION 'Rodada 01.C: % foto(s) com chave de armazenamento fora do formato products/<uuid>.webp', bad_keys
      USING HINT = 'Nada foi alterado. Veja docs/MIGRATION_01C.md (seção "Fotos antigas").';
  END IF;
END
$preflight$;

-- =====================================================================
-- Parte 1: equivalente ao gerado pelo schema engine do Prisma 7.10.1 (commit d1b3f377)
-- a partir de schema.prisma, em forma idempotente.
-- =====================================================================

-- AlterEnum
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'product_created';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'product_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'product_status_changed';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'variant_created';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'variant_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'image_uploaded';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'image_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'image_deleted';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'images_reordered';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'collection_created';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'collection_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'collection_status_changed';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'collection_products_changed';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'collections_reordered';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'inventory_movement_recorded';

-- AlterEnum
ALTER TYPE "CollectionStatus" ADD VALUE IF NOT EXISTS 'archived';

-- AlterTable
ALTER TABLE "collections" ADD COLUMN IF NOT EXISTS "cover_image_alt" VARCHAR(250),
ADD COLUMN IF NOT EXISTS "cover_image_key" VARCHAR(255);

-- AlterTable
ALTER TABLE "inventory_movements" ADD COLUMN IF NOT EXISTS "idempotency_key" VARCHAR(80);

-- AlterTable
ALTER TABLE "product_images" ADD COLUMN IF NOT EXISTS "byte_size" INTEGER,
ADD COLUMN IF NOT EXISTS "mime_type" VARCHAR(40);

-- AlterTable
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "short_description" VARCHAR(300);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "inventory_movements_idempotency_key_key" ON "inventory_movements"("idempotency_key");

-- =====================================================================
-- Parte 2: restrições que o schema Prisma não descreve (todas aditivas).
-- DROP ... IF EXISTS + ADD: nomes criados SOMENTE por esta migration.
-- =====================================================================

ALTER TABLE "products"
  DROP CONSTRAINT IF EXISTS "products_short_description_not_blank_chk",
  ADD CONSTRAINT "products_short_description_not_blank_chk"
  CHECK ("short_description" IS NULL OR btrim("short_description") <> '');

-- Chaves de imagem geradas pela API: prefixo fixo + UUID + .webp (sem caminho vindo do
-- usuário → sem path traversal). Validada contra TODAS as linhas (a pré-verificação garante).
ALTER TABLE "product_images"
  DROP CONSTRAINT IF EXISTS "product_images_storage_key_format_chk",
  DROP CONSTRAINT IF EXISTS "product_images_file_meta_chk",
  ADD CONSTRAINT "product_images_storage_key_format_chk"
  CHECK ("storage_key" ~ '^products/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'),
  ADD CONSTRAINT "product_images_file_meta_chk"
  CHECK (("byte_size" IS NULL OR "byte_size" > 0) AND ("mime_type" IS NULL OR "mime_type" = 'image/webp'));

ALTER TABLE "collections"
  DROP CONSTRAINT IF EXISTS "collections_cover_key_format_chk",
  DROP CONSTRAINT IF EXISTS "collections_cover_alt_consistent_chk",
  ADD CONSTRAINT "collections_cover_key_format_chk"
  CHECK ("cover_image_key" IS NULL OR "cover_image_key" ~ '^collections/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'),
  ADD CONSTRAINT "collections_cover_alt_consistent_chk"
  CHECK (("cover_image_key" IS NULL) = ("cover_image_alt" IS NULL) AND ("cover_image_alt" IS NULL OR btrim("cover_image_alt") <> ''));

ALTER TABLE "inventory_movements"
  DROP CONSTRAINT IF EXISTS "inventory_movements_idempotency_key_format_chk",
  ADD CONSTRAINT "inventory_movements_idempotency_key_format_chk"
  CHECK ("idempotency_key" IS NULL OR "idempotency_key" ~ '^[A-Za-z0-9_-]{16,80}$');

-- Identificação da variação: a mesma cor+modelo não se repete dentro da bolsa
-- (sem diferenciar maiúsculas; modelo vazio conta como um valor).
CREATE UNIQUE INDEX IF NOT EXISTS "product_variants_identity_idx"
  ON "product_variants" ("product_id", lower("color"), lower(coalesce("model", '')));
