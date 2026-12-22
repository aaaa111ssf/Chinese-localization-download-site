-- 交流区回复表：支持回复帖子以及回复某一条回复
CREATE TABLE IF NOT EXISTS forum_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  user_key TEXT NOT NULL,
  nick TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  reply_to_id INTEGER,
  reply_to_nick TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_forum_replies_post ON forum_replies(post_id, id);
