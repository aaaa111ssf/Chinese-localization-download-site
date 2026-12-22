-- 交流区用户头像：按浏览器身份保存压缩后的小头像
CREATE TABLE IF NOT EXISTS forum_profiles (
  user_key TEXT PRIMARY KEY,
  avatar TEXT NOT NULL DEFAULT '',
  updated_at TEXT DEFAULT (datetime('now'))
);
