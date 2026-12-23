-- +migrate Up
-- One row per intended email. Written in the same transaction as the job, so a rolled-back business change never leaves an email behind.
CREATE TABLE email_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  employee_id VARCHAR(20) NULL COMMENT 'Recipient person when the email is addressed to an employee.',
  recipient_email VARCHAR(254) NOT NULL COMMENT 'Authorised recipient at queue time (snapshot).',
  recipient_name VARCHAR(120) NULL,
  email_type VARCHAR(60) NOT NULL COMMENT 'Business event type, e.g. assignment-reminder.',
  template VARCHAR(60) NOT NULL COMMENT 'Allowlisted template name rendered by EmailTemplateService.',
  template_data JSON NULL COMMENT 'Immutable snapshot of the template variables (no secrets).',
  subject VARCHAR(255) NOT NULL,
  provider VARCHAR(20) NOT NULL DEFAULT 'brevo',
  provider_message_id VARCHAR(120) NULL,
  delivery_mode VARCHAR(20) NOT NULL COMMENT 'Mode at queue time: sandbox, development or production.',
  status VARCHAR(20) NOT NULL DEFAULT 'queued',
  idempotency_key VARCHAR(160) NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  queued_at DATETIME NOT NULL COMMENT 'UTC',
  processing_at DATETIME NULL COMMENT 'UTC. Set before the provider call starts.',
  accepted_at DATETIME NULL COMMENT 'UTC. Provider returned 201 (accepted, not proof of delivery).',
  failed_at DATETIME NULL COMMENT 'UTC',
  error_code VARCHAR(60) NULL,
  error_message VARCHAR(500) NULL COMMENT 'Sanitised, never contains credentials or raw provider responses.',
  created_at DATETIME NOT NULL COMMENT 'UTC',
  updated_at DATETIME NOT NULL COMMENT 'UTC',
  PRIMARY KEY (id),
  UNIQUE KEY uq_email_logs_idempotency (idempotency_key),
  KEY idx_email_logs_status (status),
  KEY idx_email_logs_employee (employee_id),
  KEY idx_email_logs_provider_message (provider_message_id),
  KEY idx_email_logs_created (created_at),
  KEY idx_email_logs_status_created (status, created_at),
  CONSTRAINT fk_email_logs_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE SET NULL,
  CONSTRAINT ck_email_logs_mode CHECK (delivery_mode IN ('sandbox','development','production')),
  CONSTRAINT ck_email_logs_status CHECK (status IN ('queued','processing','accepted','sandbox','retrying','failed','uncertain'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Email processing history. Brevo 201 = accepted; delivered/bounced require provider webhooks (not implemented).';

-- +migrate Down
DROP TABLE IF EXISTS email_logs;
