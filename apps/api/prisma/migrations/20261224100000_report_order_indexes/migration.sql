-- Phase 9 review (2026-12-24): indexes for the report reads that had none.
-- Orders, outstanding and the order list export pick orders of a brand by the time they were placed.
CREATE INDEX "customer_order_brand_id_placed_at_idx" ON "customer_order" ("brand_id", "placed_at");
-- The 15-minute summary run looks across every brand for confirmed orders changed since its last run
-- (a late cancellation) and for orders confirmed in its days; both indexes are partial, so orders
-- never confirmed (drafts, waiting for payment) cost nothing.
CREATE INDEX "customer_order_changed_confirmed_idx" ON "customer_order" ("updated_at")
  WHERE "confirmed_at" IS NOT NULL;
CREATE INDEX "customer_order_confirmed_at_idx" ON "customer_order" ("confirmed_at")
  WHERE "confirmed_at" IS NOT NULL;
