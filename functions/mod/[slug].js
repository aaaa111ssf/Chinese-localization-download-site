// GET /mod/[slug] - 独立模组详情页（可分享、可被搜索引擎索引）
// 服务端渲染完整 HTML，含 SEO meta / Open Graph / JSON-LD
// 黑白简约风，无评论区

// 与前端一致的 slug 生成规则
function toSlug(name) {
    return String(name || '').toLowerCase().trim()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '');
}

function esc(s) {
    if (s == null) return '';
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

export async function onRequestGet(context) {
    // Cloudflare Pages Functions 的 params 可能返回 URL 编码值，需解码
    let slug = context.params.slug || '';
    try { slug = decodeURIComponent(slug); } catch (e) {}
    const origin = new URL(context.request.url).origin;

    // 读取模组数据（兼容数组与 { config, files } 对象两种格式）
    let data = [];
    let config = {};
    try {
        const resp = await fetch(origin + '/data/data.json');
        if (!resp.ok) throw new Error('catalog');
        data = await resp.json();
    } catch (e) {
        return new Response('数据加载失败', { status: 500 });
    }
    let allFiles = [];
    if (Array.isArray(data)) {
        allFiles = data;
    } else if (data && typeof data === 'object' && Array.isArray(data.files)) {
        allFiles = data.files;
        config = (data.config && typeof data.config === 'object') ? data.config : {};
    }

    const file = allFiles.find(f => toSlug(f.name) === slug);
    if (!file) {
        return new Response('模组不存在', {
            status: 404,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
        });
    }

    const images = (Array.isArray(file.images) ? file.images : file.images ? [file.images] : [])
        .filter(u => typeof u === 'string' && u);
    const tags = Array.isArray(file.tags) ? file.tags : [];
    const needsCode = ['1', 'true', 'yes'].includes(String(file.pwd).trim().toLowerCase());
    const direct = /^https?:\/\//i.test(file.installUrl || '') ? file.installUrl : '';
    const pageUrl = origin + '/mod/' + slug;
    const mainUrl = origin + '/';
    const cover = images[0] || '';

    const galleryHtml = images.length > 0
        ? `<div class="mod-gallery">${images.map((img, i) =>
            `<img src="${esc(img)}" alt="${esc(file.name)}预览图${i + 1}" onerror="this.replaceWith(document.createTextNode('预览图暂时无法加载'))" loading="${i ? 'lazy' : 'eager'}" decoding="async">`).join('')}</div>`
        : '';

    // 依赖模组区块：与主站一致，受 config.depsEnabled 总开关与模组 depsEnabled 控制
    const depsEnabled = config.depsEnabled !== false && file.depsEnabled !== false;
    const requirements = Array.isArray(file.requirements)
        ? file.requirements
            .map(item => {
                if (typeof item === 'string') return { name: item.trim(), note: '' };
                if (item && typeof item === 'object' && item.name) {
                    return { name: String(item.name).trim(), note: String(item.note || '').trim() };
                }
                return null;
            })
            .filter(item => item && item.name)
            .map(item => ({ name: item.name, note: item.note || '需先下载并安装该模组' }))
        : [];
    const depsHtml = depsEnabled && requirements.length > 0
        ? `<div class="section"><h2>依赖模组</h2><div class="dep-list">${requirements.map(dep =>
            `<div class="dep-row"><div><strong>${esc(dep.name)}</strong><span>${esc(dep.note)}</span></div><a class="dep-link" href="${esc(mainUrl)}?q=${encodeURIComponent(dep.name)}">查看模组</a></div>`).join('')}</div><p class="dep-tip">未安装依赖模组时，模组可能加载失败或部件缺失。</p></div>`
        : '';

    const jsonLd = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: file.name,
        description: file.desc || '',
        image: cover,
        url: pageUrl,
        applicationCategory: 'GameApplication',
        operatingSystem: 'Android, iOS, PC',
        softwareVersion: file.version || 'v1.0',
        author: { '@type': 'Person', name: file.author || 'A Future star' },
        datePublished: file.date || ''
    });

    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${esc(file.name)} - SFS汉化模组下载中心</title>
