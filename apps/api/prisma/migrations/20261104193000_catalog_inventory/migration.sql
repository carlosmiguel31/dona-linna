-- Rodada 01.A — catálogo de bolsas e estoque
-- Parte 1: gerada pelo schema engine do Prisma 7.10.1 (commit d1b3f377) a partir de schema.prisma.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('bolsa');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('draft', 'active', 'inactive');

-- CreateEnum
CREATE TYPE "VariantStatus" AS ENUM ('active', 'inactive');

-- CreateEnum
CREATE TYPE "CollectionStatus" AS ENUM ('draft', 'published');

-- CreateEnum
CREATE TYPE "InventoryMovementType" AS ENUM ('inbound', 'adjustment', 'sale', 'return', 'loss');

-- CreateEnum
CREATE TYPE "MovementSource" AS ENUM ('admin', 'system');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('active', 'consumed', 'released', 'expired');

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT NOT NULL,
    "material" VARCHAR(160),
    "product_type" "ProductType" NOT NULL DEFAULT 'bolsa',
    "status" "ProductStatus" NOT NULL DEFAULT 'draft',
    "price_cents" INTEGER NOT NULL,
    "compare_at_price_cents" INTEGER,
    "reference_code" VARCHAR(40),
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "seo_title" VARCHAR(70),
    "seo_description" VARCHAR(170),
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_variants" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sku" VARCHAR(64) NOT NULL,
    "color" VARCHAR(60) NOT NULL,
    "color_hex" VARCHAR(7),
    "model" VARCHAR(60),
    "price_cents" INTEGER,
    "status" "VariantStatus" NOT NULL DEFAULT 'active',
    "weight_g" INTEGER NOT NULL,
    "height_mm" INTEGER NOT NULL,
    "width_mm" INTEGER NOT NULL,
    "length_mm" INTEGER NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_images" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "storage_key" VARCHAR(255) NOT NULL,
    "alt" VARCHAR(250) NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "position" INTEGER NOT NULL DEFAULT 0,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collections" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "status" "CollectionStatus" NOT NULL DEFAULT 'draft',
    "position" INTEGER NOT NULL DEFAULT 0,
    "seo_title" VARCHAR(70),
    "seo_description" VARCHAR(170),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_products" (
    "collection_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_products_pkey" PRIMARY KEY ("collection_id","product_id")
);

