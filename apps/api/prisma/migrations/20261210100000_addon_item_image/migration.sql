-- An add-on item (a card, balloons) can carry its own picture; product add-ons use the product's.
ALTER TABLE "addon_item" ADD COLUMN "media_asset_id" UUID;

CREATE INDEX "addon_item_media_asset_id_brand_id_idx" ON "addon_item"("media_asset_id", "brand_id");

ALTER TABLE "addon_item" ADD CONSTRAINT "addon_item_media_asset_id_brand_id_fkey" FOREIGN KEY ("media_asset_id", "brand_id") REFERENCES "media_asset"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;
