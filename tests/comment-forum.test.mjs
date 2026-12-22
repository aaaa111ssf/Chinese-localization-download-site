import assert from 'node:assert/strict';
import { onRequest as walineProxy, validateCommentPayload } from '../functions/waline-proxy/[[path]].js';
import { onRequestGet as forumGet, onRequestPost as forumPost } from '../functions/api/forum.js';

function createKv() {
    const map = new Map();
    return {
        map,
        async get(key) { return map.has(key) ? map.get(key) : null; },
        async put(key, value) { map.set(key, String(value)); }
    };
}

function makeRequest(path, { method = 'GET', body, headers = {}, origin = 'https://sfszhmod.pages.dev' } = {}) {
    const finalHeaders = Object.assign({
        'CF-Connecting-IP': '203.0.113.9',
        'User-Agent': 'comment-forum-test'
    }, headers);
    if (origin) finalHeaders.Origin = origin;
    if (body !== undefined) finalHeaders['Content-Type'] = 'application/json';
    return new Request('https://sfszhmod.pages.dev' + path, {
        method,
        headers: finalHeaders,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
}

/* ---------------- 代理层防刷测试 ---------------- */
const originalFetch = globalThis.fetch;
const upstreamCalls = [];
globalThis.fetch = async (url, options) => {
    upstreamCalls.push({ url: String(url), options });
    const payload = JSON.parse(options.body || '{}');
    return new Response(JSON.stringify({ errno: 0, data: { id: 1, echo: payload } }), {
        status: 201,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
};

const proxyCtx = (request, kv) => ({ request, env: { SFS: kv } });

// 跨站提交直接拒绝
const crossSite = await walineProxy(proxyCtx(makeRequest('/waline-proxy/api/comment', {
    method: 'POST', body: { url: '/mod/test', comment: '你好', nick: '小明' }, origin: 'https://evil.example'
}), createKv()));
assert.equal(crossSite.status, 403);

// 内容校验
assert.ok(validateCommentPayload({ url: '/mod/test', comment: '', nick: '小明' }));
assert.ok(validateCommentPayload({ url: '/other', comment: '你好', nick: '小明' }));
assert.ok(validateCommentPayload({ url: '/mod/test', comment: '你好', nick: '' }));
assert.ok(validateCommentPayload({ url: '/mod/test', comment: 'a'.repeat(501), nick: '小明' }));
assert.ok(validateCommentPayload({ url: '/mod/test', comment: 'http://a.com http://b.com http://c.com', nick: '小明' }));
assert.ok(validateCommentPayload({ url: '/mod/test', comment: '啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊', nick: '小明' }));
assert.equal(validateCommentPayload({ url: '/mod/test', comment: '这个模组真不错', nick: '小明' }), '');

const badBody = await walineProxy(proxyCtx(makeRequest('/waline-proxy/api/comment', {
    method: 'POST', body: { url: '/mod/test', comment: '', nick: '小明' }
}), createKv()));
assert.equal(badBody.status, 400);

const kv = createKv();
const okComment = await walineProxy(proxyCtx(makeRequest('/waline-proxy/api/comment', {
    method: 'POST', body: { url: '/mod/test', comment: '这个模组真不错', nick: '小明' }
}), kv));
assert.equal(okComment.status, 201);
assert.equal(upstreamCalls.length, 1);
assert.ok(upstreamCalls[0].url.startsWith('https://waline-on-worker.a2107478976.workers.dev/api/comment'));
assert.equal(okComment.headers.get('access-control-allow-origin'), 'https://sfszhmod.pages.dev');

// 15 秒内第二条被限流
const throttled = await walineProxy(proxyCtx(makeRequest('/waline-proxy/api/comment', {
    method: 'POST', body: { url: '/mod/test', comment: '第二条评论', nick: '小明' }
}), kv));
assert.equal(throttled.status, 429);
assert.ok(throttled.headers.get('Retry-After'));
assert.equal(upstreamCalls.length, 1);

// GET 评论列表透传
const listResp = await walineProxy(proxyCtx(makeRequest('/waline-proxy/api/comment?path=/mod/test'), createKv()));
assert.equal(listResp.status, 201);
assert.equal(upstreamCalls[1].options.method, 'GET');

// 关闭登录/管理等其它接口
const blockedPath = await walineProxy(proxyCtx(makeRequest('/waline-proxy/api/user', { method: 'POST', body: {} }), createKv()));
assert.equal(blockedPath.status, 404);
const blockedPut = await walineProxy(proxyCtx(makeRequest('/waline-proxy/api/comment/1', {
    method: 'PUT', body: { status: 'approved' }
}), createKv()));
assert.equal(blockedPut.status, 403);
const okLike = await walineProxy(proxyCtx(makeRequest('/waline-proxy/api/comment/1', {
    method: 'PUT', body: { like: true }
}), createKv()));
assert.equal(okLike.status, 201);

globalThis.fetch = originalFetch;

/* ---------------- 交流区接口测试 ---------------- */
function createForumDb() {
    const state = {
        posts: [],
        replies: [],
        roles: new Map(),
        invites: new Map(),
        config: new Map(), profiles: new Map(), likes: [],
        nextId: 1,
        nextReplyId: 1,
        lastId: 0
    };
    const nowText = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

    function normalize(sql) { return sql.replace(/\s+/g, ' ').trim(); }

    function run(sql, params) {
        const s = normalize(sql);
        if (/^CREATE /i.test(s)) return {};
        if (s.startsWith('SELECT role, nick FROM forum_roles')) {
            const role = state.roles.get(params[0]);
            return { first: role ? { role: role.role, nick: role.nick } : null };
        }
        if (s.startsWith('SELECT value FROM forum_config')) {
            return { first: state.config.has(params[0]) ? { value: state.config.get(params[0]) } : null };
        }
        if (s.startsWith('INSERT INTO forum_config')) {
            state.config.set(params[0], params[1]);
            return {};
        }
        if (s.startsWith('INSERT INTO forum_roles')) {
            if (!state.roles.has(params[0])) state.roles.set(params[0], { role: params[1], nick: params[2], created_at: nowText() });
            else Object.assign(state.roles.get(params[0]), { role: params[1], nick: params[2] });
            return {};
        }
        if (s.startsWith('DELETE FROM forum_roles WHERE user_key')) {
            state.roles.delete(params[0]);
            return {};
        }
        if (s.startsWith('SELECT * FROM forum_invites WHERE code')) {
            const inv = state.invites.get(params[0]);
            return { first: inv && !inv.used_by ? { code: inv.code, role: inv.role } : null };
        }
        if (s.startsWith('UPDATE forum_invites SET used_by')) {
            const inv = state.invites.get(params[1]);
            if (!inv || inv.used_by) return { first: null };
            inv.used_by = params[0];
            inv.expires_at = null;
            return { first: { code: inv.code } };
        }
        if (s.startsWith('INSERT INTO forum_invites')) {
            state.invites.set(params[0], { code: params[0], role: 'admin', created_by: params[1], used_by: null, expires_at: '2999-01-01 00:00:00' });
            return {};
        }
        if (s.startsWith('SELECT code, expires_at FROM forum_invites')) {
            const inv = state.invites.get(params[0]);
            return { first: inv ? { code: inv.code, expires_at: inv.expires_at } : null };
        }
        if (s.startsWith('SELECT id FROM forum_posts WHERE user_key = ? AND content = ?')) {
            const found = state.posts.find(p => p.user_key === params[0] && p.content === params[1] && (Date.now() - p._ts) < 120000);
            return { first: found ? { id: found.id } : null };
        }
        if (s.startsWith('INSERT INTO forum_posts')) {
            const post = {
                id: state.nextId++, user_key: params[0], nick: params[1], role: params[2],
                content: params[3], mod_ref: params[4] || '', pinned: 0, created_at: nowText(), _ts: Date.now()
            };
            state.posts.push(post);
            state.lastId = post.id;
            // RETURNING * 直接把插入的行返回给接口
            return { first: Object.assign({}, post) };
        }
        if (s.startsWith('SELECT * FROM forum_posts WHERE id = last_insert_rowid()')) {
            return { first: state.posts.find(p => p.id === state.lastId) || null };
        }
        if (s.startsWith('SELECT target_type, target_id, COUNT(*) AS count FROM forum_likes GROUP BY')) {
            const grouped = new Map();
            state.likes.forEach(l => { const k = l.target_type + ':' + l.target_id; grouped.set(k, (grouped.get(k) || 0) + 1); });
            return { all: [...grouped.entries()].map(([k, count]) => { const [target_type, target_id] = k.split(':'); return { target_type, target_id: Number(target_id), count }; }) };
        }
        if (s.startsWith('SELECT target_type, target_id FROM forum_likes WHERE user_key = ?')) {
            return { all: state.likes.filter(l => l.user_key === params[0]).map(l => ({ target_type: l.target_type, target_id: l.target_id })) };
        }
        if (s.startsWith('SELECT 1 AS ok FROM forum_likes WHERE target_type = ? AND target_id = ? AND user_key = ?')) {
            const found = state.likes.find(l => l.target_type === params[0] && l.target_id === params[1] && l.user_key === params[2]);
            return { first: found ? { ok: 1 } : null };
        }
        if (s.startsWith('SELECT COUNT(*) AS count FROM forum_likes WHERE target_type = ? AND target_id = ?')) {
            return { first: { count: state.likes.filter(l => l.target_type === params[0] && l.target_id === params[1]).length } };
        }
        if (s.startsWith('INSERT OR IGNORE INTO forum_likes')) {
            if (!state.likes.some(l => l.target_type === params[0] && l.target_id === params[1] && l.user_key === params[2])) state.likes.push({ target_type: params[0], target_id: params[1], user_key: params[2] });
            return {};
        }
        if (s.startsWith("DELETE FROM forum_likes WHERE target_type = 'post' AND target_id = ?")) {
            state.likes = state.likes.filter(l => !(l.target_type === 'post' && l.target_id === params[0]));
            return {};
        }
        if (s.startsWith("DELETE FROM forum_likes WHERE target_type = 'reply' AND target_id IN")) {
            const ids = new Set(state.replies.filter(r => r.post_id === params[0]).map(r => r.id));
            state.likes = state.likes.filter(l => !(l.target_type === 'reply' && ids.has(l.target_id)));
            return {};
        }
        if (s.startsWith("DELETE FROM forum_likes WHERE target_type = 'reply' AND target_id = ?")) {
            state.likes = state.likes.filter(l => !(l.target_type === 'reply' && l.target_id === params[0]));
            return {};
        }
        if (s.startsWith('DELETE FROM forum_likes WHERE target_type = ? AND target_id = ? AND user_key = ?')) {
            state.likes = state.likes.filter(l => !(l.target_type === params[0] && l.target_id === params[1] && l.user_key === params[2]));
            return {};
        }
        if (s.startsWith('SELECT user_key, avatar FROM forum_profiles LIMIT')) {
            return { all: [...state.profiles.entries()].map(([user_key, avatar]) => ({ user_key, avatar })) };
        }
        if (s.startsWith('SELECT avatar FROM forum_profiles WHERE user_key = ?')) {
            return { first: state.profiles.has(params[0]) ? { avatar: state.profiles.get(params[0]) } : null };
        }
        if (s.startsWith('INSERT INTO forum_profiles')) {
            state.profiles.set(params[0], params[1]);
            return {};
        }
        if (s.startsWith('DELETE FROM forum_profiles WHERE user_key = ?')) {
            state.profiles.delete(params[0]);
            return {};
        }
        if (s.startsWith('SELECT * FROM forum_replies ORDER BY id ASC')) {
            return { all: state.replies.slice().sort((a, b) => a.id - b.id).map(r => Object.assign({}, r)) };
        }
        if (s.startsWith('SELECT id, nick FROM forum_replies WHERE id = ? AND post_id = ?')) {
            const r = state.replies.find(x => x.id === params[0] && x.post_id === params[1]);
            return { first: r ? { id: r.id, nick: r.nick } : null };
        }
        if (s.startsWith('SELECT id FROM forum_replies WHERE user_key = ? AND post_id = ?')) {
            const found = state.replies.find(r => r.user_key === params[0] && r.post_id === params[1] && r.content === params[2]);
            return { first: found ? { id: found.id } : null };
        }
        if (s.startsWith('INSERT INTO forum_replies')) {
            const reply = {
                id: state.nextReplyId++, post_id: params[0], user_key: params[1], nick: params[2],
                role: params[3], reply_to_id: params[4] || null, reply_to_nick: params[5] || '',
                content: params[6], created_at: nowText()
            };
            state.replies.push(reply);
            return { first: Object.assign({}, reply) };
        }
        if (s.startsWith('SELECT id FROM forum_replies WHERE id = ?')) {
            const r = state.replies.find(x => x.id === params[0]);
            return { first: r ? { id: r.id } : null };
        }
        if (s.startsWith('SELECT * FROM forum_replies WHERE id = ?')) {
            const r = state.replies.find(x => x.id === params[0]);
            return { first: r ? Object.assign({}, r) : null };
        }
        if (s.startsWith('DELETE FROM forum_replies WHERE post_id = ?')) {
            state.replies = state.replies.filter(r => r.post_id !== params[0]);
            return {};
        }
        if (s.startsWith('DELETE FROM forum_replies WHERE id = ?')) {
            state.replies = state.replies.filter(r => r.id !== params[0]);
            return {};
        }
        if (s.startsWith('SELECT * FROM forum_posts ORDER BY pinned DESC, id DESC')) {
            const list = state.posts.slice().sort((a, b) => (b.pinned - a.pinned) || (b.id - a.id));
            return { all: list.map(p => Object.assign({}, p)) };
        }
        if (s.startsWith('SELECT id, user_key FROM forum_posts WHERE id = ?')) {
            const p = state.posts.find(x => x.id === params[0]);
            return { first: p ? { id: p.id, user_key: p.user_key } : null };
        }
        if (s.startsWith('SELECT * FROM forum_posts WHERE id = ?')) {
            const p = state.posts.find(x => x.id === params[0]);
            return { first: p ? Object.assign({}, p) : null };
        }
        if (s.startsWith('SELECT id FROM forum_posts WHERE id = ?')) {
            const p = state.posts.find(x => x.id === params[0]);
            return { first: p ? { id: p.id } : null };
        }
        if (s.startsWith('DELETE FROM forum_posts WHERE id = ?')) {
            state.posts = state.posts.filter(p => p.id !== params[0]);
            return {};
        }
        if (s.startsWith('SELECT COUNT(*) as count FROM forum_posts WHERE pinned = 1')) {
            return { first: { count: state.posts.filter(p => p.pinned && p.id !== params[0]).length } };
        }
        if (s.startsWith('UPDATE forum_posts SET pinned = ? WHERE id = ?')) {
            const p = state.posts.find(x => x.id === params[1]);
            if (p) p.pinned = params[0];
            return {};
        }
        if (s.startsWith('SELECT user_key, role, nick, created_at FROM forum_roles')) {
            return { all: [...state.roles.entries()].map(([user_key, v]) => ({ user_key, role: v.role, nick: v.nick, created_at: v.created_at })) };
        }
        if (s.startsWith('SELECT user_key, role FROM forum_roles')) {
            return { all: [...state.roles.entries()].map(([user_key, v]) => ({ user_key, role: v.role })) };
        }
        throw new Error('Unhandled SQL: ' + s);
    }

    function makeStmt(sql, params = []) {
        return {
            bind(...p) { return makeStmt(sql, p); },
            async first() { return run(sql, params).first ?? null; },
            async all() { return { results: run(sql, params).all || [] }; },
            async run() { run(sql, params); return { success: true }; }
        };
    }

    return {
        state,
        prepare(sql) { return makeStmt(sql); },
        async batch(stmts) { for (const st of stmts) await st.run(); return []; }
    };
}

const db = createForumDb();
const kvEmpty = createKv();
const forumCtx = (request) => ({ request, env: { SFS_DB: db, SFS: kvEmpty } });

const setupBad = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST', body: { action: 'setup', password: '123', nick: '站主' }
})));
assert.equal(setupBad.status, 400);

