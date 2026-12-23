-- +migrate Up
-- Shared product-model photograph. In this schema a row in `products` IS the product model: individual
-- assets (assets.product_id) and supplies (supply_balances.product_id) inherit the same image, so the photo
-- is stored once per model and never duplicated per physical unit.
-- NULL means "no photograph": the UI resolves a local category illustration; placeholder URLs are never stored.
ALTER TABLE products ADD COLUMN image_url VARCHAR(1000) NULL DEFAULT NULL AFTER is_active;

-- +migrate Down
ALTER TABLE products DROP COLUMN image_url;
