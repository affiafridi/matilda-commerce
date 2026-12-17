-- Order tracking can be switched off per market (a shop without its own delivery has nothing to track).
ALTER TABLE "market"
  ADD COLUMN "order_tracking_enabled" BOOLEAN NOT NULL DEFAULT true;
