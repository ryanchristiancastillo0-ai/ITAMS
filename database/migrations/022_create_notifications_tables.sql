-- +migrate Up
CREATE TABLE notifications (
  id VARCHAR(20) NOT NULL,
  to_employee_id VARCHAR(20) NULL COMMENT 'A specific person, or NULL when addressed to a role',
  to_role VARCHAR(20) NULL,
  by_employee_id VARCHAR(20) NULL,
  type VARCHAR(20) NOT NULL,
  text VARCHAR(300) NOT NULL,
  path VARCHAR(200) NULL,
  employee_path VARCHAR(200) NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_notifications_to_employee (to_employee_id),
  KEY idx_notifications_to_role (to_role),
  CONSTRAINT fk_notifications_to_employee FOREIGN KEY (to_employee_id) REFERENCES employees (id),
  CONSTRAINT fk_notifications_to_role FOREIGN KEY (to_role) REFERENCES roles (id),
  CONSTRAINT fk_notifications_by_employee FOREIGN KEY (by_employee_id) REFERENCES employees (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notification_reads (
  employee_id VARCHAR(20) NOT NULL,
  notification_id VARCHAR(20) NOT NULL,
  read_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (employee_id, notification_id),
  CONSTRAINT fk_notification_reads_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE,
  CONSTRAINT fk_notification_reads_notification FOREIGN KEY (notification_id) REFERENCES notifications (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS notification_reads;
DROP TABLE IF EXISTS notifications;
