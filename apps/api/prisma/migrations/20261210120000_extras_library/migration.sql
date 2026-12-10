-- Extras library: shared groups that are assigned to the whole brand, a category, a collection or a product.

ALTER TABLE "addon_group" ALTER COLUMN "product_id" DROP NOT NULL;
ALTER TABLE "addon_group" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "addon_group" ADD COLUMN "browsable" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "addon_group" ADD COLUMN "created_at" TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE "addon_group" ADD COLUMN "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now();

-- A shared group's key is unique in its brand (a private group's key is unique in its product).
CREATE UNIQUE INDEX "addon_group_brand_shared_key" ON "addon_group" ("brand_id", "key") WHERE "product_id" IS NULL;
-- Browsing only makes sense for shared groups.
ALTER TABLE "addon_group" ADD CONSTRAINT "addon_group_shared_shape" CHECK ("product_id" IS NULL OR NOT "browsable");

CREATE TYPE "AddonScope" AS ENUM ('BRAND', 'CATEGORY', 'COLLECTION', 'PRODUCT');
CREATE TYPE "AddonEffect" AS ENUM ('SHOW', 'HIDE');

CREATE TABLE "addon_assignment" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "addon_group_id" UUID NOT NULL,
    "scope" "AddonScope" NOT NULL,
    "category_id" UUID,
    "collection_id" UUID,
    "product_id" UUID,
    "effect" "AddonEffect" NOT NULL DEFAULT 'SHOW',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "starts_at" TIMESTAMPTZ,
    "ends_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT "addon_assignment_pkey" PRIMARY KEY ("id"),
    -- The target matches the scope: a brand-wide row has none, the others exactly one of their kind.
    CONSTRAINT "addon_assignment_target" CHECK (
      ("scope" = 'BRAND' AND "category_id" IS NULL AND "collection_id" IS NULL AND "product_id" IS NULL)
      OR ("scope" = 'CATEGORY' AND "category_id" IS NOT NULL AND "collection_id" IS NULL AND "product_id" IS NULL)
      OR ("scope" = 'COLLECTION' AND "collection_id" IS NOT NULL AND "category_id" IS NULL AND "product_id" IS NULL)
      OR ("scope" = 'PRODUCT' AND "product_id" IS NOT NULL AND "category_id" IS NULL AND "collection_id" IS NULL)),
    CONSTRAINT "addon_assignment_dates" CHECK ("starts_at" IS NULL OR "ends_at" IS NULL OR "ends_at" > "starts_at")
);

CREATE INDEX "addon_assignment_brand_id_scope_idx" ON "addon_assignment"("brand_id", "scope");
CREATE INDEX "addon_assignment_addon_group_id_brand_id_idx" ON "addon_assignment"("addon_group_id", "brand_id");
CREATE INDEX "addon_assignment_category_id_brand_id_idx" ON "addon_assignment"("category_id", "brand_id");
CREATE INDEX "addon_assignment_collection_id_brand_id_idx" ON "addon_assignment"("collection_id", "brand_id");
CREATE INDEX "addon_assignment_product_id_brand_id_idx" ON "addon_assignment"("product_id", "brand_id");

ALTER TABLE "addon_assignment" ADD CONSTRAINT "addon_assignment_addon_group_id_brand_id_fkey" FOREIGN KEY ("addon_group_id", "brand_id") REFERENCES "addon_group"("id", "brand_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "addon_assignment" ADD CONSTRAINT "addon_assignment_category_id_brand_id_fkey" FOREIGN KEY ("category_id", "brand_id") REFERENCES "category"("id", "brand_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "addon_assignment" ADD CONSTRAINT "addon_assignment_collection_id_brand_id_fkey" FOREIGN KEY ("collection_id", "brand_id") REFERENCES "collection"("id", "brand_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "addon_assignment" ADD CONSTRAINT "addon_assignment_product_id_brand_id_fkey" FOREIGN KEY ("product_id", "brand_id") REFERENCES "product"("id", "brand_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: a brand sees only its own assignments.
ALTER TABLE "addon_assignment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "addon_assignment" FORCE ROW LEVEL SECURITY;
CREATE POLICY "addon_assignment_scope" ON "addon_assignment"
  USING ("brand_id" = ANY (app_brand_ids()) OR app_is_platform())
  WITH CHECK ("brand_id" = ANY (app_brand_ids()) OR app_is_platform());
