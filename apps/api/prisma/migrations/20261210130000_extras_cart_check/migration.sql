-- An add-on chosen on a cart line may now come from a shared set of the extras library
-- (addon_group.product_id is null). Which shared sets a product offers is decided by the pricing
-- engine at every price check; here only a group of another product is refused.
CREATE OR REPLACE FUNCTION commerce_assert_cart_selection() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE line_product uuid;
BEGIN
  SELECT "product_id" INTO line_product FROM "cart_line" WHERE "id" = NEW."line_id";
  IF TG_TABLE_NAME = 'cart_line_option' THEN
    IF NOT EXISTS (SELECT 1 FROM "option_group" WHERE "id" = NEW."option_group_id" AND "product_id" = line_product) THEN
      RAISE EXCEPTION 'The option belongs to another product' USING ERRCODE = '23514';
    END IF;
    IF NEW."choice_id" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "option_choice" WHERE "id" = NEW."choice_id" AND "option_group_id" = NEW."option_group_id") THEN
      RAISE EXCEPTION 'The choice belongs to another option' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'cart_line_addon' THEN
    IF NOT EXISTS (
      SELECT 1 FROM "addon_item" i JOIN "addon_group" g ON g."id" = i."addon_group_id"
      WHERE i."id" = NEW."addon_item_id" AND (g."product_id" = line_product OR g."product_id" IS NULL)) THEN
      RAISE EXCEPTION 'The add-on belongs to another product' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'cart_line_bundle_choice' THEN
    IF NOT EXISTS (SELECT 1 FROM "bundle_item" WHERE "id" = NEW."bundle_item_id" AND "bundle_product_id" = line_product) THEN
      RAISE EXCEPTION 'The bundle item belongs to another product' USING ERRCODE = '23514';
    END IF;
    IF NEW."variation_id" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "bundle_item" b JOIN "variation" v ON v."product_id" = b."component_product_id"
      WHERE b."id" = NEW."bundle_item_id" AND v."id" = NEW."variation_id") THEN
      RAISE EXCEPTION 'The variation is not one of the bundle component' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
