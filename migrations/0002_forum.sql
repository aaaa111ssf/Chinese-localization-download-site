-- 交流区：帖子、角色（站主/管理员）、邀请码与公告
CREATE TABLE IF NOT EXISTS forum_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_key TEXT NOT NULL,
  nick TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  content TEXT NOT NULL,
  mod_ref TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_forum_posts_created ON forum_posts(pinned DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_forum_posts_user ON forum_posts(user_key);

CREATE TABLE IF NOT EXISTS forum_roles (
  user_key TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  nick TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS forum_invites (
  code TEXT PRIMARY KEY,
  role TEXT NOT NULL DEFAULT 'admin',
  created_by TEXT,
  used_by TEXT,
  expires_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS forum_config (
  key TEXT PRIMARY KEY,
  value TEXT
);
