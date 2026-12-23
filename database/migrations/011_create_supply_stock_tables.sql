-- +migrate Up
CREATE TABLE supply_balances (
  product_id VARCHAR(20) NOT NULL,
  location_id VARCHAR(20) NOT NULL,
  qty INT NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, location_id),
  CONSTRAINT fk_supply_balances_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_supply_balances_location FOREIGN KEY (location_id) REFERENCES locations (id),
  CONSTRAINT ck_supply_balances_qty CHECK (qty >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE stock_movements (
  id VARCHAR(20) NOT NULL,
  product_id VARCHAR(20) NOT NULL,
  location_id VARCHAR(20) NOT NULL,
  type VARCHAR(12) NOT NULL,
  qty INT NOT NULL,
  qty_before INT NOT NULL,
  qty_after INT NOT NULL,
  movement_date DATE NOT NULL,
  reference VARCHAR(40) NULL,
  note VARCHAR(200) NULL,
  PRIMARY KEY (id),
  KEY idx_stock_movements_product (product_id, location_id),
  CONSTRAINT fk_stock_movements_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_stock_movements_location FOREIGN KEY (location_id) REFERENCES locations (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS stock_movements;
DROP TABLE IF EXISTS supply_balances;
