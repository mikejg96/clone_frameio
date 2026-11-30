CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  file_id TEXT NOT NULL,
  parent_id TEXT NULL REFERENCES comments(id),
  author_name TEXT NOT NULL,
  author_client_id TEXT NOT NULL,
  body TEXT NOT NULL,
  time_ms INTEGER NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT NULL
);

CREATE INDEX comments_file_created_at_idx ON comments (file_id, created_at);
