-- +migrate Up
CREATE TABLE record_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  record_type VARCHAR(20) NOT NULL COMMENT 'issuance, transfer, return, incident, repair, retirement, clearance, request, physical_count',
  record_id VARCHAR(20) NOT NULL,
  seq SMALLINT UNSIGNED NOT NULL,
  event_date DATE NOT NULL,
  status VARCHAR(40) NOT NULL,
  actor VARCHAR(120) NULL,
  note VARCHAR(300) NULL,
  reference VARCHAR(40) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_record_events_seq (record_type, record_id, seq),
  KEY idx_record_events_record (record_type, record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS record_events;
