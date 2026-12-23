-- +migrate Up
-- Notifications become one row per recipient: read state, mark-unread, unique event keys and per-person history all become simple.
-- Seeded demo notifications are replaced (run: php bin/seed.php --only=RequestSeeder,NotificationSeeder).
DROP TABLE IF EXISTS notification_reads;
DROP TABLE IF EXISTS notifications;

CREATE TABLE notifications (
  id VARCHAR(20) NOT NULL,
  to_employee_id VARCHAR(20) NOT NULL COMMENT 'The one person this row belongs to',
  actor_id VARCHAR(20) NULL COMMENT 'Who caused the event; NULL for system events',
  type VARCHAR(20) NOT NULL COMMENT 'Module group used for preferences and filters (request, return, incident, ...)',
  category VARCHAR(20) NOT NULL COMMENT 'Semantic look: information, success, warning, critical, assignment, pending, system, rejection',
  priority VARCHAR(10) NOT NULL DEFAULT 'normal',
  title VARCHAR(300) NOT NULL,
  message VARCHAR(300) NULL,
  reference_type VARCHAR(30) NULL,
  reference_id VARCHAR(30) NULL,
  path VARCHAR(200) NULL COMMENT 'Internal destination for staff portals (portal prefix is added when read)',
  employee_path VARCHAR(200) NULL COMMENT 'Internal destination for the employee portal',
  event_key VARCHAR(120) NOT NULL COMMENT 'Identifies the business event so it is never delivered twice to one person',
  read_at DATETIME NULL COMMENT 'UTC. NULL = unread',
  created_at DATETIME NOT NULL COMMENT 'UTC',
  updated_at DATETIME NOT NULL COMMENT 'UTC',
  change_seq BIGINT UNSIGNED NOT NULL COMMENT 'Ever-increasing change counter: lets the browser ask "what changed since N?"',
  PRIMARY KEY (id),
  UNIQUE KEY uq_notifications_event (to_employee_id, event_key),
  KEY idx_notifications_recent (to_employee_id, created_at),
  KEY idx_notifications_unread (to_employee_id, read_at),
  KEY idx_notifications_changes (to_employee_id, change_seq),
  CONSTRAINT fk_notifications_to FOREIGN KEY (to_employee_id) REFERENCES employees (id),
  CONSTRAINT fk_notifications_actor FOREIGN KEY (actor_id) REFERENCES employees (id),
  CONSTRAINT ck_notifications_priority CHECK (priority IN ('low','normal','high','urgent'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notification_preferences (
  employee_id VARCHAR(20) NOT NULL,
  sound_enabled TINYINT(1) NOT NULL DEFAULT 0,
  toast_enabled TINYINT(1) NOT NULL DEFAULT 1,
  muted_types JSON NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (employee_id),
  CONSTRAINT fk_notification_prefs_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS notification_preferences;
DROP TABLE IF EXISTS notifications;
CREATE TABLE notifications (
  id VARCHAR(20) NOT NULL,
  to_employee_id VARCHAR(20) NULL,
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
