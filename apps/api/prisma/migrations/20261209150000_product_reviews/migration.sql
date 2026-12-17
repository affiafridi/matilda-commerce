-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "product_review" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "title" TEXT,
    "body" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "display_name" TEXT NOT NULL,
    "status" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
    "moderated_at" TIMESTAMPTZ,
    "moderated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "product_review_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_review_rating" CHECK ("rating" BETWEEN 1 AND 5),
    CONSTRAINT "product_review_title_len" CHECK ("title" IS NULL OR char_length("title") <= 120),
    CONSTRAINT "product_review_body_len" CHECK ("body" IS NULL OR char_length("body") <= 2000)
);

-- CreateIndex
CREATE UNIQUE INDEX "product_review_id_brand_id_key" ON "product_review"("id", "brand_id");
CREATE UNIQUE INDEX "product_review_product_id_customer_id_key" ON "product_review"("product_id", "customer_id");
CREATE INDEX "product_review_brand_id_status_created_at_idx" ON "product_review"("brand_id", "status", "created_at");
CREATE INDEX "product_review_product_id_status_idx" ON "product_review"("product_id", "status");

-- AddForeignKey
ALTER TABLE "product_review" ADD CONSTRAINT "product_review_product_id_brand_id_fkey" FOREIGN KEY ("product_id", "brand_id") REFERENCES "product"("id", "brand_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_review" ADD CONSTRAINT "product_review_customer_id_brand_id_fkey" FOREIGN KEY ("customer_id", "brand_id") REFERENCES "customer"("id", "brand_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: a brand sees only its own reviews.
ALTER TABLE "product_review" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_review" FORCE ROW LEVEL SECURITY;
CREATE POLICY "product_review_scope" ON "product_review"
  USING ("brand_id" = ANY (app_brand_ids()) OR app_is_platform())
  WITH CHECK ("brand_id" = ANY (app_brand_ids()) OR app_is_platform());
