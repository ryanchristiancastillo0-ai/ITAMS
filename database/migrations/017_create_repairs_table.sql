-- +migrate Up
CREATE TABLE repairs (
  id VARCHAR(20) NOT NULL,
  asset_id VARCHAR(20) NOT NULL,
  incident_id VARCHAR(20) NULL COMMENT 'Foreign key added by the incidents migration (circular reference)',
  type VARCHAR(20) NOT NULL,
  vendor_id VARCHAR(20) NULL,
  fault VARCHAR(300) NOT NULL,
  status VARCHAR(20) NOT NULL,
  opened_at DATE NOT NULL,
  opened_by VARCHAR(20) NOT NULL,
  expected_date DATE NULL,
  estimate DECIMAL(12,2) NULL,
  final_cost DECIMAL(12,2) NULL,
  completed_at DATE NULL,
  outcome VARCHAR(40) NULL,
  condition_after VARCHAR(10) NULL,
  notes VARCHAR(300) NULL,
  PRIMARY KEY (id),
  KEY idx_repairs_asset (asset_id),
  KEY idx_repairs_status (status),
  CONSTRAINT fk_repairs_asset FOREIGN KEY (asset_id) REFERENCES assets (id),
  CONSTRAINT fk_repairs_vendor FOREIGN KEY (vendor_id) REFERENCES suppliers (id),
  CONSTRAINT fk_repairs_opened_by FOREIGN KEY (opened_by) REFERENCES employees (id),
  CONSTRAINT ck_repairs_type CHECK (type IN ('Internal','Vendor','Warranty claim'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS repairs;
