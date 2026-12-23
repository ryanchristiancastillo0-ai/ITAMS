-- +migrate Up
-- Reusable database-backed job queue (emails first; future approved job types reuse the same tables).
CREATE TABLE jobs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  queue VARCHAR(40) NOT NULL,
  job_type VARCHAR(60) NOT NULL,
  payload JSON NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 3,
  available_at DATETIME NOT NULL COMMENT 'UTC. The job may be claimed at or after this moment.',
  reserved_at DATETIME NULL COMMENT 'UTC. Set when a worker claims the job.',
  reserved_by VARCHAR(100) NULL,
  reservation_token CHAR(36) NULL COMMENT 'Guards every settlement write so an expired worker cannot overwrite a newer claim.',
  dedupe_key VARCHAR(160) NULL COMMENT 'Optional application-level duplicate guard.',
  created_at DATETIME NOT NULL COMMENT 'UTC',
  updated_at DATETIME NOT NULL COMMENT 'UTC',
  PRIMARY KEY (id),
  UNIQUE KEY uq_jobs_dedupe (dedupe_key),
  KEY idx_jobs_claim (queue, status, available_at, id),
  KEY idx_jobs_stale (status, reserved_at),
  CONSTRAINT ck_jobs_status CHECK (status IN ('pending','reserved'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Pending and reserved jobs. Completed jobs are deleted; terminal failures move to failed_jobs.';

CREATE TABLE failed_jobs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  original_job_id BIGINT UNSIGNED NULL,
  queue VARCHAR(40) NOT NULL,
  job_type VARCHAR(60) NOT NULL,
  payload JSON NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  error_code VARCHAR(60) NOT NULL,
  error_message VARCHAR(500) NULL,
  failed_at DATETIME NOT NULL COMMENT 'UTC',
  created_at DATETIME NOT NULL COMMENT 'UTC',
  PRIMARY KEY (id),
  KEY idx_failed_jobs_queue (queue, failed_at),
  KEY idx_failed_jobs_type (job_type),
  KEY idx_failed_jobs_original (original_job_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Permanent failures. Never retried automatically.';

-- +migrate Down
DROP TABLE IF EXISTS failed_jobs;
DROP TABLE IF EXISTS jobs;