const setupResp = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST', body: { action: 'setup', password: 'owner-secret', nick: '站主大人' }
})));
assert.equal(setupResp.status, 200);
const ownerCookie = setupResp.headers.get('set-cookie').split(';')[0];
const cfgHash = db.state.config.get('owner_hash');
assert.ok(cfgHash && !cfgHash.includes('owner-secret'), '口令必须哈希保存');

// 第二位访客（新 cookie）
const guestCookie = 'sfs_uid=guest-001';
const guestReq = (body, extra = {}) => makeRequest('/api/forum', {
    method: 'POST', body, headers: Object.assign({ Cookie: guestCookie }, extra.headers || {}), origin: extra.origin === undefined ? 'https://sfszhmod.pages.dev' : extra.origin
});

// 站主发帖可引用模组
const ownerPost = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST', body: { action: 'post', nick: '随意', content: '站主发的帖子', modRef: 'demo-mod' },
    headers: { Cookie: ownerCookie }
})));
assert.equal(ownerPost.status, 200);
const ownerPostData = await ownerPost.json();
assert.equal(ownerPostData.post.role, 'owner');
assert.equal(ownerPostData.post.modRef, 'demo-mod');
assert.equal(ownerPostData.post.canPin, true);

// 普通访客不能删除/置顶，不能改站主设置
const guestDeleteOwner = await forumPost(forumCtx(guestReq({ action: 'delete', id: ownerPostData.post.id })));
assert.equal(guestDeleteOwner.status, 403);
const guestPin = await forumPost(forumCtx(guestReq({ action: 'pin', id: ownerPostData.post.id, pinned: true })));
assert.equal(guestPin.status, 403);
const guestNotice = await forumPost(forumCtx(guestReq({ action: 'notice', notice: '广告' })));
assert.equal(guestNotice.status, 403);

