-- +migrate Up
-- Web Push browser subscriptions (one row per browser push endpoint) and per-notification delivery tracking.
CREATE TABLE push_subscriptions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  employee_id VARCHAR(20) NOT NULL COMMENT 'The account that owns this browser subscription.',
  endpoint TEXT NOT NULL COMMENT 'Full push service endpoint URL (sensitive, never shown in UI/logs).',
  endpoint_hash CHAR(64) NOT NULL COMMENT 'SHA-256 hex of the endpoint: unique lookup + duplicate guard.',
  p256dh VARCHAR(255) NOT NULL COMMENT 'Browser public key (base64url) for payload encryption.',
  auth VARCHAR(255) NOT NULL COMMENT 'Browser auth secret (base64url).',
  content_encoding VARCHAR(20) NOT NULL DEFAULT 'aes128gcm',
  device_name VARCHAR(120) NULL,
  browser_name VARCHAR(80) NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  last_used_at DATETIME NULL COMMENT 'UTC',
  expires_at DATETIME NULL COMMENT 'UTC',
  revoked_at DATETIME NULL COMMENT 'UTC',
  created_at DATETIME NOT NULL COMMENT 'UTC',
  updated_at DATETIME NOT NULL COMMENT 'UTC',
  PRIMARY KEY (id),
  UNIQUE KEY uq_push_subscriptions_endpoint (endpoint_hash),
  KEY idx_push_subscriptions_employee (employee_id, enabled),
  KEY idx_push_subscriptions_revoked (revoked_at),
  CONSTRAINT fk_push_subscriptions_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE,
  CONSTRAINT ck_push_subscriptions_encoding CHECK (content_encoding IN ('aes128gcm','aesgcm'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Browser push subscriptions. One active endpoint belongs to exactly one account at a time.';

CREATE TABLE push_deliveries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  notification_id VARCHAR(20) NOT NULL,
  subscription_id BIGINT UNSIGNED NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'queued',
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  provider_status SMALLINT UNSIGNED NULL COMMENT 'HTTP status returned by the browser push service.',
  error_code VARCHAR(60) NULL,
  error_message VARCHAR(500) NULL,
  accepted_at DATETIME NULL COMMENT 'UTC. Provider accepted the push message (not proof the device displayed it).',
  failed_at DATETIME NULL COMMENT 'UTC',
  created_at DATETIME NOT NULL COMMENT 'UTC',
  updated_at DATETIME NOT NULL COMMENT 'UTC',
  PRIMARY KEY (id),
  UNIQUE KEY uq_push_deliveries_event (notification_id, subscription_id),
  KEY idx_push_deliveries_status (status, updated_at),
  KEY idx_push_deliveries_subscription (subscription_id),
  CONSTRAINT fk_push_deliveries_notification FOREIGN KEY (notification_id) REFERENCES notifications (id) ON DELETE CASCADE,
  CONSTRAINT fk_push_deliveries_subscription FOREIGN KEY (subscription_id) REFERENCES push_subscriptions (id) ON DELETE CASCADE,
  CONSTRAINT ck_push_deliveries_status CHECK (status IN ('queued','processing','accepted','retrying','failed','uncertain','skipped'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='One row per (notification, device subscription); duplicate prevention for push queue jobs.';

-- +migrate Down
DROP TABLE IF EXISTS push_deliveries;
DROP TABLE IF EXISTS push_subscriptions;
