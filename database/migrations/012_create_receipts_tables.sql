-- +migrate Up
CREATE TABLE receipts (
  id VARCHAR(20) NOT NULL,
  supplier_id VARCHAR(20) NOT NULL,
  po_ref VARCHAR(40) NULL,
  delivery_no VARCHAR(40) NULL,
  delivery_date DATE NOT NULL,
  location_id VARCHAR(20) NOT NULL,
  received_by VARCHAR(20) NOT NULL,
  notes VARCHAR(300) NULL,
  status VARCHAR(20) NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_receipts_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id),
  CONSTRAINT fk_receipts_location FOREIGN KEY (location_id) REFERENCES locations (id),
  CONSTRAINT fk_receipts_received_by FOREIGN KEY (received_by) REFERENCES employees (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE receipt_lines (
  receipt_id VARCHAR(20) NOT NULL,
  line_no SMALLINT UNSIGNED NOT NULL,
  product_id VARCHAR(20) NOT NULL,
  tracking VARCHAR(12) NOT NULL,
  ordered INT NOT NULL DEFAULT 0,
  received INT NOT NULL DEFAULT 0,
  accepted INT NOT NULL DEFAULT 0,
  rejected INT NOT NULL DEFAULT 0,
  reject_reason VARCHAR(200) NULL,
  unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  location_id VARCHAR(20) NULL,
  PRIMARY KEY (receipt_id, line_no),
  CONSTRAINT fk_receipt_lines_receipt FOREIGN KEY (receipt_id) REFERENCES receipts (id) ON DELETE CASCADE,
  CONSTRAINT fk_receipt_lines_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_receipt_lines_location FOREIGN KEY (location_id) REFERENCES locations (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS receipt_lines;
DROP TABLE IF EXISTS receipts;
