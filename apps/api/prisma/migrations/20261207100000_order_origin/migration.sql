-- Order origin (marketing attribution), approved 2026-12-07. Additive; existing orders stay null.
-- The order freeze trigger already protects both columns once an order is placed.
ALTER TABLE "customer_order"
  ADD COLUMN "origin_channel" TEXT,
  ADD COLUMN "attribution" JSONB,
  ADD CONSTRAINT "customer_order_origin_channel_check"
    CHECK ("origin_channel" IN ('DIRECT', 'ORGANIC_SEARCH', 'PAID', 'SOCIAL', 'EMAIL', 'REFERRAL'));

CREATE INDEX "customer_order_brand_id_origin_channel_created_at_idx"
  ON "customer_order" ("brand_id", "origin_channel", "created_at");
