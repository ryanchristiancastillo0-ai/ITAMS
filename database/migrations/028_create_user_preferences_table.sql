-- +migrate Up
-- Personal, per-person interface preferences (currently the colour theme). One row per employee, created on first save.
CREATE TABLE user_preferences (
  employee_id VARCHAR(20) NOT NULL,
  theme VARCHAR(6) NOT NULL DEFAULT 'light',
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (employee_id),
  CONSTRAINT fk_user_preferences_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE,
  CONSTRAINT ck_user_preferences_theme CHECK (theme IN ('light','dark','system'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS user_preferences;
