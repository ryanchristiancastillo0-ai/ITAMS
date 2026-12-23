-- +migrate Up
-- Single-use, hashed password reset tokens (one active link per account, 60 minute expiry).
CREATE TABLE password_resets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(20) NOT NULL,
  employee_id VARCHAR(20) NOT NULL,
  token_hash CHAR(64) NOT NULL COMMENT 'SHA-256 of the token sent by email; the plaintext token is never stored.',
  requested_email VARCHAR(150) NOT NULL,
  requested_ip VARCHAR(45) NULL,
  expires_at DATETIME NOT NULL COMMENT 'UTC',
  used_at DATETIME NULL COMMENT 'UTC',
  created_at DATETIME NOT NULL COMMENT 'UTC',
  PRIMARY KEY (id),
  UNIQUE KEY uq_password_resets_token (token_hash),
  KEY idx_password_resets_user (user_id, used_at),
  KEY idx_password_resets_expires (expires_at),
  CONSTRAINT fk_password_resets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_password_resets_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Password reset links. Tokens are stored hashed and marked used on success or failed delivery.';

-- +migrate Down
DROP TABLE IF EXISTS password_resets;