// 访客发帖、冷却、限制
const guestPost = await forumPost(forumCtx(guestReq({ action: 'post', nick: '路人甲', content: '模组很好玩！' })));
assert.equal(guestPost.status, 200);
const guestPostData = await guestPost.json();
assert.equal(guestPostData.post.role, 'user');
const guestPostTooFast = await forumPost(forumCtx(guestReq({ action: 'post', nick: '路人甲', content: '再来一条' })));
assert.equal(guestPostTooFast.status, 429);

// 内容校验
const longPost = await forumPost(forumCtx(guestReq({ action: 'post', nick: '路人甲', content: '字'.repeat(301) })));
assert.equal(longPost.status, 400);

// 跨站写入被拒
const crossOriginPost = await forumPost(forumCtx(guestReq({ action: 'post', nick: '坏人', content: '跨站' }, { origin: 'https://evil.example' })));
assert.equal(crossOriginPost.status, 403);

// 站主生成邀请码 -> 第二位访客兑换成管理员
const inviteResp = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST', body: { action: 'invite' }, headers: { Cookie: ownerCookie }
})));
assert.equal(inviteResp.status, 200);
const { code } = await inviteResp.json();
assert.match(code, /^[A-Z0-9]{8}$/);

const redeemResp = await forumPost(forumCtx(guestReq({ action: 'redeem', code, nick: '管理员小助手' })));
assert.equal(redeemResp.status, 200);
const reuseResp = await forumPost(forumCtx(guestReq({ action: 'redeem', code, nick: '再来一次' })));
assert.equal(reuseResp.status, 404, '同一个邀请码不能重复兑换');
const afterRedeem = await (await forumGet(forumCtx(makeRequest('/api/forum', { headers: { Cookie: guestCookie } })))).json();
assert.equal(afterRedeem.me.role, 'admin');
const adminSeesOwnerPost = afterRedeem.posts.find(p => p.id === ownerPostData.post.id);
assert.equal(adminSeesOwnerPost.canDelete, false, '管理员不应看到删除站主帖的入口');

