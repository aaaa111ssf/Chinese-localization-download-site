// 代理 Waline 评论请求到 Worker，并在入口挡住跨站提交和刷屏
import { consumeMinInterval, consumeRateLimit, isSameOriginWrite, corsHeaders } from '../_lib.js';

const WALINE_WORKER = 'https://waline-on-worker.a2107478976.workers.dev';
const COMMENT_MAX_LENGTH = 500;
const COMMENT_PATH_RE = /^\/mod\/[\p{L}\p{N}-]{1,160}$/u;
const COMMENT_ID_RE = /^\/api\/comment\/\d+$/;

function reply(data, status, request, extra) {
    return new Response(JSON.stringify(data), {
        status,
        headers: Object.assign({}, corsHeaders(request),
            { 'Cache-Control': 'no-store' }, extra || {})
    });
}

function countChars(text) {
    return Array.from(text).length;
}

// 校验评论内容，返回空字符串表示通过
export function validateCommentPayload(data) {
    if (!data || typeof data !== 'object') return '提交内容格式错误';
    const url = String(data.url || '');
    if (!COMMENT_PATH_RE.test(url)) return '只能评论本站模组页面';
    if (typeof data.comment !== 'string') return '评论内容不能为空';
    const content = data.comment.trim();
    const length = countChars(content);
    if (length < 1) return '评论内容不能为空';
    if (length > COMMENT_MAX_LENGTH) return '评论最多 ' + COMMENT_MAX_LENGTH + ' 字';
    if ((content.match(/https?:\/\//gi) || []).length > 2) return '评论里的链接太多了（最多 2 个）';
    if (/([\s\S])\1{19,}/.test(content)) return '不要连续刷同一个字哦';
    const nick = String(data.nick || '').trim();
    if (!nick) return '请先填写昵称';
    if (countChars(nick) > 24) return '昵称最多 24 个字';
    if (/[\u0000-\u001f\u007f]/.test(nick)) return '昵称包含非法字符';
    if (data.mail && (typeof data.mail !== 'string' || data.mail.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.mail))) {
        return '邮箱格式不正确';
    }
    if (data.link && (typeof data.link !== 'string' || data.link.length > 200 || !/^https?:\/\//i.test(data.link))) {
        return '网址需要以 http(s):// 开头';
    }
    return '';
}

export async function onRequest(context) {
    const { request } = context;
    const method = request.method.toUpperCase();
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/waline-proxy/, '') || '/';
    const isAdmin = /^Bearer\s+\S+/i.test(request.headers.get('Authorization') || '');

    if (method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    // 只开放评论读写接口，其它管理/登录接口一律不经过代理
    const isCommentList = path === '/api/comment';
    const isCommentItem = COMMENT_ID_RE.test(path);
    if (!isCommentList && !isCommentItem) {
        return reply({ errno: 1, errmsg: '接口不存在' }, 404, request);
    }
    if (method !== 'GET' && method !== 'POST' && method !== 'PUT') {
        return reply({ errno: 1, errmsg: '不支持的请求方式' }, 405, request);
    }

    let forwardBody;
    if (method !== 'GET') {
        // 普通用户写入必须来自本站页面
        if (!isAdmin && !isSameOriginWrite(request)) {
            return reply({ errno: 1, errmsg: '仅允许在本站页面提交评论' }, 403, request);
        }

        let raw = '';
        try {
            const declared = Number(request.headers.get('Content-Length') || 0);
            if (declared > 8192) return reply({ errno: 1, errmsg: '提交内容太长' }, 413, request);
            raw = await request.clone().text();
        } catch (e) {
            return reply({ errno: 1, errmsg: '读取提交内容失败' }, 400, request);
        }
        if (raw.length > 8192) return reply({ errno: 1, errmsg: '提交内容太长' }, 413, request);

        let data = null;
        try { data = JSON.parse(raw); } catch (e) {
            return reply({ errno: 1, errmsg: '提交内容格式错误' }, 400, request);
        }

        if (method === 'POST') {
            if (!isCommentList) return reply({ errno: 1, errmsg: '接口不存在' }, 404, request);
            const invalid = validateCommentPayload(data);
            if (invalid) return reply({ errno: 1, errmsg: invalid }, 400, request);
            if (!isAdmin) {
                const gap = await consumeMinInterval(context, 'wl-comment', 15);
                if (!gap.allowed) {
                    return reply(
                        { errno: 1, errmsg: '评论发得太频繁，请 ' + gap.retryAfter + ' 秒后再试' },
                        429, request, { 'Retry-After': String(gap.retryAfter) }
                    );
                }
                const rules = [
                    ['wl-comment-10m', 600, 8],
                    ['wl-comment-day', 86400, 60]
                ];
                for (const [bucket, windowSeconds, maxRequests] of rules) {
                    const rate = await consumeRateLimit(context, bucket, windowSeconds, maxRequests);
                    if (!rate.allowed) {
                        return reply(
                            { errno: 1, errmsg: '评论发得太频繁，请 ' + rate.retryAfter + ' 秒后再试' },
                            429, request, { 'Retry-After': String(rate.retryAfter) }
                        );
                    }
                }
            }
            forwardBody = JSON.stringify(data);
        } else if (method === 'PUT') {
            // 只允许点赞，其它修改（审核/置顶/删除）必须到后台直接操作
            if (!isCommentItem || !data || data.like !== true) {
                return reply({ errno: 1, errmsg: '不支持的操作' }, 403, request);
            }
            if (!isAdmin) {
                const rate = await consumeRateLimit(context, 'wl-comment-like', 60, 20);
                if (!rate.allowed) {
                    return reply({ errno: 1, errmsg: '操作太频繁，请稍后再试' }, 429, request,
                        { 'Retry-After': String(rate.retryAfter) });
                }
            }
            forwardBody = JSON.stringify({ like: true });
        } else {
            return reply({ errno: 1, errmsg: '不支持的请求方式' }, 405, request);
        }
    }

    const targetUrl = WALINE_WORKER + path + url.search;
    const headers = new Headers(request.headers);
    headers.delete('Host');
    headers.delete('Cookie');
    if (forwardBody !== undefined) {
        headers.delete('Content-Length');
        headers.set('Content-Type', 'application/json');
    }

    try {
        const response = await fetch(targetUrl, {
            method,
            headers,
            body: method !== 'GET' ? forwardBody : undefined
        });
        const respHeaders = new Headers(response.headers);
        respHeaders.delete('Access-Control-Allow-Origin');
        respHeaders.delete('Access-Control-Allow-Credentials');
        const cors = corsHeaders(request);
        Object.keys(cors).forEach(k => respHeaders.set(k, cors[k]));
        if (path.startsWith('/api/comment')) respHeaders.set('Cache-Control', 'no-store');
        return new Response(response.body, { status: response.status, headers: respHeaders });
    } catch (e) {
        return reply({ errno: 1, errmsg: '评论服务暂时不可用，请稍后再试' }, 502, request);
    }
}
