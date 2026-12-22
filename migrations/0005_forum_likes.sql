-- 交流区点赞：按浏览器身份记录帖子/回复的赞
CREATE TABLE IF NOT EXISTS forum_likes (
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  user_key TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (target_type, target_id, user_key)
);
CREATE INDEX IF NOT EXISTS idx_forum_likes_target ON forum_likes(target_type, target_id);