// 管理员可以置顶/删除访客帖子，但不能删除站主帖子，也不能动站主设置
const pinResp = await forumPost(forumCtx(guestReq({ action: 'pin', id: guestPostData.post.id, pinned: true })));
assert.equal(pinResp.status, 200);
const adminDeleteOwner = await forumPost(forumCtx(guestReq({ action: 'delete', id: ownerPostData.post.id })));
assert.equal(adminDeleteOwner.status, 403);
const adminInvite = await forumPost(forumCtx(guestReq({ action: 'invite' })));
assert.equal(adminInvite.status, 403);
const adminDeleteGuest = await forumPost(forumCtx(guestReq({ action: 'delete', id: guestPostData.post.id })));
assert.equal(adminDeleteGuest.status, 200);

// 站主设置公告
const noticeResp = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST', body: { action: 'notice', notice: '欢迎来交流区聊天' }, headers: { Cookie: ownerCookie }
})));
assert.equal(noticeResp.status, 200);
const listData = await (await forumGet(forumCtx(makeRequest('/api/forum')))).json();
assert.equal(listData.notice, '欢迎来交流区聊天');
assert.equal(listData.hasOwner, true);
assert.equal(listData.posts.length, 1);
assert.equal(listData.posts[0].nick, '站主大人');
assert.equal(listData.posts[0].canDelete, false);

