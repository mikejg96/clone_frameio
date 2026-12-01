CREATE TABLE share_visits (
  token TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  opens INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (token, visitor_id)
);
