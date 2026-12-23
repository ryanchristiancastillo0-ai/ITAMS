-- +migrate Up
CREATE TABLE products (
  id VARCHAR(20) NOT NULL,
  name VARCHAR(150) NOT NULL,
  brand VARCHAR(80) NULL,
  model_number VARCHAR(80) NULL,
  category_id VARCHAR(20) NOT NULL,
  tracking VARCHAR(12) NOT NULL,
  unit VARCHAR(20) NOT NULL DEFAULT 'Unit',
  unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  warranty_months SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  min_stock INT UNSIGNED NOT NULL DEFAULT 0,
  specs JSON NULL,
  data_bearing TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  KEY idx_products_category (category_id),
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories (id),
  CONSTRAINT ck_products_tracking CHECK (tracking IN ('individual','quantity'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS products;