// 站主查看成员并移除管理员
const rolesResp = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST', body: { action: 'admins' }, headers: { Cookie: ownerCookie }
})));
const rolesData = await rolesResp.json();
assert.equal(rolesData.roles.length, 2);
const guestRole = rolesData.roles.find(r => r.role === 'admin');
const ownerRole = rolesData.roles.find(r => r.role === 'owner');
assert.equal(ownerRole.self, true);
const revokeOwner = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST', body: { action: 'revoke', id: ownerRole.id }, headers: { Cookie: ownerCookie }
})));
assert.equal(revokeOwner.status, 400);
const revokeGuest = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST', body: { action: 'revoke', id: guestRole.id }, headers: { Cookie: ownerCookie }
})));
assert.equal(revokeGuest.status, 200);
const afterRevoke = await (await forumGet(forumCtx(makeRequest('/api/forum', { headers: { Cookie: guestCookie } })))).json();
assert.equal(afterRevoke.me.role, 'user');

// 再次设置站主应被拒绝
const secondSetup = await forumPost(forumCtx(guestReq({ action: 'setup', password: 'another-secret' })));
assert.equal(secondSetup.status, 409);

// 口令错误无法登录，正确口令可以从新浏览器登录站主
const wrongLogin = await forumPost(forumCtx(guestReq({ action: 'login', password: 'wrong-secret' })));
assert.equal(wrongLogin.status, 403);
const goodLogin = await forumPost(forumCtx(guestReq({ action: 'login', password: 'owner-secret' })));
assert.equal(goodLogin.status, 200);
assert.match(cfgHash, /^pbkdf2\$100000\$/, '口令应使用 PBKDF2 加盐哈希保存');
const loggedIn = await (await forumGet(forumCtx(makeRequest('/api/forum', { headers: { Cookie: guestCookie } })))).json();
assert.equal(loggedIn.me.role, 'owner');

