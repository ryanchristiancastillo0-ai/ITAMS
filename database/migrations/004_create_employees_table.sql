-- +migrate Up
CREATE TABLE employees (
  id VARCHAR(20) NOT NULL,
  name VARCHAR(120) NOT NULL,
  department_id VARCHAR(20) NOT NULL,
  position VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL,
  phone VARCHAR(20) NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'active',
  hire_date DATE NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employees_email (email),
  KEY idx_employees_department (department_id),
  CONSTRAINT fk_employees_department FOREIGN KEY (department_id) REFERENCES departments (id),
  CONSTRAINT ck_employees_status CHECK (status IN ('active','inactive'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS employees;
