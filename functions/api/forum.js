// 交流区接口：发帖、引用模组、置顶/删除、站主与管理员权限
// GET  /api/forum?page=&q=&scope=&sort= 或 ?post=&replyPage=&reply=
// POST /api/forum { action, ... }
import { consumeMinInterval, consumeRateLimit, ensureUserCookie, getUserKey, isSameOriginWrite, json } from '../_lib.js';

const MAX_BODY_BYTES = 8192;
const MAX_AVATAR_BODY_BYTES = 100000;
const USER_MAX_LENGTH = 300;
const STAFF_MAX_LENGTH = 500;
const MAX_PINNED = 3;
const TOPICS_PER_PAGE = 12;
const REPLIES_PER_PAGE = 20;
const PREVIEW_REPLIES = 3;
const ROLE_LABELS = { owner: '站主', admin: '管理员', user: '游客' };

const SCHEMA_STATEMENTS = [
    `CREATE TABLE IF NOT EXISTS forum_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_key TEXT NOT NULL, nick TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user', content TEXT NOT NULL, mod_ref TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT (datetime('now'))
    )`,
    'CREATE INDEX IF NOT EXISTS idx_forum_posts_created ON forum_posts(pinned DESC, id DESC)',
    'CREATE INDEX IF NOT EXISTS idx_forum_posts_user ON forum_posts(user_key)',
    `CREATE TABLE IF NOT EXISTS forum_roles (
      user_key TEXT PRIMARY KEY, role TEXT NOT NULL, nick TEXT NOT NULL DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS forum_invites (
      code TEXT PRIMARY KEY, role TEXT NOT NULL DEFAULT 'admin', created_by TEXT,
      used_by TEXT, expires_at TEXT, created_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS forum_config (key TEXT PRIMARY KEY, value TEXT)`,
    `CREATE TABLE IF NOT EXISTS forum_replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL,
      user_key TEXT NOT NULL, nick TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user',
      reply_to_id INTEGER, reply_to_nick TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now'))
    )`,
    'CREATE INDEX IF NOT EXISTS idx_forum_replies_post ON forum_replies(post_id, id)',
    'CREATE INDEX IF NOT EXISTS idx_forum_replies_author ON forum_replies(user_key, post_id)',
    `CREATE TABLE IF NOT EXISTS forum_profiles (
      user_key TEXT PRIMARY KEY, avatar TEXT NOT NULL DEFAULT '',
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS forum_likes (
      target_type TEXT NOT NULL, target_id INTEGER NOT NULL, user_key TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (target_type, target_id, user_key)
    )`,
    'CREATE INDEX IF NOT EXISTS idx_forum_likes_target ON forum_likes(target_type, target_id)',
    `CREATE TABLE IF NOT EXISTS forum_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      nick TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS forum_sessions (
      token_hash TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    )`,
    'CREATE INDEX IF NOT EXISTS idx_forum_sessions_account ON forum_sessions(account_id)'
];
let schemaReady = false;

async function ensureSchema(db) {
    if (schemaReady) return;
    if (typeof db.batch === 'function') {
        await db.batch(SCHEMA_STATEMENTS.map(sql => db.prepare(sql)));
    } else {
        for (const sql of SCHEMA_STATEMENTS) await db.prepare(sql).run();
    }
    schemaReady = true;
}

function countChars(text) {
    return Array.from(String(text || '')).length;
}

function shortHash(value) {
    let hash = 0;
    const str = String(value || '');
    for (let i = 0; i < str.length; i++) hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
    return (hash >>> 0).toString(36);
}

function toHex(buffer) {
    return Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function sha256(text) {
    const data = new TextEncoder().encode(text);
    return toHex(await crypto.subtle.digest('SHA-256', data));
}

const PBKDF2_ITERATIONS = 100000;

async function pbkdf2(password, salt, iterations) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: iterations, hash: 'SHA-256' }, key, 256);
    return toHex(bits);
}