// KV 偶发报错时发帖不应变成 500，接口仍要正常返回新帖
const brokenKvCtx = (request) => ({
    request,
    env: {
        SFS_DB: db,
        SFS: {
            async get() { throw new Error('KV get failed'); },
            async put() { throw new Error('KV put failed'); }
        }
    }
});
const kvFailPost = await forumPost(brokenKvCtx(makeRequest('/api/forum', {
    method: 'POST',
    body: { action: 'post', nick: '容错测试', content: 'KV 坏掉时也要能发帖' },
    headers: { Cookie: 'sfs_uid=guest-kv-fail' }
})));
assert.equal(kvFailPost.status, 200, 'KV 异常不应导致发帖 500');
const kvFailData = await kvFailPost.json();
assert.equal(kvFailData.post.content, 'KV 坏掉时也要能发帖');

/* ---------------- 回复功能测试 ---------------- */
const replyPost = await (await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST',
    body: { action: 'post', nick: '楼主', content: '有人能回复我吗' },
    headers: { Cookie: 'sfs_uid=reply-owner', 'CF-Connecting-IP': '203.0.113.20' }
})))).json();
const replyPostId = replyPost.post.id;

// 游客回复帖子
const replyRes = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST',
    body: { action: 'reply', postId: replyPostId, nick: '路人甲', content: '我来回复你' },
    headers: { Cookie: 'sfs_uid=reply-guest-1', 'CF-Connecting-IP': '203.0.113.21' }
})));
assert.equal(replyRes.status, 200);
const replyData = await replyRes.json();
assert.equal(replyData.reply.content, '我来回复你');
assert.equal(replyData.reply.replyToNick, '');
const firstReplyId = replyData.reply.id;

// 同一 IP 立刻再回复被最短间隔限流
const replyFast = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST',
    body: { action: 'reply', postId: replyPostId, nick: '路人甲', content: '连发第二条' },
    headers: { Cookie: 'sfs_uid=reply-guest-1', 'CF-Connecting-IP': '203.0.113.21' }
})));
assert.equal(replyFast.status, 429);

// 回复某一条回复，记录被回复人昵称
const replyToRes = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST',
    body: { action: 'reply', postId: replyPostId, nick: '路人乙', content: '回复楼上', replyToId: firstReplyId },
    headers: { Cookie: 'sfs_uid=reply-guest-2', 'CF-Connecting-IP': '203.0.113.22' }
})));
assert.equal(replyToRes.status, 200);
const replyToData = await replyToRes.json();
assert.equal(replyToData.reply.replyToId, firstReplyId);
assert.equal(replyToData.reply.replyToNick, '路人甲');

