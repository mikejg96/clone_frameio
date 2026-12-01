ALTER TABLE share_links ADD COLUMN target_type TEXT NOT NULL DEFAULT 'project';
ALTER TABLE share_links ADD COLUMN file_id TEXT NULL;
ALTER TABLE share_links ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE share_links ADD COLUMN allow_comments INTEGER NOT NULL DEFAULT 1;
ALTER TABLE share_links ADD COLUMN expires_at TEXT NULL;
ALTER TABLE share_links ADD COLUMN last_opened_at TEXT NULL;