-- CreateTable
CREATE TABLE "inventory" (
    "id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "on_hand" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inventory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_movements" (
    "id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "type" "InventoryMovementType" NOT NULL,
    "quantity_delta" INTEGER NOT NULL,
    "on_hand_after" INTEGER NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "source" "MovementSource" NOT NULL,
    "actor_id" UUID,
    "reference_type" VARCHAR(40),
    "reference_id" VARCHAR(80),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_reservations" (
    "id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'active',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "reference_type" VARCHAR(40) NOT NULL,
    "reference_id" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "products_slug_key" ON "products"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "products_reference_code_key" ON "products"("reference_code");

-- CreateIndex
CREATE INDEX "products_status_is_featured_idx" ON "products"("status", "is_featured");

-- CreateIndex
CREATE INDEX "products_status_created_at_idx" ON "products"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_sku_key" ON "product_variants"("sku");

-- CreateIndex
CREATE INDEX "product_variants_product_id_status_position_idx" ON "product_variants"("product_id", "status", "position");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_id_product_id_key" ON "product_variants"("id", "product_id");

-- CreateIndex
CREATE INDEX "product_images_product_id_position_idx" ON "product_images"("product_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "collections_slug_key" ON "collections"("slug");

-- CreateIndex
CREATE INDEX "collections_status_position_idx" ON "collections"("status", "position");

-- CreateIndex
CREATE INDEX "collection_products_product_id_idx" ON "collection_products"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_variant_id_key" ON "inventory"("variant_id");

-- CreateIndex
CREATE INDEX "inventory_movements_variant_id_created_at_idx" ON "inventory_movements"("variant_id", "created_at");

-- CreateIndex
CREATE INDEX "inventory_movements_reference_type_reference_id_idx" ON "inventory_movements"("reference_type", "reference_id");

-- CreateIndex
CREATE INDEX "stock_reservations_status_expires_at_idx" ON "stock_reservations"("status", "expires_at");

-- CreateIndex
CREATE INDEX "stock_reservations_variant_id_status_idx" ON "stock_reservations"("variant_id", "status");

-- CreateIndex
CREATE INDEX "stock_reservations_reference_type_reference_id_idx" ON "stock_reservations"("reference_type", "reference_id");

-- AddForeignKey
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_variant_id_product_id_fkey" FOREIGN KEY ("variant_id", "product_id") REFERENCES "product_variants"("id", "product_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_products" ADD CONSTRAINT "collection_products_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_products" ADD CONSTRAINT "collection_products_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =====================================================================
-- Parte 2: restrições que o schema Prisma não consegue descrever.
-- Mantidas aqui de propósito; listadas em docs/DATABASE_DESIGN.md.
-- O Prisma não remove CHECKs, índices parciais nem triggers em diffs futuros.
-- =====================================================================

-- products
ALTER TABLE "products"
  ADD CONSTRAINT "products_slug_format_chk" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  ADD CONSTRAINT "products_name_not_blank_chk" CHECK (btrim("name") <> ''),
  ADD CONSTRAINT "products_description_not_blank_chk" CHECK (btrim("description") <> ''),
  ADD CONSTRAINT "products_price_positive_chk" CHECK ("price_cents" > 0),
  ADD CONSTRAINT "products_compare_at_gt_price_chk" CHECK ("compare_at_price_cents" IS NULL OR "compare_at_price_cents" > "price_cents"),
  ADD CONSTRAINT "products_reference_code_format_chk" CHECK ("reference_code" IS NULL OR "reference_code" ~ '^[A-Z0-9][A-Z0-9-]{0,39}$'),
  ADD CONSTRAINT "products_active_requires_published_at_chk" CHECK ("status" <> 'active' OR "published_at" IS NOT NULL);

-- product_variants
ALTER TABLE "product_variants"
  ADD CONSTRAINT "product_variants_sku_format_chk" CHECK ("sku" ~ '^[A-Z0-9][A-Z0-9-]{1,63}$'),
  ADD CONSTRAINT "product_variants_color_not_blank_chk" CHECK (btrim("color") <> ''),
  ADD CONSTRAINT "product_variants_color_hex_chk" CHECK ("color_hex" IS NULL OR "color_hex" ~ '^#[0-9A-F]{6}$'),
  ADD CONSTRAINT "product_variants_price_positive_chk" CHECK ("price_cents" IS NULL OR "price_cents" > 0),
  ADD CONSTRAINT "product_variants_weight_range_chk" CHECK ("weight_g" BETWEEN 1 AND 30000),
  ADD CONSTRAINT "product_variants_height_range_chk" CHECK ("height_mm" BETWEEN 1 AND 1000),
  ADD CONSTRAINT "product_variants_width_range_chk" CHECK ("width_mm" BETWEEN 1 AND 1000),
  ADD CONSTRAINT "product_variants_length_range_chk" CHECK ("length_mm" BETWEEN 1 AND 1000),
  ADD CONSTRAINT "product_variants_position_chk" CHECK ("position" >= 0);

-- product_images
ALTER TABLE "product_images"
  ADD CONSTRAINT "product_images_alt_not_blank_chk" CHECK (btrim("alt") <> ''),
  ADD CONSTRAINT "product_images_storage_key_not_blank_chk" CHECK (btrim("storage_key") <> ''),
  ADD CONSTRAINT "product_images_size_chk" CHECK (("width" IS NULL OR "width" > 0) AND ("height" IS NULL OR "height" > 0)),
  ADD CONSTRAINT "product_images_position_chk" CHECK ("position" >= 0);
-- No máximo uma imagem principal por produto
CREATE UNIQUE INDEX "product_images_one_primary_per_product_idx"
  ON "product_images" ("product_id") WHERE "is_primary";

-- collections
ALTER TABLE "collections"
  ADD CONSTRAINT "collections_slug_format_chk" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  ADD CONSTRAINT "collections_name_not_blank_chk" CHECK (btrim("name") <> ''),
  ADD CONSTRAINT "collections_position_chk" CHECK ("position" >= 0);
ALTER TABLE "collection_products"
  ADD CONSTRAINT "collection_products_position_chk" CHECK ("position" >= 0);

-- inventory: estoque físico e reservado nunca negativos; reservado nunca maior que o físico
ALTER TABLE "inventory"
  ADD CONSTRAINT "inventory_on_hand_non_negative_chk" CHECK ("on_hand" >= 0),
  ADD CONSTRAINT "inventory_reserved_non_negative_chk" CHECK ("reserved" >= 0),
  ADD CONSTRAINT "inventory_reserved_le_on_hand_chk" CHECK ("reserved" <= "on_hand");

-- inventory_movements
ALTER TABLE "inventory_movements"
  ADD CONSTRAINT "inventory_movements_delta_non_zero_chk" CHECK ("quantity_delta" <> 0),
  ADD CONSTRAINT "inventory_movements_on_hand_after_chk" CHECK ("on_hand_after" >= 0),
  ADD CONSTRAINT "inventory_movements_reason_not_blank_chk" CHECK (btrim("reason") <> '');

-- Histórico de estoque é somente inserção
CREATE FUNCTION "inventory_movements_block_changes"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'inventory_movements é somente inserção (% bloqueado)', TG_OP;
END;
$$;
CREATE TRIGGER "inventory_movements_immutable_trg"
  BEFORE UPDATE OR DELETE ON "inventory_movements"
  FOR EACH ROW EXECUTE FUNCTION "inventory_movements_block_changes"();

-- stock_reservations
ALTER TABLE "stock_reservations"
  ADD CONSTRAINT "stock_reservations_quantity_positive_chk" CHECK ("quantity" > 0),
  ADD CONSTRAINT "stock_reservations_expiry_after_creation_chk" CHECK ("expires_at" > "created_at");
