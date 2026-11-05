-- Rodada 03 — administração comercial: banners, campanhas, cupons, configurações e conteúdo
-- institucional. SOMENTE ADITIVA: cria tipos e tabelas novos; não altera nem apaga dados.
--
-- Atomicidade (mesmas regras da 01.C.1, docs/MIGRATION_01C.md): o schema engine nativo envia o
-- arquivo numa única mensagem (transação implícita); sem BEGIN/COMMIT explícitos; pré-verificação
-- antes de qualquer alteração; comandos idempotentes (reaplicar conclui um estado parcial).
-- Novos valores de enum NÃO são usados neste arquivo.

-- =====================================================================
-- Parte 0: pré-verificação (somente leitura; aborta sem alterar nada).
-- =====================================================================
DO $preflight$
DECLARE
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = current_schema() AND table_name = 'inventory_movements'
                   AND column_name = 'idempotency_key') THEN
    RAISE EXCEPTION 'Rodada 03: a migration da Rodada 01.C (20261105120000_catalog_admin) não está aplicada'
      USING HINT = 'Nada foi alterado. Aplique as migrations na ordem (pnpm db:migrate:deploy).';
  END IF;
  -- Tabelas com o mesmo nome criadas por outra origem (sem as colunas esperadas) não são reaproveitadas.
  FOREACH t IN ARRAY ARRAY['banners','campaigns','coupons','store_settings','content_pages'] LOOP
    IF to_regclass(t) IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = t
        AND column_name IN ('internal_name','slug','code','public_store_name','key')) THEN
      RAISE EXCEPTION 'Rodada 03: já existe uma tabela "%" que não é desta migration', t
        USING HINT = 'Nada foi alterado. Veja docs/COMMERCIAL_ADMIN.md (migration).';
    END IF;
  END LOOP;
END
$preflight$;

