-- +migrate Up
CREATE TABLE sequences (
  name VARCHAR(40) NOT NULL,
  current_value BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Human-readable id counters (DEP-03, AST-000121). Incremented inside the caller transaction.';

-- +migrate Down
DROP TABLE IF EXISTS sequences;
