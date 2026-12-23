-- +migrate Up
CREATE TABLE issuances (
  id VARCHAR(20) NOT NULL,
  department_id VARCHAR(20) NOT NULL,
  recipient_id VARCHAR(20) NOT NULL,
  requested_by VARCHAR(20) NOT NULL,
  requested_at DATE NOT NULL,
  issued_by VARCHAR(20) NULL,
  issued_at DATE NULL,
  purpose VARCHAR(120) NOT NULL,
  notes VARCHAR(300) NULL,
  status VARCHAR(12) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_issuances_department (department_id),
  CONSTRAINT fk_issuances_department FOREIGN KEY (department_id) REFERENCES departments (id),
  CONSTRAINT fk_issuances_recipient FOREIGN KEY (recipient_id) REFERENCES employees (id),
  CONSTRAINT fk_issuances_requested_by FOREIGN KEY (requested_by) REFERENCES employees (id),
  CONSTRAINT fk_issuances_issued_by FOREIGN KEY (issued_by) REFERENCES employees (id),
  CONSTRAINT ck_issuances_status CHECK (status IN ('Pending','Completed','Cancelled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE issuance_lines (
  issuance_id VARCHAR(20) NOT NULL,
  line_no SMALLINT UNSIGNED NOT NULL,
  product_id VARCHAR(20) NOT NULL,
  qty INT NOT NULL,
  allocations JSON NULL COMMENT 'Which locations the stock came from, with stock movement ids',
  PRIMARY KEY (issuance_id, line_no),
  CONSTRAINT fk_issuance_lines_issuance FOREIGN KEY (issuance_id) REFERENCES issuances (id) ON DELETE CASCADE,
  CONSTRAINT fk_issuance_lines_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT ck_issuance_lines_qty CHECK (qty > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS issuance_lines;
DROP TABLE IF EXISTS issuances;
