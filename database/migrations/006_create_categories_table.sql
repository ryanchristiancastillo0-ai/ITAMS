-- +migrate Up
CREATE TABLE categories (
  id VARCHAR(20) NOT NULL,
  name VARCHAR(100) NOT NULL,
  tracking VARCHAR(12) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_name (name),
  CONSTRAINT ck_categories_tracking CHECK (tracking IN ('individual','quantity'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS categories;
