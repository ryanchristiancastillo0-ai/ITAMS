-- +migrate Up
CREATE TABLE assignments (
  id VARCHAR(20) NOT NULL,
  asset_id VARCHAR(20) NOT NULL,
  holder_type VARCHAR(12) NOT NULL,
  holder_id VARCHAR(20) NOT NULL COMMENT 'employees.id or departments.id depending on holder_type',
  contact_id VARCHAR(20) NULL COMMENT 'Responsible employee when the holder is a department',
  kind VARCHAR(12) NOT NULL,
  start_date DATE NOT NULL,
  expected_return DATE NULL,
  is_acknowledged TINYINT(1) NOT NULL DEFAULT 0,
  acknowledged_at DATE NULL,
  dispute_note VARCHAR(300) NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'active',
  end_date DATE NULL,
  end_reason VARCHAR(60) NULL,
  PRIMARY KEY (id),
  KEY idx_assignments_asset (asset_id, status),
  KEY idx_assignments_holder (holder_type, holder_id, status),
  CONSTRAINT fk_assignments_asset FOREIGN KEY (asset_id) REFERENCES assets (id),
  CONSTRAINT fk_assignments_contact FOREIGN KEY (contact_id) REFERENCES employees (id),
  CONSTRAINT ck_assignments_holder CHECK (holder_type IN ('employee','department')),
  CONSTRAINT ck_assignments_kind CHECK (kind IN ('permanent','loan')),
  CONSTRAINT ck_assignments_status CHECK (status IN ('active','closed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS assignments;
