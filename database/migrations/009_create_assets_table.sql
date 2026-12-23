-- +migrate Up
CREATE TABLE assets (
  id VARCHAR(20) NOT NULL COMMENT 'Asset tag, e.g. AST-000106',
  product_id VARCHAR(20) NOT NULL,
  serial VARCHAR(80) NOT NULL,
  department_id VARCHAR(20) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Available',
  condition_state VARCHAR(10) NOT NULL DEFAULT 'Good',
  purchase_date DATE NULL,
  unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  supplier_id VARCHAR(20) NULL,
  warranty_end DATE NULL,
  location_id VARCHAR(20) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_assets_serial (serial),
  KEY idx_assets_product (product_id),
  KEY idx_assets_status (status),
  KEY idx_assets_location (location_id),
  KEY idx_assets_warranty (warranty_end),
  CONSTRAINT fk_assets_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_assets_department FOREIGN KEY (department_id) REFERENCES departments (id),
  CONSTRAINT fk_assets_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id),
  CONSTRAINT fk_assets_location FOREIGN KEY (location_id) REFERENCES locations (id),
  CONSTRAINT ck_assets_status CHECK (status IN ('Available','Assigned','On Hold','Under Repair','Retired','Lost')),
  CONSTRAINT ck_assets_condition CHECK (condition_state IN ('New','Good','Fair','Poor'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS assets;