// 回复不存在的帖子返回 404
const replyMissing = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST',
    body: { action: 'reply', postId: 99999, nick: '路人丙', content: '回个寂寞' },
    headers: { Cookie: 'sfs_uid=reply-guest-3', 'CF-Connecting-IP': '203.0.113.23' }
})));
assert.equal(replyMissing.status, 404);

// 帖子详情带上回复列表
const withReplies = await (await forumGet(forumCtx(makeRequest('/api/forum')))).json();
const targetPost = withReplies.posts.find(p => p.id === replyPostId);
assert.equal(targetPost.replies.length, 2);
assert.equal(targetPost.replies[0].content, '我来回复你');
assert.equal(targetPost.replies[1].replyToNick, '路人甲');

// 游客不能删回复，站主可以删游客回复
const guestDeleteReply = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST',
    body: { action: 'delete_reply', id: firstReplyId },
    headers: { Cookie: 'sfs_uid=reply-guest-1' }
})));
assert.equal(guestDeleteReply.status, 403);
const adminDeleteReply = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST',
    body: { action: 'delete_reply', id: firstReplyId },
    headers: { Cookie: guestCookie }
})));
assert.equal(adminDeleteReply.status, 200);

// 楼主回复自己的帖子带楼主标识，别人回复则没有
const ownerSelfReply = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST',
    body: { action: 'reply', postId: ownerPostData.post.id, nick: '站主', content: '楼主自己的回复' },
    headers: { Cookie: ownerCookie }
})));
assert.equal(ownerSelfReply.status, 200);
const ownerSelfData = await ownerSelfReply.json();
assert.equal(ownerSelfData.reply.isOp, true, '帖子作者回复自己的帖子应标记楼主');
const guestOnOwner = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST',
    body: { action: 'reply', postId: ownerPostData.post.id, nick: '路过', content: '回复站主的帖子' },
    headers: { Cookie: 'sfs_uid=reply-owner-guest', 'CF-Connecting-IP': '203.0.113.30' }
})));
assert.equal(guestOnOwner.status, 200);
assert.equal((await guestOnOwner.json()).reply.isOp, false);

// 管理员不能删除站主的帖子或回复
const invite2 = await (await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST', body: { action: 'invite' }, headers: { Cookie: ownerCookie }
})))).json();
const admin2Req = (body) => makeRequest('/api/forum', {
    method: 'POST', body,
    headers: { Cookie: 'sfs_uid=admin-2', 'CF-Connecting-IP': '203.0.113.31' }
});
const redeem2 = await forumPost(forumCtx(admin2Req({ action: 'redeem', code: invite2.code, nick: '管理员2' })));
assert.equal(redeem2.status, 200);
assert.equal((await forumPost(forumCtx(admin2Req({ action: 'delete', id: ownerPostData.post.id })))).status, 403, '管理员不能删除站主的帖子');
assert.equal((await forumPost(forumCtx(admin2Req({ action: 'delete_reply', id: ownerSelfData.reply.id })))).status, 403, '管理员不能删除站主的回复');

// 删帖会连带清掉该帖的回复
const delPost = await forumPost(forumCtx(makeRequest('/api/forum', {
    method: 'POST',
    body: { action: 'delete', id: replyPostId },
    headers: { Cookie: ownerCookie }
})));
assert.equal(delPost.status, 200);
const afterDel = await (await forumGet(forumCtx(makeRequest('/api/forum')))).json();
assert.equal(afterDel.posts.some(p => p.id === replyPostId), false);

