-- +migrate Up
CREATE TABLE physical_counts (
  id VARCHAR(20) NOT NULL,
  location_id VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL,
  started_by VARCHAR(20) NOT NULL,
  started_at DATETIME NOT NULL,
  completed_at DATETIME NULL,
  approved_by VARCHAR(20) NULL,
  summary JSON NULL,
  snapshot JSON NULL,
  observed_assets JSON NULL,
  observed_supplies JSON NULL,
  proposals JSON NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_physical_counts_location FOREIGN KEY (location_id) REFERENCES locations (id),
  CONSTRAINT fk_physical_counts_started_by FOREIGN KEY (started_by) REFERENCES employees (id),
  CONSTRAINT fk_physical_counts_approved_by FOREIGN KEY (approved_by) REFERENCES employees (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS physical_counts;
