-- +migrate Up
-- Account-wide Web Push opt-out (existing rows default to enabled; push still requires an explicit browser subscription).
ALTER TABLE notification_preferences ADD COLUMN push_enabled TINYINT(1) NOT NULL DEFAULT 1 AFTER muted_types;

-- +migrate Down
ALTER TABLE notification_preferences DROP COLUMN push_enabled;