function safeEqualHex(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

async function hashPassword(password, salt) {
    return pbkdf2(password, salt, PBKDF2_ITERATIONS);
}

// 兼容旧格式（加盐 SHA-256）与新格式（PBKDF2）
async function verifyOwnerPassword(stored, password) {
    const parts = String(stored || '').split('$');
    if (parts.length === 4 && parts[0] === 'pbkdf2') {
        const iterations = Math.min(100000, Math.max(10000, Number(parts[1]) || PBKDF2_ITERATIONS));
        return safeEqualHex(await pbkdf2(password, parts[2], iterations), parts[3]);
    }
    const legacy = String(stored || '').split(':');
    if (legacy.length !== 2 || !legacy[1]) return false;
    return safeEqualHex(await sha256(legacy[0] + ':' + password), legacy[1]);
}

function makeSalt() {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function makeInviteCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    return Array.from(bytes).map(b => alphabet[b % alphabet.length]).join('');
}

// 从 Cookie 请求头里取某一个键的值
function readCookieValue(request, name) {
    const header = request.headers.get('Cookie') || '';
    for (const part of header.split(';')) {
        const index = part.indexOf('=');
        if (index < 0) continue;
        if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
    }
    return '';
}

function sessionCookie(token) {
    return 'sfs_sid=' + token + '; Path=/; Max-Age=' + (30 * 86400) + '; HttpOnly; SameSite=Lax; Secure';
}

function clearSessionCookie() {
    return 'sfs_sid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure';
}

// 已登录账号用 acct:<id> 作为稳定身份，游客继续用浏览器 cookie 身份
async function resolveIdentity(request, db) {
    const token = readCookieValue(request, 'sfs_sid');
    if (token && token.length >= 32) {
        const tokenHash = await sha256(token);
        const row = await db.prepare(
            "SELECT s.account_id, a.username, a.nick FROM forum_sessions s JOIN forum_accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND s.expires_at > datetime('now')"
        ).bind(tokenHash).first();
        if (row) {
            return {
                key: 'acct:' + row.account_id,
                account: { id: row.account_id, username: row.username, nick: row.nick },
                token: token,
                cookie: null
            };
        }
    }
    const cookie = ensureUserCookie(request);
    return { key: getUserKey(request, cookie || ''), account: null, token: '', cookie: cookie };
}

function validateUsername(raw) {
    const username = String(raw || '').trim();
    if (!/^[A-Za-z0-9_\u4e00-\u9fa5]{3,20}$/.test(username)) {
        return { error: '用户名需为 3 到 20 位字母、数字、下划线或中文' };
    }
    return { username };
}

function validateAccountPassword(raw) {
    const password = String(raw || '');
    if (password.length < 8 || password.length > 64) return { error: '密码需为 8 到 64 位' };
    return { password };
}

function validateNick(raw, fallback) {
    const nick = String(raw || '').trim() || String(fallback || '').trim();
    if (!nick) return { error: '请填写昵称' };
    if (countChars(nick) > 16) return { error: '昵称最多 16 个字' };
    if (/[\u0000-\u001f\u007f]/.test(nick)) return { error: '昵称包含非法字符' };
    return { nick };
}

async function createSession(db, accountId) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const token = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
    const tokenHash = await sha256(token);
    try { await db.prepare("DELETE FROM forum_sessions WHERE expires_at <= datetime('now')").run(); } catch (e) {}
    await db.prepare(
        "INSERT INTO forum_sessions (token_hash, account_id, expires_at) VALUES (?, ?, datetime('now', '+30 days'))"
    ).bind(tokenHash, accountId).run();
    return token;
}

function formatPost(row, me, myKey, avatar) {
    if (!row) return null;
    const role = ['owner', 'admin'].includes(row.role) ? row.role : 'user';
    const isOwner = me.role === 'owner';
    const isStaff = isOwner || me.role === 'admin';
    return {
        id: row.id,
        nick: row.nick,
        role,
        roleLabel: ROLE_LABELS[role],
        content: row.content,
        modRef: row.mod_ref || '',
        pinned: Boolean(row.pinned),
        createdAt: row.created_at || '',
        mine: row.user_key === myKey,
        avatar: avatar || '',
        likeCount: 0,
        liked: false,
        canDelete: isOwner || (me.role === 'admin' && role !== 'owner'),
        canPin: isStaff
    };
}

function formatReply(row, me, myKey, isOp, avatar) {
    if (!row) return null;
    const role = ['owner', 'admin'].includes(row.role) ? row.role : 'user';
    const canDelete = me.role === 'owner' || (me.role === 'admin' && role !== 'owner');
    return {
        id: row.id,
        postId: row.post_id,
        nick: row.nick,
        role,
        roleLabel: ROLE_LABELS[role],
        replyToId: row.reply_to_id || 0,
        replyToNick: row.reply_to_nick || '',
        content: row.content,
        createdAt: row.created_at || '',
        mine: row.user_key === myKey,
        isOp: Boolean(isOp),
        avatar: avatar || '',
        likeCount: 0,
        liked: false,
        canDelete
    };
}

