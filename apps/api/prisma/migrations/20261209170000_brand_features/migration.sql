-- CreateTable
CREATE TABLE "brand_feature" (
    "brand_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "updated_by_staff_id" UUID,

    CONSTRAINT "brand_feature_pkey" PRIMARY KEY ("brand_id","key"),
    CONSTRAINT "brand_feature_key_format" CHECK ("key" ~ '^[a-z][a-z0-9_]{0,59}$')
);

-- AddForeignKey
ALTER TABLE "brand_feature" ADD CONSTRAINT "brand_feature_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: a brand sees only its own switches.
ALTER TABLE "brand_feature" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "brand_feature" FORCE ROW LEVEL SECURITY;
CREATE POLICY "brand_feature_scope" ON "brand_feature"
  USING ("brand_id" = ANY (app_brand_ids()) OR app_is_platform())
  WITH CHECK ("brand_id" = ANY (app_brand_ids()) OR app_is_platform());
