-- Test-only SQLite mirror of the MySQL tables the API reads and writes (same table and column names, simplified types).
-- NOT a migration. The real schema is database/migrations.
CREATE TABLE sequences (name TEXT PRIMARY KEY, current_value INTEGER NOT NULL DEFAULT 0);
CREATE TABLE locations (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, type TEXT NOT NULL, parent_id TEXT REFERENCES locations(id));
CREATE TABLE departments (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, floor_id TEXT REFERENCES locations(id), is_active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE employees (id TEXT PRIMARY KEY, name TEXT NOT NULL, department_id TEXT NOT NULL REFERENCES departments(id), position TEXT NOT NULL, email TEXT NOT NULL UNIQUE, avatar_url TEXT, phone TEXT, status TEXT NOT NULL DEFAULT 'active', hire_date TEXT NOT NULL);
CREATE TABLE users (id TEXT PRIMARY KEY, employee_id TEXT NOT NULL UNIQUE REFERENCES employees(id), email TEXT NOT NULL UNIQUE, role_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Active', password_hash TEXT, last_login_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, tracking TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE suppliers (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, contact_person TEXT, email TEXT, phone TEXT, is_active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, brand TEXT, model_number TEXT, category_id TEXT NOT NULL REFERENCES categories(id), tracking TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'Unit', unit_cost REAL NOT NULL DEFAULT 0, warranty_months INTEGER NOT NULL DEFAULT 0, min_stock INTEGER NOT NULL DEFAULT 0, specs TEXT, data_bearing INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1, image_url TEXT);
CREATE TABLE assets (id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), serial TEXT NOT NULL, department_id TEXT REFERENCES departments(id), status TEXT NOT NULL DEFAULT 'Available', supplier_id TEXT REFERENCES suppliers(id), location_id TEXT REFERENCES locations(id));
CREATE TABLE assignments (id TEXT PRIMARY KEY, asset_id TEXT NOT NULL REFERENCES assets(id), holder_type TEXT NOT NULL, holder_id TEXT NOT NULL, contact_id TEXT, kind TEXT NOT NULL, start_date TEXT NOT NULL, expected_return TEXT, is_acknowledged INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', end_date TEXT);
CREATE TABLE supply_balances (product_id TEXT NOT NULL, location_id TEXT NOT NULL REFERENCES locations(id), qty INTEGER NOT NULL DEFAULT 0);
CREATE TABLE stock_movements (id TEXT PRIMARY KEY, product_id TEXT NOT NULL, location_id TEXT NOT NULL REFERENCES locations(id), qty INTEGER NOT NULL);
CREATE TABLE clearances (id TEXT PRIMARY KEY, employee_id TEXT NOT NULL, reason TEXT NOT NULL, last_day TEXT NOT NULL, status TEXT NOT NULL);
CREATE TABLE incidents (id TEXT PRIMARY KEY, asset_id TEXT NOT NULL, reported_by TEXT NOT NULL);
CREATE TABLE audit_logs (id TEXT PRIMARY KEY, occurred_at TEXT NOT NULL, actor_id TEXT, actor_name TEXT NOT NULL, role_label TEXT, module TEXT NOT NULL, action TEXT NOT NULL, record TEXT, before_state TEXT, after_state TEXT, reason TEXT);


CREATE TABLE user_preferences (
  employee_id TEXT NOT NULL PRIMARY KEY REFERENCES employees (id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light','dark','system')),
  updated_at TEXT NOT NULL
);

-- Queue and email tables (mirror of migrations 029 and 030, simplified SQLite types).
CREATE TABLE jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  queue TEXT NOT NULL,
  job_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reserved')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  available_at TEXT NOT NULL,
  reserved_at TEXT,
  reserved_by TEXT,
  reservation_token TEXT,
  dedupe_key TEXT UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_jobs_claim ON jobs (queue, status, available_at, id);
CREATE INDEX idx_jobs_stale ON jobs (status, reserved_at);

CREATE TABLE failed_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  original_job_id INTEGER,
  queue TEXT NOT NULL,
  job_type TEXT NOT NULL,
  payload TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  error_code TEXT NOT NULL,
  error_message TEXT,
  failed_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE email_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id TEXT REFERENCES employees (id) ON DELETE SET NULL,
  recipient_email TEXT NOT NULL,
  recipient_name TEXT,
  email_type TEXT NOT NULL,
  template TEXT NOT NULL,
  template_data TEXT,
  subject TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'brevo',
  provider_message_id TEXT,
  delivery_mode TEXT NOT NULL CHECK (delivery_mode IN ('sandbox','development','production')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','accepted','sandbox','retrying','failed','uncertain')),
  idempotency_key TEXT NOT NULL UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0,
  queued_at TEXT NOT NULL,
  processing_at TEXT,
  accepted_at TEXT,
  failed_at TEXT,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_email_logs_status ON email_logs (status);
CREATE INDEX idx_email_logs_employee ON email_logs (employee_id);
CREATE INDEX idx_email_logs_provider_message ON email_logs (provider_message_id);
CREATE INDEX idx_email_logs_created ON email_logs (created_at);

-- Notifications + preferences + Web Push tables (mirrors 027, 031, 032 in simplified SQLite types).
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  to_employee_id TEXT NOT NULL REFERENCES employees (id),
  actor_id TEXT REFERENCES employees (id),
  type TEXT NOT NULL,
  category TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  title TEXT NOT NULL,
  message TEXT,
  reference_type TEXT,
  reference_id TEXT,
  path TEXT,
  employee_path TEXT,
  event_key TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  change_seq INTEGER NOT NULL,
  UNIQUE (to_employee_id, event_key)
);
CREATE TABLE notification_preferences (
  employee_id TEXT NOT NULL PRIMARY KEY REFERENCES employees (id) ON DELETE CASCADE,
  sound_enabled INTEGER NOT NULL DEFAULT 0,
  toast_enabled INTEGER NOT NULL DEFAULT 1,
  muted_types TEXT NOT NULL DEFAULT '[]',
  push_enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE TABLE push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id TEXT NOT NULL REFERENCES employees (id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  endpoint_hash TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  content_encoding TEXT NOT NULL DEFAULT 'aes128gcm' CHECK (content_encoding IN ('aes128gcm','aesgcm')),
  device_name TEXT,
  browser_name TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_used_at TEXT,
  expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_push_subscriptions_employee ON push_subscriptions (employee_id, enabled);
CREATE TABLE push_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  notification_id TEXT NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
  subscription_id INTEGER NOT NULL REFERENCES push_subscriptions (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','accepted','retrying','failed','uncertain','skipped')),
  attempts INTEGER NOT NULL DEFAULT 0,
  provider_status INTEGER,
  error_code TEXT,
  error_message TEXT,
  accepted_at TEXT,
  failed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (notification_id, subscription_id)
);
CREATE INDEX idx_push_deliveries_status ON push_deliveries (status, updated_at);

-- Password reset tokens (mirror of migration 033).
CREATE TABLE password_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES employees (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  requested_email TEXT NOT NULL,
  requested_ip TEXT,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_password_resets_user ON password_resets (user_id, used_at);