function validatePost(nick, content, modRef, maxLength) {
    const cleanNick = String(nick || '').trim();
    const cleanContent = String(content || '').trim();
    const cleanRef = String(modRef || '').trim();
    if (!cleanNick) return { error: '请先填写昵称' };
    if (countChars(cleanNick) > 16) return { error: '昵称最多 16 个字' };
    if (/[\u0000-\u001f\u007f]/.test(cleanNick)) return { error: '昵称包含非法字符' };
    if (!cleanContent) return { error: '说点什么再发布吧' };
    if (countChars(cleanContent) > maxLength) return { error: '内容最多 ' + maxLength + ' 字' };
    if ((cleanContent.match(/https?:\/\//gi) || []).length > 2) return { error: '内容里的链接太多了（最多 2 个）' };
    if (/([\s\S])\1{19,}/.test(cleanContent)) return { error: '不要连续刷同一个字哦' };
    if (cleanRef && !/^[\p{L}\p{N}-]{1,160}$/u.test(cleanRef)) return { error: '引用的模组不合法' };
    return { nick: cleanNick, content: cleanContent, modRef: cleanRef };
}

async function readRole(db, userKey) {
    const row = await db.prepare('SELECT role, nick FROM forum_roles WHERE user_key = ?').bind(userKey).first();
    if (row && ['owner', 'admin'].includes(row.role)) return { role: row.role, nick: row.nick || '' };
    return { role: 'user', nick: '' };
}

async function getConfig(db, key) {
    const row = await db.prepare('SELECT value FROM forum_config WHERE key = ?').bind(key).first();
    return row ? String(row.value || '') : '';
}

async function setConfig(db, key, value) {
    await db.prepare(
        `INSERT INTO forum_config (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).bind(key, value).run();
}

async function upsertRole(db, userKey, role, nick) {
    await db.prepare(
        `INSERT INTO forum_roles (user_key, role, nick, created_at) VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(user_key) DO UPDATE SET role = excluded.role, nick = excluded.nick`
    ).bind(userKey, role, nick || '').run();
}

// 查询片段只使用固定的表别名。头像和点赞信息仅查询当前页涉及的行。
function displayColumns(alias, type) {
    return `${alias}.*,
        (SELECT avatar FROM forum_profiles WHERE user_key = ${alias}.user_key) AS avatar,
        (SELECT COUNT(*) FROM forum_likes WHERE target_type = '${type}' AND target_id = ${alias}.id) AS likes,
        EXISTS(SELECT 1 FROM forum_likes WHERE target_type = '${type}' AND target_id = ${alias}.id AND user_key = ?) AS liked`;
}

function topicFilter(params, meKey) {
    const conditions = [];
    const values = [];
    const search = (params.get('q') || '').trim();
    const matchReply = '(instr(lower(r.content), lower(?)) OR instr(lower(r.nick), lower(?)))';
    if (search) {
        conditions.push(`(instr(lower(p.content), lower(?)) OR instr(lower(p.nick), lower(?))
            OR instr(lower(p.mod_ref), lower(?)) OR EXISTS(
                SELECT 1 FROM forum_replies r WHERE r.post_id = p.id AND ${matchReply}))`);
        values.push(search, search, search, search, search);
    }
    switch (params.get('scope')) {
        case 'mine':
            conditions.push('p.user_key = ?');
            values.push(meKey);
            break;
        case 'joined':
            conditions.push('(p.user_key = ? OR EXISTS(SELECT 1 FROM forum_replies r WHERE r.user_key = ? AND r.post_id = p.id))');
            values.push(meKey, meKey);
            break;
        case 'unanswered':
            conditions.push('NOT EXISTS(SELECT 1 FROM forum_replies r WHERE r.post_id = p.id)');
            break;
    }
    return {
        where: conditions.length ? 'WHERE ' + conditions.join(' AND ') : '', values,
        match: search ? `(SELECT r.id FROM forum_replies r WHERE r.post_id = p.id AND ${matchReply} ORDER BY r.id DESC LIMIT 1)` : 'NULL',
        matchValues: search ? [search, search] : []
    };
}

function pageNumber(input, pages) {
    const value = Number(input);
    return Number.isSafeInteger(value) && value > 0 ? Math.min(value, Math.max(1, pages)) : 1;
}

async function readTopics(db, params, meKey, postId) {
    const filter = postId ? { where: 'WHERE p.id = ?', values: [postId], match: 'NULL', matchValues: [] } : topicFilter(params, meKey);
    const countReplies = '(SELECT COUNT(*) FROM forum_replies r WHERE r.post_id = p.id)';
    const totals = await db.prepare(`SELECT COUNT(*) AS topics, COALESCE(SUM(${countReplies}), 0) AS replies
        FROM forum_posts p ${filter.where}`).bind(...filter.values).first();
    const pages = Math.ceil(totals.topics / TOPICS_PER_PAGE);
    const page = postId ? 1 : pageNumber(params.get('page'), pages);
    const order = params.get('sort') === 'active'
        ? `COALESCE((SELECT created_at FROM forum_replies r WHERE r.post_id = p.id ORDER BY r.id DESC LIMIT 1), p.created_at) DESC, p.id DESC`
        : 'p.id DESC';
    const { results } = await db.prepare(`SELECT ${displayColumns('p', 'post')}, ${countReplies} AS reply_count,
        ${filter.match} AS match_reply FROM forum_posts p ${filter.where}
        ORDER BY p.pinned DESC, ${order} LIMIT ? OFFSET ?`)
        .bind(meKey, ...filter.matchValues, ...filter.values, TOPICS_PER_PAGE, (page - 1) * TOPICS_PER_PAGE).all();
    return { rows: results, pagination: { ...totals, page, pages } };
}

async function readReplies(db, rows, pagination, meKey, postId, params) {
    if (!rows.length) return [];
    const limit = postId ? REPLIES_PER_PAGE : PREVIEW_REPLIES;
    let offset = 0;
    if (postId) {
        // 以最近的回复为第一页，跳转引用时由服务端计算它所在的页。
        pagination.replyPages = Math.ceil(rows[0].reply_count / limit);
        pagination.replyPage = pageNumber(params.get('replyPage'), pagination.replyPages);
        const reply = Number(params.get('reply'));
        if (Number.isSafeInteger(reply) && reply > 0) {
            const target = await db.prepare(`SELECT (SELECT COUNT(*) FROM forum_replies WHERE post_id = ? AND id > ?) AS newer
                FROM forum_replies WHERE post_id = ? AND id = ?`).bind(postId, reply, postId, reply).first();
            if (target) pagination.replyPage = Math.floor(target.newer / limit) + 1;
        }
        offset = (pagination.replyPage - 1) * limit;
    }
    // 每个帖子用 (post_id, id) 索引截取固定数量，在一个 D1 batch 内完成。
    const statement = db.prepare(`SELECT ${displayColumns('r', 'reply')}, parent.content AS quote, parent.nick AS parent_nick
        FROM forum_replies r LEFT JOIN forum_replies parent ON parent.id = r.reply_to_id AND parent.post_id = r.post_id
        WHERE r.post_id = ? ORDER BY r.id DESC LIMIT ? OFFSET ?`);
    const batch = rows.filter(row => row.reply_count).map(row => statement.bind(meKey, row.id, limit, offset));
    const results = batch.length ? await db.batch(batch) : [];
    let index = 0;
    return rows.map(row => row.reply_count ? results[index++] : { results: [] });
}

async function handleGet(context) {
    const { SFS_DB } = context.env;
    if (!SFS_DB) return json({ error: '数据库未绑定（SFS_DB）' }, { status: 503 }, context.request);
    await ensureSchema(SFS_DB);
    const identity = await resolveIdentity(context.request, SFS_DB);
    const meKey = identity.key;
    const me = await readRole(SFS_DB, meKey);
    const params = new URL(context.request.url).searchParams;
    const postId = Number(params.get('post'));
    if ((params.has('post') && (!Number.isSafeInteger(postId) || postId <= 0)) || countChars(params.get('q')) > 60) {
        return json({ error: '帖子编号无效或搜索词超过 60 字' }, { status: 400 }, context.request);
    }
    const { rows, pagination } = await readTopics(SFS_DB, params, meKey, postId);
    const replies = await readReplies(SFS_DB, rows, pagination, meKey, postId, params);
    const posts = rows.map((row, index) => {
        const post = formatPost(row, me, meKey, row.avatar);
        post.likeCount = row.likes;
        post.liked = Boolean(row.liked);
        post.replyCount = row.reply_count;
        post.matchReplyId = row.match_reply || 0;
        const offset = postId ? (pagination.replyPage - 1) * REPLIES_PER_PAGE : 0;
        post.replies = replies[index].results.map((item, i) => {
            const reply = formatReply(item, me, meKey, row.user_key === item.user_key, item.avatar);
            reply.likeCount = item.likes;
            reply.liked = Boolean(item.liked);
            reply.floor = row.reply_count - offset - i;
            reply.quote = item.quote || '';
            if (item.parent_nick) reply.replyToNick = item.parent_nick;
            if (!item.quote) reply.replyToId = 0;
            return reply;
        }).reverse();
        return post;
    });
    const [ownerHash, notice, profile] = await Promise.all([
        getConfig(SFS_DB, 'owner_hash'), getConfig(SFS_DB, 'notice'),
        SFS_DB.prepare('SELECT avatar FROM forum_profiles WHERE user_key = ?').bind(meKey).first()
    ]);
    const headers = { 'Cache-Control': 'no-store' };
    if (identity.cookie) headers['Set-Cookie'] = identity.cookie;
    return json({
        posts, pagination,
        me: {
            role: me.role,
            roleLabel: ROLE_LABELS[me.role],
            nick: me.nick,
            avatar: profile?.avatar || '',
            loggedIn: Boolean(identity.account),
            username: identity.account ? identity.account.username : '',
            accountNick: identity.account ? identity.account.nick : ''
        },
        notice,
        hasOwner: Boolean(ownerHash)
    }, headers, context.request);
}

async function handlePost(context) {
    if (!isSameOriginWrite(context.request)) {
        return json({ error: '仅允许由本站页面操作' }, { status: 403 }, context.request);
    }
    const { SFS_DB } = context.env;
    if (!SFS_DB) return json({ error: '数据库未绑定（SFS_DB）' }, { status: 503 }, context.request);
    await ensureSchema(SFS_DB);

    const declared = Number(context.request.headers.get('Content-Length') || 0);
    if (declared > MAX_AVATAR_BODY_BYTES) return json({ error: '提交内容太长' }, { status: 413 }, context.request);
    let body;
    try {
        body = await context.request.json();
    } catch (e) {
        return json({ error: '无效的 JSON' }, { status: 400 }, context.request);
    }
    if (!body || typeof body.action !== 'string') return json({ error: '缺少操作类型' }, { status: 400 }, context.request);

    const action = body.action;
    // 只有上传头像才允许较大的请求体
    if (action !== 'set_avatar' && declared > MAX_BODY_BYTES) {
        return json({ error: '提交内容太长' }, { status: 413 }, context.request);
    }
    const identity = await resolveIdentity(context.request, SFS_DB);
    const myKey = identity.key;
    const account = identity.account;
    const cookie = identity.cookie;
    const withCookie = (headers) => {
        const out = Object.assign({ 'Cache-Control': 'no-store' }, headers || {});
        if (cookie) out['Set-Cookie'] = cookie;
        return out;
    };
    const withSession = (setCookieValue) => ({ 'Cache-Control': 'no-store', 'Set-Cookie': setCookieValue });

    // ---------- 账号系统：注册 / 登录 / 退出 / 改昵称 ----------
    if (action === 'register') {
        if (account) return json({ error: '请先退出当前账号再注册' }, { status: 400 }, context.request);
        const rate = await consumeRateLimit(context, 'forum-register', 3600, 8);
        if (!rate.allowed) {
            return json({ error: '注册太频繁，请稍后再试' }, { status: 429, 'Retry-After': String(rate.retryAfter) }, context.request);
        }
        const checkedUser = validateUsername(body.username);
        if (checkedUser.error) return json({ error: checkedUser.error }, { status: 400 }, context.request);
        const checkedPass = validateAccountPassword(body.password);
        if (checkedPass.error) return json({ error: checkedPass.error }, { status: 400 }, context.request);
        const checkedNick = validateNick(body.nick, checkedUser.username);
        if (checkedNick.error) return json({ error: checkedNick.error }, { status: 400 }, context.request);
        const existing = await SFS_DB.prepare('SELECT id FROM forum_accounts WHERE username = ?').bind(checkedUser.username).first();
        if (existing) return json({ error: '这个用户名已经被注册了' }, { status: 409 }, context.request);
        const salt = makeSalt();
        const passwordHash = 'pbkdf2$' + PBKDF2_ITERATIONS + '$' + salt + '$' + await hashPassword(checkedPass.password, salt);
        const inserted = await SFS_DB.prepare(
            "INSERT INTO forum_accounts (username, nick, password_hash, created_at) VALUES (?, ?, ?, datetime('now')) RETURNING id, username, nick"
        ).bind(checkedUser.username, checkedNick.nick, passwordHash).first();
        if (!inserted) return json({ error: '注册失败，请稍后再试' }, { status: 500 }, context.request);
        const acctKey = 'acct:' + inserted.id;
        // 把当前浏览器原有的管理身份和头像带到新账号，避免站主注册后权限丢失
        const oldRole = await SFS_DB.prepare('SELECT role, nick FROM forum_roles WHERE user_key = ?').bind(myKey).first();
        if (oldRole && ['owner', 'admin'].includes(oldRole.role)) {
            await upsertRole(SFS_DB, acctKey, oldRole.role, checkedNick.nick);
            await SFS_DB.prepare('DELETE FROM forum_roles WHERE user_key = ?').bind(myKey).run();
        }
        const oldProfile = await SFS_DB.prepare('SELECT avatar FROM forum_profiles WHERE user_key = ?').bind(myKey).first();
        if (oldProfile && oldProfile.avatar) {
            await SFS_DB.prepare(
                "INSERT INTO forum_profiles (user_key, avatar, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(user_key) DO UPDATE SET avatar = excluded.avatar, updated_at = datetime('now')"
            ).bind(acctKey, oldProfile.avatar).run();
        }
        const token = await createSession(SFS_DB, inserted.id);
        return json({ ok: true, account: { username: inserted.username, nick: inserted.nick } }, withSession(sessionCookie(token)), context.request);
    }

    if (action === 'login_account') {
        const rate = await consumeRateLimit(context, 'forum-login', 600, 15);
        if (!rate.allowed) {
            return json({ error: '尝试次数太多，请稍后再试' }, { status: 429, 'Retry-After': String(rate.retryAfter) }, context.request);
        }
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        const acct = username
            ? await SFS_DB.prepare('SELECT id, username, nick, password_hash FROM forum_accounts WHERE username = ?').bind(username).first()
            : null;
        const passed = acct ? await verifyOwnerPassword(acct.password_hash, password) : false;
        if (!acct || !passed) return json({ error: '用户名或密码不正确' }, { status: 403 }, context.request);
        const token = await createSession(SFS_DB, acct.id);
        return json({ ok: true, account: { username: acct.username, nick: acct.nick } }, withSession(sessionCookie(token)), context.request);
    }

    if (action === 'logout_account') {
        if (identity.token) {
            const tokenHash = await sha256(identity.token);
            await SFS_DB.prepare('DELETE FROM forum_sessions WHERE token_hash = ?').bind(tokenHash).run();
        }
        return json({ ok: true }, withSession(clearSessionCookie()), context.request);
    }

    if (action === 'update_account') {
        if (!account) return json({ error: '请先登录账号' }, { status: 401 }, context.request);
        const checkedNick = validateNick(body.nick, account.nick);
        if (checkedNick.error) return json({ error: checkedNick.error }, { status: 400 }, context.request);
        const nick = checkedNick.nick;
        await SFS_DB.prepare('UPDATE forum_accounts SET nick = ? WHERE id = ?').bind(nick, account.id).run();
        await SFS_DB.prepare('UPDATE forum_posts SET nick = ? WHERE user_key = ?').bind(nick, myKey).run();
        await SFS_DB.prepare('UPDATE forum_replies SET nick = ? WHERE user_key = ?').bind(nick, myKey).run();
        await SFS_DB.prepare('UPDATE forum_roles SET nick = ? WHERE user_key = ?').bind(nick, myKey).run();
        return json({ ok: true, nick: nick }, withCookie(), context.request);
    }

    // 登录/设置口令限制更严，防止爆破
    if (action === 'setup' || action === 'login') {
        const rate = await consumeRateLimit(context, 'forum-auth', 60, 8);
        if (!rate.allowed) {
            return json({ error: '操作过于频繁，请稍后再试' }, { status: 429, 'Retry-After': String(rate.retryAfter) }, context.request);
        }
    }

    const me = await readRole(SFS_DB, myKey);

    if (action === 'setup') {
        const existing = await getConfig(SFS_DB, 'owner_hash');
        if (existing) return json({ error: '站主已经设置过了，请直接登录' }, { status: 409 }, context.request);
        const password = String(body.password || '');
        if (password.length < 8 || password.length > 64) {
            return json({ error: '站主口令需为 8 到 64 位' }, { status: 400 }, context.request);
        }
        const nick = String(body.nick || '站主').trim().slice(0, 16) || '站主';
        const salt = makeSalt();
        await setConfig(SFS_DB, 'owner_hash', 'pbkdf2$' + PBKDF2_ITERATIONS + '$' + salt + '$' + await hashPassword(password, salt));
        await upsertRole(SFS_DB, myKey, 'owner', nick);
        return json({ ok: true, role: 'owner' }, withCookie(), context.request);
    }

    if (action === 'login') {
        const stored = await getConfig(SFS_DB, 'owner_hash');
        if (!stored) return json({ error: '站主还未设置口令，请先完成初始化' }, { status: 400 }, context.request);
        const passed = await verifyOwnerPassword(stored, String(body.password || ''));
        if (!passed) {
            return json({ error: '口令不正确' }, { status: 403 }, context.request);
        }
        await upsertRole(SFS_DB, myKey, 'owner', me.nick || String(body.nick || '站主').slice(0, 16));
        return json({ ok: true, role: 'owner' }, withCookie(), context.request);
    }

    if (action === 'logout') {
        if (me.role !== 'user') {
            await SFS_DB.prepare('DELETE FROM forum_roles WHERE user_key = ?').bind(myKey).run();
        }
        return json({ ok: true }, { 'Cache-Control': 'no-store' }, context.request);
    }

    if (action === 'redeem') {
        const redeemRate = await consumeRateLimit(context, 'forum-redeem', 600, 10);
        if (!redeemRate.allowed) {
            return json({ error: '尝试次数太多，请稍后再试' }, { status: 429, 'Retry-After': String(redeemRate.retryAfter) }, context.request);
        }
        const code = String(body.code || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{6,12}$/.test(code)) return json({ error: '邀请码格式不对' }, { status: 400 }, context.request);
        const nick = String(body.nick || '管理员').trim().slice(0, 16) || '管理员';
        // 一条原子更新完成核销，防止同一个邀请码被两个请求同时兑换
        const claimed = await SFS_DB.prepare(
            "UPDATE forum_invites SET used_by = ?, expires_at = NULL WHERE code = ? AND used_by IS NULL AND (expires_at IS NULL OR expires_at > datetime('now')) RETURNING code"
        ).bind(myKey, code).first();
        if (!claimed) return json({ error: '邀请码无效或已过期' }, { status: 404 }, context.request);
        await upsertRole(SFS_DB, myKey, 'admin', nick);
        return json({ ok: true, role: 'admin' }, withCookie(), context.request);
    }

    if (action === 'like') {
        const targetType = body.targetType === 'reply' ? 'reply' : (body.targetType === 'post' ? 'post' : '');
        const targetId = Number.parseInt(body.targetId, 10);
        if (!targetType || !Number.isFinite(targetId)) return json({ error: '缺少点赞对象' }, { status: 400 }, context.request);
        const targetTable = targetType === 'post' ? 'forum_posts' : 'forum_replies';
        const target = await SFS_DB.prepare('SELECT id FROM ' + targetTable + ' WHERE id = ?').bind(targetId).first();
        if (!target) return json({ error: '内容不存在或已删除' }, { status: 404 }, context.request);
        const rate = await consumeRateLimit(context, 'forum-like', 60, 30);
        if (!rate.allowed) {
            return json({ error: '操作太频繁，请稍后再试' }, { status: 429, 'Retry-After': String(rate.retryAfter) }, context.request);
        }
        const existing = await SFS_DB.prepare(
            'SELECT 1 AS ok FROM forum_likes WHERE target_type = ? AND target_id = ? AND user_key = ?'
        ).bind(targetType, targetId, myKey).first();
        let liked;
        if (existing) {
            await SFS_DB.prepare('DELETE FROM forum_likes WHERE target_type = ? AND target_id = ? AND user_key = ?').bind(targetType, targetId, myKey).run();
            liked = false;
        } else {
            await SFS_DB.prepare('INSERT OR IGNORE INTO forum_likes (target_type, target_id, user_key) VALUES (?, ?, ?)').bind(targetType, targetId, myKey).run();
            liked = true;
        }
        const countRow = await SFS_DB.prepare(
            'SELECT COUNT(*) AS count FROM forum_likes WHERE target_type = ? AND target_id = ?'
        ).bind(targetType, targetId).first();
        return json({ ok: true, liked, likeCount: Number(countRow ? countRow.count : 0) || 0 }, withCookie(), context.request);
    }

    if (action === 'post') {
        const maxLen = me.role === 'user' ? USER_MAX_LENGTH : STAFF_MAX_LENGTH;
        const checked = validatePost(account ? account.nick : body.nick, body.content, body.modRef, maxLen);
        if (checked.error) return json({ error: checked.error }, { status: 400 }, context.request);

        if (me.role === 'user') {
            const gap = await consumeMinInterval(context, 'forum-post', 15);
            if (!gap.allowed) {
                return json({ error: '发得太频繁，请 ' + gap.retryAfter + ' 秒后再试' },
                    { status: 429, 'Retry-After': String(gap.retryAfter) }, context.request);
            }
            const rate = await consumeRateLimit(context, 'forum-post-10m', 600, 6);
            if (!rate.allowed) {
                return json({ error: '发得太频繁，请 ' + rate.retryAfter + ' 秒后再试' },
                    { status: 429, 'Retry-After': String(rate.retryAfter) }, context.request);
            }
            const dup = await SFS_DB.prepare(
                "SELECT id FROM forum_posts WHERE user_key = ? AND content = ? AND created_at >= datetime('now', '-2 minutes') LIMIT 1"
            ).bind(myKey, checked.content).first();
            if (dup) return json({ error: '请勿重复发布相同内容' }, { status: 429 }, context.request);
        }

        const nick = account ? account.nick : (me.role === 'user' ? checked.nick : (me.nick || checked.nick));
        // 用 RETURNING 直接拿新帖，避免 last_insert_rowid 在 D1 多连接下取不到导致 500
        const created = await SFS_DB.prepare(
            'INSERT INTO forum_posts (user_key, nick, role, content, mod_ref) VALUES (?, ?, ?, ?, ?) RETURNING *'
        ).bind(myKey, nick, me.role, checked.content, checked.modRef).first();
        if (!created) return json({ error: '发帖失败，请重试' }, { status: 500 }, context.request);
        const avatarRow = await SFS_DB.prepare('SELECT avatar FROM forum_profiles WHERE user_key = ?').bind(myKey).first();
        return json({ ok: true, post: formatPost(created, me, myKey, avatarRow ? avatarRow.avatar : '') }, withCookie(), context.request);
    }

    if (action === 'set_avatar') {
        const avatar = String(body.avatar || '');
        if (avatar && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar) || avatar.length > 40000)) {
            return json({ error: '头像格式不支持或文件过大' }, { status: 400 }, context.request);
        }
        const rate = await consumeRateLimit(context, 'forum-avatar', 600, 12);
        if (!rate.allowed) {
            return json({ error: '改头像太频繁，请稍后再试' }, { status: 429, 'Retry-After': String(rate.retryAfter) }, context.request);
        }
        if (avatar) {
            await SFS_DB.prepare(
                "INSERT INTO forum_profiles (user_key, avatar, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(user_key) DO UPDATE SET avatar = excluded.avatar, updated_at = datetime('now')"
            ).bind(myKey, avatar).run();
        } else {
            await SFS_DB.prepare('DELETE FROM forum_profiles WHERE user_key = ?').bind(myKey).run();
        }
        return json({ ok: true, avatar }, withCookie(), context.request);
    }

    if (action === 'reply') {
        const postId = Number.parseInt(body.postId, 10);
        if (!Number.isFinite(postId)) return json({ error: '缺少要回复的帖子' }, { status: 400 }, context.request);
        const post = await SFS_DB.prepare('SELECT id, user_key FROM forum_posts WHERE id = ?').bind(postId).first();
        if (!post) return json({ error: '帖子不存在或已删除' }, { status: 404 }, context.request);
        const maxLen = me.role === 'user' ? USER_MAX_LENGTH : STAFF_MAX_LENGTH;
        const checked = validatePost(account ? account.nick : body.nick, body.content, '', maxLen);
        if (checked.error) return json({ error: checked.error }, { status: 400 }, context.request);
        let replyToId = Number.parseInt(body.replyToId, 10);
        let replyToNick = '';
        if (Number.isFinite(replyToId) && replyToId > 0) {
            const target = await SFS_DB.prepare(
                'SELECT id, nick FROM forum_replies WHERE id = ? AND post_id = ?'
            ).bind(replyToId, postId).first();
            if (!target) return json({ error: '要回复的内容不存在' }, { status: 400 }, context.request);
            replyToNick = target.nick || '';
        } else {
            replyToId = null;
        }
        if (me.role === 'user') {
            const gap = await consumeMinInterval(context, 'forum-reply', 15);
            if (!gap.allowed) {
                return json({ error: '回复得太频繁，请 ' + gap.retryAfter + ' 秒后再试' },
                    { status: 429, 'Retry-After': String(gap.retryAfter) }, context.request);
            }
            const rate = await consumeRateLimit(context, 'forum-reply-10m', 600, 6);
            if (!rate.allowed) {
                return json({ error: '回复得太频繁，请 ' + rate.retryAfter + ' 秒后再试' },
                    { status: 429, 'Retry-After': String(rate.retryAfter) }, context.request);
            }
            const dup = await SFS_DB.prepare(
                "SELECT id FROM forum_replies WHERE user_key = ? AND post_id = ? AND content = ? AND created_at >= datetime('now', '-2 minutes') LIMIT 1"
            ).bind(myKey, postId, checked.content).first();
            if (dup) return json({ error: '请勿重复发布相同内容' }, { status: 429 }, context.request);
        }
        const nick = account ? account.nick : (me.role === 'user' ? checked.nick : (me.nick || checked.nick));
        const created = await SFS_DB.prepare(
            'INSERT INTO forum_replies (post_id, user_key, nick, role, reply_to_id, reply_to_nick, content) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *'
        ).bind(postId, myKey, nick, me.role, replyToId, replyToNick, checked.content).first();
        if (!created) return json({ error: '回复失败，请重试' }, { status: 500 }, context.request);
        const avatarRow = await SFS_DB.prepare('SELECT avatar FROM forum_profiles WHERE user_key = ?').bind(myKey).first();
        return json({ ok: true, reply: formatReply(created, me, myKey, post.user_key === created.user_key, avatarRow ? avatarRow.avatar : '') }, withCookie(), context.request);
    }

    if (action === 'delete_reply') {
        if (me.role !== 'owner' && me.role !== 'admin') {
            return json({ error: '需要管理员权限' }, { status: 403 }, context.request);
        }
        const id = Number.parseInt(body.id, 10);
        const reply = Number.isFinite(id)
            ? await SFS_DB.prepare('SELECT * FROM forum_replies WHERE id = ?').bind(id).first()
            : null;
        if (!reply) return json({ error: '回复不存在' }, { status: 404 }, context.request);
        if (reply.role === 'owner' && me.role !== 'owner') {
            return json({ error: '管理员不能删除站主的回复' }, { status: 403 }, context.request);
        }
        await SFS_DB.prepare("DELETE FROM forum_likes WHERE target_type = 'reply' AND target_id = ?").bind(id).run();
        await SFS_DB.prepare('DELETE FROM forum_replies WHERE id = ?').bind(id).run();
        return json({ ok: true }, { 'Cache-Control': 'no-store' }, context.request);
    }

    if (action === 'delete') {
        if (me.role !== 'owner' && me.role !== 'admin') {
            return json({ error: '需要管理员权限' }, { status: 403 }, context.request);
        }
        const id = Number.parseInt(body.id, 10);
        const post = Number.isFinite(id)
            ? await SFS_DB.prepare('SELECT * FROM forum_posts WHERE id = ?').bind(id).first()
            : null;
        if (!post) return json({ error: '帖子不存在' }, { status: 404 }, context.request);
        if (post.role === 'owner' && me.role !== 'owner') {
            return json({ error: '管理员不能删除站主的帖子' }, { status: 403 }, context.request);
        }
        // 删帖时连同回复和点赞一起删掉
        await SFS_DB.prepare("DELETE FROM forum_likes WHERE target_type = 'post' AND target_id = ?").bind(id).run();
        await SFS_DB.prepare("DELETE FROM forum_likes WHERE target_type = 'reply' AND target_id IN (SELECT id FROM forum_replies WHERE post_id = ?)").bind(id).run();
        await SFS_DB.prepare('DELETE FROM forum_replies WHERE post_id = ?').bind(id).run();
        await SFS_DB.prepare('DELETE FROM forum_posts WHERE id = ?').bind(id).run();
        return json({ ok: true }, { 'Cache-Control': 'no-store' }, context.request);
    }

    if (action === 'pin') {
        if (me.role !== 'owner' && me.role !== 'admin') {
            return json({ error: '需要管理员权限' }, { status: 403 }, context.request);
        }
        const id = Number.parseInt(body.id, 10);
        const pinned = body.pinned ? 1 : 0;
        const post = Number.isFinite(id)
            ? await SFS_DB.prepare('SELECT id FROM forum_posts WHERE id = ?').bind(id).first()
            : null;
        if (!post) return json({ error: '帖子不存在' }, { status: 404 }, context.request);
        if (pinned) {
            const countRow = await SFS_DB.prepare('SELECT COUNT(*) as count FROM forum_posts WHERE pinned = 1 AND id != ?').bind(id).first();
            if (((countRow && countRow.count) || 0) >= MAX_PINNED) {
                return json({ error: '最多只能置顶 ' + MAX_PINNED + ' 条' }, { status: 400 }, context.request);
            }
        }
        await SFS_DB.prepare('UPDATE forum_posts SET pinned = ? WHERE id = ?').bind(pinned, id).run();
        return json({ ok: true, pinned: Boolean(pinned) }, { 'Cache-Control': 'no-store' }, context.request);
    }

    // 以下为站主专属设置
    if (['invite', 'admins', 'revoke', 'notice'].includes(action)) {
        if (me.role !== 'owner') return json({ error: '需要站主权限' }, { status: 403 }, context.request);
    }

    if (action === 'invite') {
        const code = await makeInviteCode();
        await SFS_DB.prepare(
            "INSERT INTO forum_invites (code, role, created_by, expires_at) VALUES (?, 'admin', ?, datetime('now', '+1 day'))"
        ).bind(code, myKey).run();
        const row = await SFS_DB.prepare('SELECT code, expires_at FROM forum_invites WHERE code = ?').bind(code).first();
        return json({ ok: true, code, expiresAt: row ? row.expires_at : '' }, { 'Cache-Control': 'no-store' }, context.request);
    }

    if (action === 'admins') {
        const roles = await SFS_DB.prepare(
            'SELECT user_key, role, nick, created_at FROM forum_roles ORDER BY created_at ASC'
        ).all();
        const list = (roles.results || []).map(row => ({
            id: shortHash(row.user_key),
            role: row.role,
            roleLabel: ROLE_LABELS[row.role] || row.role,
            nick: row.nick || (row.role === 'owner' ? '站主' : '管理员'),
            createdAt: row.created_at || '',
            self: row.user_key === myKey
        }));
        return json({ ok: true, roles: list }, { 'Cache-Control': 'no-store' }, context.request);
    }

    if (action === 'revoke') {
        const targetId = String(body.id || '');
        if (!targetId) return json({ error: '缺少要移除的对象' }, { status: 400 }, context.request);
        const roles = await SFS_DB.prepare('SELECT user_key, role FROM forum_roles').all();
        const target = (roles.results || []).find(row => shortHash(row.user_key) === targetId);
        if (!target) return json({ error: '没有找到该成员' }, { status: 404 }, context.request);
        if (target.role === 'owner') return json({ error: '不能移除站主' }, { status: 400 }, context.request);
        await SFS_DB.prepare('DELETE FROM forum_roles WHERE user_key = ?').bind(target.user_key).run();
        return json({ ok: true }, { 'Cache-Control': 'no-store' }, context.request);
    }

    if (action === 'notice') {
        const notice = String(body.notice || '').trim();
        if (countChars(notice) > 200) return json({ error: '公告最多 200 字' }, { status: 400 }, context.request);
        await setConfig(SFS_DB, 'notice', notice);
        return json({ ok: true, notice }, { 'Cache-Control': 'no-store' }, context.request);
    }

    return json({ error: '未知操作' }, { status: 400 }, context.request);
}

export async function onRequestGet(context) {
    try {
        return await handleGet(context);
    } catch (e) {
        return json({ error: '交流区加载失败：' + (e.message || '数据库错误') }, { status: 500 }, context.request);
    }
}

export async function onRequestPost(context) {
    try {
        return await handlePost(context);
    } catch (e) {
        return json({ error: '操作失败：' + (e.message || '数据库错误') }, { status: 500 }, context.request);
    }
}

export async function onRequestOptions(context) {
    return json({}, { status: 204 }, context.request);
}
