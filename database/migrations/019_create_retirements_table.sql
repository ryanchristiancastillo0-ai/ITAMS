-- +migrate Up
CREATE TABLE retirements (
  id VARCHAR(20) NOT NULL,
  asset_id VARCHAR(20) NOT NULL,
  reason VARCHAR(200) NOT NULL,
  method VARCHAR(30) NOT NULL,
  proposed_by VARCHAR(20) NOT NULL COMMENT 'The proposer can never approve their own proposal (enforced in the service layer)',
  proposed_at DATE NOT NULL,
  status VARCHAR(12) NOT NULL,
  approved_by VARCHAR(20) NULL,
  approved_at DATE NULL,
  completed_at DATE NULL,
  data_wiped TINYINT(1) NULL,
  certificate_ref VARCHAR(60) NULL,
  notes VARCHAR(300) NULL,
  book_value DECIMAL(12,2) NULL,
  PRIMARY KEY (id),
  KEY idx_retirements_asset (asset_id),
  CONSTRAINT fk_retirements_asset FOREIGN KEY (asset_id) REFERENCES assets (id),
  CONSTRAINT fk_retirements_proposed_by FOREIGN KEY (proposed_by) REFERENCES employees (id),
  CONSTRAINT fk_retirements_approved_by FOREIGN KEY (approved_by) REFERENCES employees (id),
  CONSTRAINT ck_retirements_status CHECK (status IN ('Proposed','Approved','Rejected','Completed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS retirements;
