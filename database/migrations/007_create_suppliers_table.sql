-- +migrate Up
CREATE TABLE suppliers (
  id VARCHAR(20) NOT NULL,
  name VARCHAR(120) NOT NULL,
  contact_person VARCHAR(100) NULL,
  email VARCHAR(150) NULL,
  phone VARCHAR(30) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_suppliers_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS suppliers;
