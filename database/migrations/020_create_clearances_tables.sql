-- +migrate Up
CREATE TABLE clearances (
  id VARCHAR(20) NOT NULL,
  employee_id VARCHAR(20) NOT NULL,
  reason VARCHAR(80) NOT NULL,
  last_day DATE NOT NULL,
  status VARCHAR(12) NOT NULL,
  started_at DATE NOT NULL,
  started_by VARCHAR(20) NOT NULL,
  completed_at DATE NULL,
  PRIMARY KEY (id),
  KEY idx_clearances_employee (employee_id),
  CONSTRAINT fk_clearances_employee FOREIGN KEY (employee_id) REFERENCES employees (id),
  CONSTRAINT fk_clearances_started_by FOREIGN KEY (started_by) REFERENCES employees (id),
  CONSTRAINT ck_clearances_status CHECK (status IN ('Pending','In Progress','Cleared','Cancelled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE clearance_items (
  clearance_id VARCHAR(20) NOT NULL,
  item_key VARCHAR(30) NOT NULL,
  sort_order TINYINT UNSIGNED NOT NULL,
  label VARCHAR(150) NOT NULL,
  is_auto TINYINT(1) NOT NULL DEFAULT 0,
  status VARCHAR(10) NOT NULL DEFAULT 'Pending',
  done_at DATE NULL,
  done_by VARCHAR(20) NULL,
  note VARCHAR(200) NULL,
  PRIMARY KEY (clearance_id, item_key),
  CONSTRAINT fk_clearance_items_clearance FOREIGN KEY (clearance_id) REFERENCES clearances (id) ON DELETE CASCADE,
  CONSTRAINT fk_clearance_items_done_by FOREIGN KEY (done_by) REFERENCES employees (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS clearance_items;
DROP TABLE IF EXISTS clearances;
