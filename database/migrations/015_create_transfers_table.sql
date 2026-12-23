-- +migrate Up
CREATE TABLE transfers (
  id VARCHAR(20) NOT NULL,
  type VARCHAR(10) NOT NULL,
  asset_id VARCHAR(20) NOT NULL,
  from_location_id VARCHAR(20) NULL,
  to_location_id VARCHAR(20) NULL,
  reason VARCHAR(200) NOT NULL,
  requested_by VARCHAR(20) NOT NULL COMMENT 'The requester can never approve their own transfer (enforced in the service layer)',
  requested_at DATE NOT NULL,
  expected_date DATE NULL,
  status VARCHAR(12) NOT NULL,
  completed_at DATE NULL,
  assignment_id VARCHAR(20) NULL,
  from_holder_type VARCHAR(12) NULL,
  from_holder_id VARCHAR(20) NULL,
  to_holder_type VARCHAR(12) NULL,
  to_holder_id VARCHAR(20) NULL,
  to_contact_id VARCHAR(20) NULL,
  PRIMARY KEY (id),
  KEY idx_transfers_asset (asset_id),
  CONSTRAINT fk_transfers_asset FOREIGN KEY (asset_id) REFERENCES assets (id),
  CONSTRAINT fk_transfers_from_location FOREIGN KEY (from_location_id) REFERENCES locations (id),
  CONSTRAINT fk_transfers_to_location FOREIGN KEY (to_location_id) REFERENCES locations (id),
  CONSTRAINT fk_transfers_requested_by FOREIGN KEY (requested_by) REFERENCES employees (id),
  CONSTRAINT fk_transfers_assignment FOREIGN KEY (assignment_id) REFERENCES assignments (id),
  CONSTRAINT ck_transfers_type CHECK (type IN ('Location','Holder')),
  CONSTRAINT ck_transfers_status CHECK (status IN ('Pending','Approved','Completed','Rejected','Cancelled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS transfers;
