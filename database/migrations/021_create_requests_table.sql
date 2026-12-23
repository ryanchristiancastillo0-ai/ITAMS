-- +migrate Up
CREATE TABLE requests (
  id VARCHAR(20) NOT NULL,
  requester_id VARCHAR(20) NOT NULL,
  kind VARCHAR(10) NOT NULL,
  category_id VARCHAR(20) NOT NULL,
  product_id VARCHAR(20) NOT NULL,
  qty INT UNSIGNED NOT NULL DEFAULT 1,
  needed_by DATE NOT NULL,
  justification VARCHAR(300) NOT NULL,
  notes VARCHAR(200) NULL,
  created_at DATE NOT NULL,
  status VARCHAR(20) NOT NULL,
  decided_by VARCHAR(20) NULL,
  decided_at DATE NULL,
  decision_note VARCHAR(300) NULL,
  fulfilment_type VARCHAR(12) NULL,
  fulfilment_ref VARCHAR(20) NULL,
  PRIMARY KEY (id),
  KEY idx_requests_requester (requester_id),
  KEY idx_requests_status (status),
  CONSTRAINT fk_requests_requester FOREIGN KEY (requester_id) REFERENCES employees (id),
  CONSTRAINT fk_requests_category FOREIGN KEY (category_id) REFERENCES categories (id),
  CONSTRAINT fk_requests_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_requests_decided_by FOREIGN KEY (decided_by) REFERENCES employees (id),
  CONSTRAINT ck_requests_kind CHECK (kind IN ('Equipment','Supply')),
  CONSTRAINT ck_requests_status CHECK (status IN ('Pending','Approved','Waiting for Stock','Fulfilled','Rejected','Cancelled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS requests;
