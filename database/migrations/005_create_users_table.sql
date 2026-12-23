-- +migrate Up
CREATE TABLE users (
  id VARCHAR(20) NOT NULL,
  employee_id VARCHAR(20) NOT NULL,
  email VARCHAR(150) NOT NULL,
  role_id VARCHAR(20) NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'Active',
  password_hash VARCHAR(255) NULL COMMENT 'NULL in the demo: demo accounts have no password. Store password_hash() output only.',
  last_login_at DATE NULL,
  created_at DATE NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_employee (employee_id),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_role (role_id),
  CONSTRAINT fk_users_employee FOREIGN KEY (employee_id) REFERENCES employees (id),
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles (id),
  CONSTRAINT ck_users_status CHECK (status IN ('Active','Inactive'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS users;
