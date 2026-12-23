-- +migrate Up
CREATE TABLE audit_logs (
  id VARCHAR(20) NOT NULL,
  occurred_at DATETIME NOT NULL,
  actor_id VARCHAR(20) NULL,
  actor_name VARCHAR(120) NOT NULL,
  role_label VARCHAR(40) NULL,
  module VARCHAR(40) NOT NULL,
  action VARCHAR(120) NOT NULL,
  record VARCHAR(160) NULL,
  before_state JSON NULL,
  after_state JSON NULL,
  reason VARCHAR(300) NULL,
  PRIMARY KEY (id),
  KEY idx_audit_logs_time (occurred_at),
  KEY idx_audit_logs_actor (actor_id),
  KEY idx_audit_logs_module (module)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Append-only. The application database account should have INSERT and SELECT only, never UPDATE or DELETE.';

-- +migrate Down
DROP TABLE IF EXISTS audit_logs;
