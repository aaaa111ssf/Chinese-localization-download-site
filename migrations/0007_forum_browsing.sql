-- 「我参与的」按回复者查找对应主题，旧帖无需迁移。
CREATE INDEX IF NOT EXISTS idx_forum_replies_author ON forum_replies(user_key, post_id);
