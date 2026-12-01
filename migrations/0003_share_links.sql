CREATE TABLE share_links (
  token TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT NULL
);

CREATE INDEX share_links_project_idx ON share_links (project_id);
