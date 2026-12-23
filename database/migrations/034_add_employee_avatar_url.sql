-- +migrate Up
-- Employee profile picture URL, stored on the employee record (single source of truth for directory, profile, topbar, API).
-- NULL means "no picture": the UI renders the local generic silhouette placeholder; the placeholder URL is never stored.
ALTER TABLE employees ADD COLUMN avatar_url VARCHAR(500) NULL DEFAULT NULL AFTER email;

-- +migrate Down
ALTER TABLE employees DROP COLUMN avatar_url;
