-- +migrate Up
CREATE TABLE departments (
  id VARCHAR(20) NOT NULL,
  name VARCHAR(100) NOT NULL,
  floor_id VARCHAR(20) NULL COMMENT 'The floor this department sits on (FK added with the locations table)',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_departments_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS departments;