-- =====================================================================
-- Parte 1: equivalente ao gerado pelo schema engine do Prisma 7.10.1 (commit d1b3f377),
-- em forma idempotente.
-- =====================================================================
-- CreateEnum
DO $$ BEGIN CREATE TYPE "BannerStatus" AS ENUM ('draft', 'published', 'archived'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateEnum
DO $$ BEGIN CREATE TYPE "BannerPlacement" AS ENUM ('home_hero', 'home_secondary'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateEnum
DO $$ BEGIN CREATE TYPE "CampaignStatus" AS ENUM ('draft', 'active', 'inactive', 'archived'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateEnum
DO $$ BEGIN CREATE TYPE "CouponType" AS ENUM ('percent', 'fixed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateEnum
DO $$ BEGIN CREATE TYPE "CouponStatus" AS ENUM ('active', 'inactive', 'archived'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateEnum
DO $$ BEGIN CREATE TYPE "ContentPageKey" AS ENUM ('sobre', 'contato', 'privacidade', 'trocas_devolucoes', 'entrega', 'termos'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateEnum
DO $$ BEGIN CREATE TYPE "ContentPageStatus" AS ENUM ('draft', 'published'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AlterEnum


ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'banner_created';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'banner_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'banner_status_changed';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'banner_image_changed';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'campaign_created';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'campaign_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'campaign_status_changed';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'campaign_items_changed';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'coupon_created';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'coupon_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'coupon_status_changed';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'settings_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'content_page_updated';
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'content_page_status_changed';

-- CreateTable
CREATE TABLE IF NOT EXISTS "banners" (
    "id" UUID NOT NULL,
    "internal_name" VARCHAR(120) NOT NULL,
    "title" VARCHAR(120),
    "subtitle" VARCHAR(240),
    "cta_label" VARCHAR(40),
    "cta_href" VARCHAR(500),
    "desktop_image_key" VARCHAR(255),
    "mobile_image_key" VARCHAR(255),
    "image_alt" VARCHAR(250),
    "placement" "BannerPlacement" NOT NULL DEFAULT 'home_hero',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "status" "BannerStatus" NOT NULL DEFAULT 'draft',
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "campaign_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "banners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "campaigns" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "status" "CampaignStatus" NOT NULL DEFAULT 'draft',
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "campaign_products" (
    "campaign_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_products_pkey" PRIMARY KEY ("campaign_id","product_id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "campaign_collections" (
    "campaign_id" UUID NOT NULL,
    "collection_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_collections_pkey" PRIMARY KEY ("campaign_id","collection_id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "coupons" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "description" VARCHAR(240),
    "type" "CouponType" NOT NULL,
    "percent_off" INTEGER,
    "amount_off_cents" INTEGER,
    "min_order_cents" INTEGER,
    "max_uses" INTEGER,
    "max_uses_per_customer" INTEGER,
    "combinable" BOOLEAN NOT NULL DEFAULT false,
    "status" "CouponStatus" NOT NULL DEFAULT 'inactive',
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "coupon_products" (
    "coupon_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_products_pkey" PRIMARY KEY ("coupon_id","product_id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "coupon_collections" (
    "coupon_id" UUID NOT NULL,
    "collection_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_collections_pkey" PRIMARY KEY ("coupon_id","collection_id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "store_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "public_store_name" VARCHAR(80) NOT NULL DEFAULT 'Dona Linna',
    "public_tagline" VARCHAR(160),
    "public_about" TEXT,
    "public_email" VARCHAR(254),
    "public_whatsapp" VARCHAR(15),
    "public_instagram" VARCHAR(30),
    "public_address" VARCHAR(300),
    "public_footer_note" VARCHAR(300),
    "public_announcement" VARCHAR(160),
    "announcement_active" BOOLEAN NOT NULL DEFAULT false,
    "show_purchase_info" BOOLEAN NOT NULL DEFAULT true,
    "internal_notification_email" VARCHAR(254),
    "internal_notes" TEXT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "content_pages" (
    "id" UUID NOT NULL,
    "key" "ContentPageKey" NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "status" "ContentPageStatus" NOT NULL DEFAULT 'draft',
    "published_at" TIMESTAMPTZ(3),
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "content_pages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "banners_placement_status_priority_idx" ON "banners"("placement", "status", "priority");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "banners_campaign_id_idx" ON "banners"("campaign_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "campaigns_slug_key" ON "campaigns"("slug");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "campaigns_status_starts_at_ends_at_idx" ON "campaigns"("status", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "campaign_products_product_id_idx" ON "campaign_products"("product_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "campaign_collections_collection_id_idx" ON "campaign_collections"("collection_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "coupons_code_key" ON "coupons"("code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "coupons_status_idx" ON "coupons"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "coupon_products_product_id_idx" ON "coupon_products"("product_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "coupon_collections_collection_id_idx" ON "coupon_collections"("collection_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "content_pages_key_key" ON "content_pages"("key");

-- AddForeignKey
ALTER TABLE "banners" DROP CONSTRAINT IF EXISTS "banners_campaign_id_fkey", ADD CONSTRAINT "banners_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_products" DROP CONSTRAINT IF EXISTS "campaign_products_campaign_id_fkey", ADD CONSTRAINT "campaign_products_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_products" DROP CONSTRAINT IF EXISTS "campaign_products_product_id_fkey", ADD CONSTRAINT "campaign_products_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_collections" DROP CONSTRAINT IF EXISTS "campaign_collections_campaign_id_fkey", ADD CONSTRAINT "campaign_collections_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_collections" DROP CONSTRAINT IF EXISTS "campaign_collections_collection_id_fkey", ADD CONSTRAINT "campaign_collections_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_products" DROP CONSTRAINT IF EXISTS "coupon_products_coupon_id_fkey", ADD CONSTRAINT "coupon_products_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_products" DROP CONSTRAINT IF EXISTS "coupon_products_product_id_fkey", ADD CONSTRAINT "coupon_products_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_collections" DROP CONSTRAINT IF EXISTS "coupon_collections_coupon_id_fkey", ADD CONSTRAINT "coupon_collections_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_collections" DROP CONSTRAINT IF EXISTS "coupon_collections_collection_id_fkey", ADD CONSTRAINT "coupon_collections_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_pages" DROP CONSTRAINT IF EXISTS "content_pages_approved_by_id_fkey", ADD CONSTRAINT "content_pages_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- =====================================================================
-- Parte 2: regras que o schema Prisma não descreve (todas aditivas).
-- DROP ... IF EXISTS + ADD: nomes criados SOMENTE por esta migration.
-- =====================================================================

ALTER TABLE "banners"
  DROP CONSTRAINT IF EXISTS "banners_period_chk",
  DROP CONSTRAINT IF EXISTS "banners_text_chk",
  DROP CONSTRAINT IF EXISTS "banners_cta_chk",
  DROP CONSTRAINT IF EXISTS "banners_cta_href_safe_chk",
  DROP CONSTRAINT IF EXISTS "banners_image_keys_chk",
  DROP CONSTRAINT IF EXISTS "banners_published_ready_chk",
  DROP CONSTRAINT IF EXISTS "banners_priority_chk",
  ADD CONSTRAINT "banners_period_chk" CHECK ("starts_at" IS NULL OR "ends_at" IS NULL OR "ends_at" > "starts_at"),
  ADD CONSTRAINT "banners_text_chk" CHECK (btrim("internal_name") <> ''
    AND ("title" IS NULL OR btrim("title") <> '') AND ("subtitle" IS NULL OR btrim("subtitle") <> '')
    AND ("image_alt" IS NULL OR btrim("image_alt") <> '')),
  -- Botão: texto e destino juntos.
  ADD CONSTRAINT "banners_cta_chk" CHECK (("cta_label" IS NULL) = ("cta_href" IS NULL)
    AND ("cta_label" IS NULL OR btrim("cta_label") <> '')),
  -- Destino seguro: caminho interno "/..." (não "//") ou https://domínio. Nada de javascript:, data:, etc.
  ADD CONSTRAINT "banners_cta_href_safe_chk" CHECK ("cta_href" IS NULL
    OR "cta_href" ~ '^/([^/\\[:space:]<>"][^[:space:]<>"\\]*)?$'
    OR "cta_href" ~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?(/[^[:space:]<>"\\]*)?$'),
  ADD CONSTRAINT "banners_image_keys_chk" CHECK (
    ("desktop_image_key" IS NULL OR "desktop_image_key" ~ '^banners/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$')
    AND ("mobile_image_key" IS NULL OR "mobile_image_key" ~ '^banners/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$')),
  -- Publicado exige imagem principal e texto alternativo.
  ADD CONSTRAINT "banners_published_ready_chk" CHECK ("status" <> 'published'
    OR ("desktop_image_key" IS NOT NULL AND "image_alt" IS NOT NULL)),
  ADD CONSTRAINT "banners_priority_chk" CHECK ("priority" BETWEEN -1000 AND 1000);

ALTER TABLE "campaigns"
  DROP CONSTRAINT IF EXISTS "campaigns_period_chk",
  DROP CONSTRAINT IF EXISTS "campaigns_slug_chk",
  DROP CONSTRAINT IF EXISTS "campaigns_text_chk",
  ADD CONSTRAINT "campaigns_period_chk" CHECK ("starts_at" IS NULL OR "ends_at" IS NULL OR "ends_at" > "starts_at"),
  ADD CONSTRAINT "campaigns_slug_chk" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  ADD CONSTRAINT "campaigns_text_chk" CHECK (btrim("name") <> '' AND btrim("title") <> '');

ALTER TABLE "coupons"
  DROP CONSTRAINT IF EXISTS "coupons_code_chk",
  DROP CONSTRAINT IF EXISTS "coupons_value_chk",
  DROP CONSTRAINT IF EXISTS "coupons_limits_chk",
  DROP CONSTRAINT IF EXISTS "coupons_period_chk",
  ADD CONSTRAINT "coupons_code_chk" CHECK ("code" ~ '^[A-Z0-9][A-Z0-9_-]{2,39}$'),
  -- Tipo e valor coerentes: percentual inteiro 1–90 OU valor fixo em centavos (até R$ 1.000.000,00).
  ADD CONSTRAINT "coupons_value_chk" CHECK (
    ("type" = 'percent' AND "percent_off" BETWEEN 1 AND 90 AND "amount_off_cents" IS NULL)
    OR ("type" = 'fixed' AND "amount_off_cents" BETWEEN 1 AND 100000000 AND "percent_off" IS NULL)),
  ADD CONSTRAINT "coupons_limits_chk" CHECK (
    ("min_order_cents" IS NULL OR "min_order_cents" BETWEEN 0 AND 100000000)
    AND ("max_uses" IS NULL OR "max_uses" >= 1)
    AND ("max_uses_per_customer" IS NULL OR "max_uses_per_customer" >= 1)
    AND ("max_uses" IS NULL OR "max_uses_per_customer" IS NULL OR "max_uses_per_customer" <= "max_uses")
    AND ("type" <> 'fixed' OR "min_order_cents" IS NULL OR "amount_off_cents" <= "min_order_cents")),
  ADD CONSTRAINT "coupons_period_chk" CHECK ("starts_at" IS NULL OR "ends_at" IS NULL OR "ends_at" > "starts_at");

ALTER TABLE "store_settings"
  DROP CONSTRAINT IF EXISTS "store_settings_singleton_chk",
  DROP CONSTRAINT IF EXISTS "store_settings_values_chk",
  ADD CONSTRAINT "store_settings_singleton_chk" CHECK ("id" = 1),
  ADD CONSTRAINT "store_settings_values_chk" CHECK (
    btrim("public_store_name") <> ''
    AND ("public_whatsapp" IS NULL OR "public_whatsapp" ~ '^[0-9]{10,15}$')
    AND ("public_instagram" IS NULL OR "public_instagram" ~ '^[A-Za-z0-9._]{1,30}$')
    AND ("public_email" IS NULL OR "public_email" = lower("public_email"))
    AND ("internal_notification_email" IS NULL OR "internal_notification_email" = lower("internal_notification_email"))
    AND (NOT "announcement_active" OR ("public_announcement" IS NOT NULL AND btrim("public_announcement") <> '')));

ALTER TABLE "content_pages"
  DROP CONSTRAINT IF EXISTS "content_pages_published_chk",
  ADD CONSTRAINT "content_pages_published_chk" CHECK ("status" <> 'published'
    OR (btrim("body") <> '' AND "approved_at" IS NOT NULL AND "published_at" IS NOT NULL));

-- Ordem determinística dos banners vigentes por posição.
CREATE INDEX IF NOT EXISTS "banners_public_order_idx"
  ON "banners" ("placement", "priority" DESC, "published_at" DESC, "id") WHERE "status" = 'published';

-- Linha única de configurações (nome público = marca já registrada; demais campos vazios).
INSERT INTO "store_settings" ("id", "updated_at") VALUES (1, now()) ON CONFLICT ("id") DO NOTHING;

-- Páginas institucionais em RASCUNHO e SEM texto: o conteúdo oficial vem da responsável pela loja.
INSERT INTO "content_pages" ("id", "key", "title", "updated_at") VALUES
  (gen_random_uuid(), 'sobre', 'Sobre a Dona Linna', now()),
  (gen_random_uuid(), 'contato', 'Contato', now()),
  (gen_random_uuid(), 'privacidade', 'Política de privacidade', now()),
  (gen_random_uuid(), 'trocas_devolucoes', 'Trocas e devoluções', now()),
  (gen_random_uuid(), 'entrega', 'Política de entrega', now()),
  (gen_random_uuid(), 'termos', 'Termos e condições', now())
ON CONFLICT ("key") DO NOTHING;