<meta name="description" content="${esc((file.desc || '').slice(0, 150))}">
<meta name="keywords" content="SFS,Spaceflight Simulator,${esc(file.name)},汉化模组,模组下载">
<link rel="canonical" href="${esc(pageUrl)}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(file.name)} - SFS汉化模组下载中心">
<meta property="og:description" content="${esc((file.desc || '').slice(0, 150))}">
<meta property="og:url" content="${esc(pageUrl)}">
${cover ? `<meta property="og:image" content="${esc(cover)}">` : ''}
<meta name="twitter:card" content="summary_large_image">
${cover ? `<meta name="twitter:image" content="${esc(cover)}">` : ''}
<script type="application/ld+json">${jsonLd}</script>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:#fff;color:#111;line-height:1.6;-webkit-font-smoothing:antialiased}
.wrap{max-width:860px;margin:0 auto;padding:24px 16px 60px}
.back{display:inline-block;margin-bottom:20px;color:#666;text-decoration:none;font-size:14px;transition:color .2s}
.back:hover{color:#000;text-decoration:underline}
.hero{background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:28px;margin-bottom:24px}
.hero h1{font-size:26px;margin-bottom:10px;font-weight:700;letter-spacing:-.3px}
.tags{margin:10px 0}
.tags span{display:inline-block;background:#f5f5f5;color:#333;padding:3px 12px;border-radius:20px;font-size:12px;margin-right:6px;border:1px solid #eee}
.meta{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0;font-size:13px;color:#555}
.meta .m{background:#fafafa;padding:6px 12px;border-radius:6px;border:1px solid #eee}
.desc{color:#333;font-size:15px;margin:14px 0}
.actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:20px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px 24px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:600;border:1px solid #111;cursor:pointer;background:#fff;color:#111;transition:all .2s}
.btn:hover{background:#111;color:#fff}
.btn-dl{background:#111;color:#fff;flex:1;min-width:180px}
.btn-dl:hover{background:#333;border-color:#333}
.mod-gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;margin:24px 0}
.mod-gallery img{width:100%;border-radius:8px;border:1px solid #e5e5e5;display:block;background:#fafafa}
.section{background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:24px;margin-bottom:24px}
.section h2{font-size:18px;margin-bottom:16px;color:#111;font-weight:700;border-bottom:1px solid #eee;padding-bottom:10px}
.rating-info{display:flex;align-items:center;gap:14px;margin-bottom:14px;flex-wrap:wrap}
.rating-num{font-size:32px;font-weight:700;color:#111;line-height:1}
.rating-count{color:#666;font-size:13px}
.rating-msg{font-size:13px;color:#111;min-height:18px}
/* 双层半星（参考 sfs-cn-mod） */
.stars{display:flex;gap:4px}
.star-wrap{position:relative;display:block;width:26px;height:26px}
.star-wrap svg{width:26px;height:26px;display:block}
.star-svg-base{fill:#e0e0e0}
.star-fill{position:absolute;inset:0;overflow:hidden;display:block}
.star-svg-fill{fill:#111}
.dep-list{display:grid;gap:10px}
.dep-row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 14px;border:1px solid #eee;border-radius:10px;background:#fafafa}
.dep-row strong{display:block;color:#111;font-size:14px}
.dep-row span{display:block;margin-top:3px;color:#777;font-size:12px}
.dep-link{flex:0 0 auto;display:inline-block;padding:7px 12px;border-radius:8px;background:#111;color:#fff;text-decoration:none;font-size:12px;font-weight:600}
.dep-link:hover{background:#333}
.dep-tip{margin-top:12px;color:#999;font-size:12px}
body{background:#f4f6f9;overflow-wrap:anywhere}
.wrap{padding:max(20px,env(safe-area-inset-top)) max(14px,env(safe-area-inset-right)) max(30px,env(safe-area-inset-bottom)) max(14px,env(safe-area-inset-left))}
.hero,.section{margin-bottom:16px}.hero .section{padding:0;border:0;margin-top:16px}.mod-gallery{margin:0}
.code,.feedback{margin-top:12px;font-size:14px}.code code{font-size:16px;font-weight:700;user-select:all}.feedback a{color:#18549b;text-underline-offset:3px}
.btn{min-height:44px;font-family:inherit}.dep-link{min-height:40px;display:inline-flex;align-items:center}.star-wrap{border:0;background:none;cursor:pointer;width:38px;height:42px;padding:0}.star-wrap svg{width:38px;height:42px;padding:6px}.star-fill{pointer-events:none}
@media(max-width:600px){.hero h1{font-size:21px}.hero,.section{padding:16px}.btn,.btn-dl{min-width:0;flex:1 1 auto;padding:10px 12px;font-size:14px}.actions,.meta{gap:7px}.meta .m{padding:4px 8px}.mod-gallery{grid-template-columns:1fr}.dep-row{padding:10px;gap:8px}.rating-info{gap:8px}.stars{gap:0}}
@media(prefers-color-scheme:dark){body{background:#101216;color:#eee}.hero,.section{background:#191b20;border-color:#383d46}.section h2,.rating-num,.rating-msg,.dep-row strong{color:#fff;border-color:#383d46}.back,.desc,.meta,.rating-count,.dep-tip,.dep-row span,.feedback a{color:#c2cbd9}.meta .m,.tags span,.dep-row{color:#dce4f0;background:#262c36;border-color:#393f4b}.star-svg-base{fill:#505664}.star-svg-fill{fill:#f2bc4a}.btn-dl,.dep-link{background:#dfebff;color:#162334}}
</style>
</head>
<body>
<div class="wrap">
    <a class="back" href="${esc(mainUrl)}">← 返回 SFS 汉化模组下载中心</a>
    <div class="hero">
        <h1>${esc(file.name)}</h1>
        <div class="tags">${tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>
        <div class="meta">
            <span class="m">版本 ${esc(file.version || 'v1.0')}</span>
            <span class="m">作者 ${esc(file.author || 'A Future star')}</span>
            <span class="m">大小 ${esc(file.size || '未知')}</span>
            <span class="m">兼容 ${esc(file.compat || '1.6.00.3+')}</span>
            <span class="m">更新 ${esc(file.date || '')}</span>
        </div>
        <div class="desc">${esc(file.desc || '暂无描述')}</div>
        ${depsHtml}
        <div class="actions">
            ${direct ? `<a class="btn btn-dl" href="${esc(direct)}" target="_blank" rel="noopener" data-download>直链下载</a>` : ''}
            ${file.link ? `<a class="btn" href="${esc(file.link)}" target="_blank" rel="noopener" data-download id="dlBtn">蓝奏云下载</a>` : ''}
            <button class="btn btn-share" onclick="sharePage()">分享</button>
        </div>
        ${needsCode && file.link ? '<p class="code">蓝奏云提取码 <code>afs</code></p>' : ''}
        <p class="feedback"><a href="/#contact-feedback">下载有问题？联系站主</a></p>
    </div>

    ${galleryHtml ? `<div class="section"><h2>预览图</h2>${galleryHtml}</div>` : ''}

    <div class="section">
        <h2>评分</h2>
        <div class="rating-info">
            <div class="rating-num" id="ratingNum">--</div>
            <div class="stars" id="starRow"></div>
            <div class="rating-count" id="ratingCount"></div>
        </div>
        <div class="rating-msg" id="ratingMsg" role="status"></div>
    </div>
</div>

<script>
const MOD_NAME = ${JSON.stringify(file.name)};
const PAGE_URL = ${JSON.stringify(pageUrl)};

/* 评分（双层半星，参考 sfs-cn-mod） */
function makeStarSvg(cls) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', cls);
    svg.innerHTML = '<path d="M12 2l2.9 6.26 6.6.57-5 4.47 1.5 6.7L12 16.9 5.99 20l1.5-6.7-5-4.47 6.6-.57z"/>';
    return svg;
}
function renderStars(score) {
    const row = document.getElementById('starRow');
    row.innerHTML = '';
    for (let i = 1; i <= 5; i++) {
        const fill = Math.min(1, Math.max(0, score - i + 1));
        const wrap = document.createElement('button');
        wrap.type = 'button';
        wrap.setAttribute('aria-label', '评 ' + i + ' 星');
        wrap.className = 'star-wrap';
        const base = makeStarSvg('star-svg-base');
        const fillSpan = document.createElement('span');
        fillSpan.className = 'star-fill';
        fillSpan.style.width = (fill * 100) + '%';
        fillSpan.appendChild(makeStarSvg('star-svg-fill'));
        wrap.appendChild(base);
        wrap.appendChild(fillSpan);
        wrap.style.cursor = 'pointer';
        wrap.title = '点击评 ' + i + ' 星';
        wrap.onclick = () => submitRating(i);
        row.appendChild(wrap);
    }
}
let currentAvg = 0;
function loadRating() {
    fetch('/api/ratings?mod=' + encodeURIComponent(MOD_NAME))
        .then(r => r.json())
        .then(d => {
            currentAvg = d.average || 0;
            document.getElementById('ratingNum').textContent = currentAvg ? currentAvg.toFixed(1) : '--';
            document.getElementById('ratingCount').textContent = d.count ? d.count + ' 人评分' : '暂无评分';
            renderStars(currentAvg);
        }).catch(() => { document.getElementById('ratingCount').textContent = '评分暂时无法加载'; });
}
function submitRating(score) {
    const msg = document.getElementById('ratingMsg');
    if (msg) msg.textContent = '正在提交评分...';
    fetch('/api/ratings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mod: MOD_NAME, score })
    }).then(r => r.json().then(d => ({ httpOk: r.ok, body: d })))
    .then(({ httpOk, body }) => {
        if (httpOk && body.ok) {
            currentAvg = body.average || 0;
            document.getElementById('ratingNum').textContent = currentAvg.toFixed(1);
            document.getElementById('ratingCount').textContent = body.count + ' 人评分';
            if (msg) msg.textContent = '感谢你的评分！';
            renderStars(currentAvg);
        } else {
            // 失败必须给出提示（限流/校验/服务端错误），不能让点击无反应。
            if (msg) msg.textContent = (body && body.error) ? body.error : '评分提交失败，请稍后再试';
        }
    }).catch(() => {
        if (msg) msg.textContent = '评分提交失败，请稍后再试';
    });
}
loadRating();

/* 分享 */
async function sharePage() {
    try {
        if (navigator.share) return await navigator.share({ title: MOD_NAME, url: PAGE_URL });
        await navigator.clipboard.writeText(PAGE_URL);
        document.querySelector('.btn-share').textContent = '已复制链接';
    } catch (e) {
        if (e.name !== 'AbortError') window.prompt('复制模组链接', PAGE_URL);
    }
}

document.querySelectorAll('[data-download]').forEach(link => link.addEventListener('click', () => {
    const code = document.querySelector('.code code');
    if (link.id === 'dlBtn' && code && navigator.clipboard) {
        navigator.clipboard.writeText(code.textContent).catch(() => {});
    }
    fetch('/api/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ mod: MOD_NAME }),
        keepalive: true,
        cache: 'no-store'
    }).catch(() => {});
}));

</script>
</body>
</html>`;

    return new Response(html, {
        headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'public, max-age=300'
        }
    });
}
