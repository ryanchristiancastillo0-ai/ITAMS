-- +migrate Up
CREATE TABLE returns (
  id VARCHAR(20) NOT NULL,
  assignment_id VARCHAR(20) NOT NULL,
  asset_id VARCHAR(20) NOT NULL,
  holder_type VARCHAR(12) NOT NULL,
  holder_id VARCHAR(20) NOT NULL,
  reason VARCHAR(80) NOT NULL,
  notes VARCHAR(300) NULL,
  source VARCHAR(12) NOT NULL DEFAULT 'Staff' COMMENT 'Staff, or Employee when requested by the holder',
  preferred_date DATE NULL,
  requested_at DATE NOT NULL,
  requested_by VARCHAR(20) NULL,
  status VARCHAR(12) NOT NULL,
  received_at DATE NULL,
  received_by VARCHAR(20) NULL,
  inspection_condition VARCHAR(10) NULL,
  accessories_complete TINYINT(1) NULL,
  data_wiped TINYINT(1) NULL,
  inspection_notes VARCHAR(300) NULL,
  outcome VARCHAR(30) NULL,
  location_id VARCHAR(20) NULL,
  PRIMARY KEY (id),
  KEY idx_returns_assignment (assignment_id),
  KEY idx_returns_status (status),
  CONSTRAINT fk_returns_assignment FOREIGN KEY (assignment_id) REFERENCES assignments (id),
  CONSTRAINT fk_returns_asset FOREIGN KEY (asset_id) REFERENCES assets (id),
  CONSTRAINT fk_returns_location FOREIGN KEY (location_id) REFERENCES locations (id),
  CONSTRAINT ck_returns_status CHECK (status IN ('Pending','Completed','Rejected','Cancelled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS returns;