// 头像：保存后返回给本人，发帖/回复会自动带上
const tinyAvatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const avatarReq = (body, cookie='sfs_uid=avatar-user') => makeRequest('/api/forum', {
    method: 'POST', body,
    headers: { Cookie: cookie, 'CF-Connecting-IP': '203.0.113.40' }
});
const badAvatar = await forumPost(forumCtx(avatarReq({ action: 'set_avatar', avatar: 'javascript:alert(1)' })));
assert.equal(badAvatar.status, 400, '非图片格式的头像应被拒绝');
const bigAvatar = await forumPost(forumCtx(avatarReq({ action: 'set_avatar', avatar: tinyAvatar + 'A'.repeat(40001) })));
assert.equal(bigAvatar.status, 400, '过大的头像应被拒绝');
const setAvatar = await forumPost(forumCtx(avatarReq({ action: 'set_avatar', avatar: tinyAvatar })));
assert.equal(setAvatar.status, 200);
const avatarPostRes = await forumPost(forumCtx(avatarReq({ action: 'post', nick: '头像用户', content: '带头像的帖子' }, 'sfs_uid=avatar-user')));
assert.equal(avatarPostRes.status, 200);
const avatarPostData = await avatarPostRes.json();
assert.equal(avatarPostData.post.avatar, tinyAvatar, '发帖应带上头像');
const avatarView = await (await forumGet(forumCtx(makeRequest('/api/forum', { headers: { Cookie: 'sfs_uid=avatar-user' } })))).json();
assert.equal(avatarView.me.avatar, tinyAvatar, 'GET 应返回本人头像');
const avatarReplyRes = await forumPost(forumCtx(avatarReq({ action: 'reply', postId: avatarPostData.post.id, nick: '头像用户', content: '带头像的回复' }, 'sfs_uid=avatar-user')));
assert.equal((await avatarReplyRes.json()).reply.avatar, tinyAvatar, '回复应带上头像');
const clearAvatar = await forumPost(forumCtx(avatarReq({ action: 'set_avatar', avatar: '' }, 'sfs_uid=avatar-user')));
assert.equal(clearAvatar.status, 200);
const clearedView = await (await forumGet(forumCtx(makeRequest('/api/forum', { headers: { Cookie: 'sfs_uid=avatar-user' } })))).json();
assert.equal(clearedView.me.avatar, '', '清除头像后应为空');

// 点赞：同一人再点取消，不同人累计，删除内容时清掉点赞
const likeReq = (body, uid) => makeRequest('/api/forum', {
    method: 'POST', body,
    headers: { Cookie: 'sfs_uid=' + uid, 'CF-Connecting-IP': '203.0.113.50' }
});
const likeA1 = await forumPost(forumCtx(likeReq({ action: 'like', targetType: 'post', targetId: ownerPostData.post.id }, 'like-a')));
assert.equal(likeA1.status, 200);
const likeA1Data = await likeA1.json();
assert.equal(likeA1Data.liked, true);
assert.equal(likeA1Data.likeCount, 1);
const likeA2 = await forumPost(forumCtx(likeReq({ action: 'like', targetType: 'post', targetId: ownerPostData.post.id }, 'like-a')));
const likeA2Data = await likeA2.json();
assert.equal(likeA2Data.liked, false, '同一人再点应取消赞');
assert.equal(likeA2Data.likeCount, 0);
await forumPost(forumCtx(likeReq({ action: 'like', targetType: 'post', targetId: ownerPostData.post.id }, 'like-a')));
const likeB = await forumPost(forumCtx(likeReq({ action: 'like', targetType: 'post', targetId: ownerPostData.post.id }, 'like-b')));
const likeBData = await likeB.json();
assert.equal(likeBData.likeCount, 2, '不同用户点赞应累计');
const viewB = await (await forumGet(forumCtx(makeRequest('/api/forum', { headers: { Cookie: 'sfs_uid=like-b' } })))).json();
const viewedPost = viewB.posts.find(p => p.id === ownerPostData.post.id);
assert.equal(viewedPost.likeCount, 2);
assert.equal(viewedPost.liked, true);
const viewC = await (await forumGet(forumCtx(makeRequest('/api/forum', { headers: { Cookie: 'sfs_uid=like-c' } })))).json();
const viewedByC = viewC.posts.find(p => p.id === ownerPostData.post.id);
assert.equal(viewedByC.liked, false, '没点过赞的人 liked 应为 false');
const likeReply = await forumPost(forumCtx(likeReq({ action: 'like', targetType: 'reply', targetId: ownerSelfData.reply.id }, 'like-a')));
const likeReplyData = await likeReply.json();
assert.equal(likeReplyData.liked, true);
assert.equal(likeReplyData.likeCount, 1);
const likeMissing = await forumPost(forumCtx(likeReq({ action: 'like', targetType: 'post', targetId: 99999 }, 'like-a')));
assert.equal(likeMissing.status, 404);
// 删除回复后对应点赞一并清掉
await forumPost(forumCtx(makeRequest('/api/forum', { method: 'POST', body: { action: 'delete_reply', id: ownerSelfData.reply.id }, headers: { Cookie: ownerCookie } })));
assert.equal(db.state.likes.some(l => l.target_type === 'reply' && l.target_id === ownerSelfData.reply.id), false, '删回复应清掉它的赞');

console.log('Comment and forum tests passed.');
