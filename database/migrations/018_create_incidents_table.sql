-- +migrate Up
CREATE TABLE incidents (
  id VARCHAR(20) NOT NULL,
  asset_id VARCHAR(20) NOT NULL,
  reported_by VARCHAR(20) NOT NULL,
  reported_at DATE NOT NULL,
  type VARCHAR(30) NOT NULL,
  severity VARCHAR(10) NOT NULL,
  description VARCHAR(500) NOT NULL,
  status VARCHAR(12) NOT NULL,
  assigned_to VARCHAR(20) NULL,
  resolution VARCHAR(300) NULL,
  resolved_at DATE NULL,
  repair_id VARCHAR(20) NULL,
  PRIMARY KEY (id),
  KEY idx_incidents_asset (asset_id),
  KEY idx_incidents_reporter (reported_by),
  KEY idx_incidents_status (status),
  CONSTRAINT fk_incidents_asset FOREIGN KEY (asset_id) REFERENCES assets (id),
  CONSTRAINT fk_incidents_reported_by FOREIGN KEY (reported_by) REFERENCES employees (id),
  CONSTRAINT fk_incidents_assigned_to FOREIGN KEY (assigned_to) REFERENCES employees (id),
  CONSTRAINT fk_incidents_repair FOREIGN KEY (repair_id) REFERENCES repairs (id),
  CONSTRAINT ck_incidents_severity CHECK (severity IN ('Low','Medium','High','Critical'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE repairs ADD CONSTRAINT fk_repairs_incident FOREIGN KEY (incident_id) REFERENCES incidents (id);

-- +migrate Down
ALTER TABLE repairs DROP FOREIGN KEY fk_repairs_incident;
DROP TABLE IF EXISTS incidents;
