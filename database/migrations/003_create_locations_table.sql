-- +migrate Up
CREATE TABLE locations (
  id VARCHAR(20) NOT NULL,
  name VARCHAR(120) NOT NULL,
  type VARCHAR(30) NOT NULL,
  parent_id VARCHAR(20) NULL,
  PRIMARY KEY (id),
  KEY idx_locations_parent (parent_id),
  CONSTRAINT fk_locations_parent FOREIGN KEY (parent_id) REFERENCES locations (id) ON DELETE RESTRICT,
  CONSTRAINT ck_locations_type CHECK (type IN ('Site','Storage area','Floor','Room'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE departments ADD CONSTRAINT fk_departments_floor FOREIGN KEY (floor_id) REFERENCES locations (id);

-- +migrate Down
ALTER TABLE departments DROP FOREIGN KEY fk_departments_floor;
DROP TABLE IF EXISTS locations;
