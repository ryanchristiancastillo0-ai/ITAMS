-- +migrate Up
CREATE TABLE roles (
  id VARCHAR(20) NOT NULL,
  label VARCHAR(40) NOT NULL,
  portal_prefix VARCHAR(20) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_prefix (portal_prefix)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE role_permissions (
  role_id VARCHAR(20) NOT NULL,
  capability VARCHAR(60) NOT NULL,
  PRIMARY KEY (role_id, capability),
  CONSTRAINT fk_role_permissions_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS role_permissions;
DROP TABLE IF EXISTS roles;
