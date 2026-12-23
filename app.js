(function() {
            'use strict';
            // summary: 控制台打个版本号，出问题先看线上是不是最新版
            console.info('%c[sfs] 前端版本 20261222-7', 'color:#888');

            let files = [];
            let blueprints = [];
            let blueprintIndexMap = new Map();
            let pendingBlueprintDownload = null;
            let pendingModDownload = null;
            // data/data.json 顶层的 config 对象（目前只有 depsEnabled 依赖总开关）
            let siteConfig = {};
            let fileIndexMap = new Map();
            let fileSearchIndex = new WeakMap();
            let dateSortedFiles = null;
            let searchRenderTimer = 0;
            let renderSeq = 0;
            const typeIconNames = {
                pdf: 'file', zip: 'archive', doc: 'file-text', img: 'image',
                video: 'video', code: 'code', default: 'file'
            };
            const uiIconPaths = {
                file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
                'file-text': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8"/>',
                archive: '<path d="M21 8v13H3V8"/><path d="M1 3h22v5H1zM10 12h4"/>',
                image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
                video: '<rect x="3" y="5" width="15" height="14" rx="2"/><path d="m18 10 3-2v8l-3-2z"/>',
                code: '<path d="m8 9-3 3 3 3M16 9l3 3-3 3M14 5l-4 14"/>',
                user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
                tag: '<path d="M20.59 13.41 11 3.83V3H4v7h.83l9.58 9.59a2 2 0 0 0 2.83 0l3.35-3.35a2 2 0 0 0 0-2.83Z"/><circle cx="7.5" cy="7.5" r="1"/>',
                box: '<path d="m21 8-9 5-9-5 9-5 9 5Z"/><path d="m3 8 9 5 9-5M12 13v9"/>',
                calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
                activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
                info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
                download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
                close: '<path d="m6 6 12 12M18 6 6 18"/>',
                share: '<circle cx="18" cy="5" r="2"/><circle cx="6" cy="12" r="2"/><circle cx="18" cy="19" r="2"/><path d="m8 11 8-5M8 13l8 5"/>',
                edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
                folder: '<path d="M3 6h6l2 2h10v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
                search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'
            };
            function svgIcon(name) {
                return `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${uiIconPaths[name] || uiIconPaths.file}</svg>`;
            }
            const CATEGORY_ORDER = ['all', 'skin', 'parts'];
            function fileMatchesCategory(file, key) {
                if (key === 'all') return true;
                const category = String(file.category || '').toLowerCase();
                return key === 'skin' ? category === 'skin' : ['engine', 'function', 'entertain'].includes(category);
            }

            let currentCategory = 'all';
            let searchKeyword = new URLSearchParams(location.search).get('q') || '';
            let catalogReady = false;
            let currentSort = 'default'; // default | date
            let viewerImages = [];
            let viewerIndex = 0;
            let activeRatingMod = '';
            let activeRating = { average: 0, count: 0, myScore: 0 };
            let pendingRating = 0;
            let ratingSubmitting = false;
            let ratingRequestId = 0;

            /* ---------- 评论区（Waline，走本站代理） ---------- */
            const WALINE_SERVER = location.origin + '/waline-proxy';
            const COMMENT_MAX_LENGTH = 500;
            const COMMENT_COOLDOWN_MS = 15000;
            const COMMENT_LAST_KEY = 'sfs_comment_last_at';
            let walineInstance = null;
            let walineObserver = null;
            let walineLoadPromise = null;
            let walineReadyPath = '';
            let commentSubmitPending = false;

            /* ---------- 安全转义工具 ---------- */
            function escapeHtml(str) {
                if (str == null) return '';
                return String(str)
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;')
                    .replace(/'/g, '&#039;');
            }

            function escapeJs(str) {
                if (str == null) return '';
                return String(str)
                    .replace(/\\/g, '\\\\')
                    .replace(/'/g, "\\'")
                    .replace(/\n/g, '\\n')
                    .replace(/\r/g, '\\r');
            }

            /* ---------- 数据安全与图片校验 ---------- */
            function getValidImages(file) {
                if (!file || file.images == null) return [];
                const arr = Array.isArray(file.images) ? file.images : [file.images];
                return arr.filter(url => typeof url === 'string' && url.trim().length > 0);
            }

            /* ---------- 独立页面 slug ---------- */
            function toSlug(name) {
                return String(name || '').toLowerCase().trim()
                    .replace(/[^\p{L}\p{N}]+/gu, '-')
                    .replace(/^-+|-+$/g, '');
            }
            window.toSlug = toSlug;

            /* ---------- 更新日期解析（兼容 2026-6-10 与 2026-08-06） ---------- */
            function parseDate(dateStr) {
                if (!dateStr) return 0;
                const m = String(dateStr).match(/(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
                if (!m) return 0;
                return new Date(+m[1], +m[2] - 1, +m[3]).getTime();
            }

            /* ---------- 排序 ---------- */
            function sortFiles(list) {
                if (currentSort !== 'date') return list;
                if (list === files && dateSortedFiles) return dateSortedFiles;
                const arr = list.slice().sort((a, b) => parseDate(b.date) - parseDate(a.date));
                if (list === files) dateSortedFiles = arr;
                return arr;
            }

            /* ---------- 个人下载记录（localStorage） ---------- */
            const DL_HISTORY_KEY = 'sfs_dl_history';
            let dlHistory = [];
            try {
                const savedHistory = JSON.parse(localStorage.getItem(DL_HISTORY_KEY));
                if (Array.isArray(savedHistory)) dlHistory = savedHistory.filter(item => item && item.name);
            } catch (e) {
                dlHistory = [];
            }
            function saveDlHistory() {
                try { localStorage.setItem(DL_HISTORY_KEY, JSON.stringify(dlHistory)); } catch (e) {}
            }
            function addDlHistory(name) {
                dlHistory = dlHistory.filter(h => h.name !== name);
                dlHistory.unshift({ name, time: Date.now() });
                if (dlHistory.length > 50) dlHistory = dlHistory.slice(0, 50);
                saveDlHistory();
            }

            /* ---------- 图片CDN回退列表（国内优先，base含完整路径前缀） ---------- */
            const CDN_MIRRORS = [
                'https://cdn.jsdmirror.cn/gh/aaaa111ssf/images@main',
                'https://testingcf.jsdelivr.net/gh/aaaa111ssf/images@main',
                'https://cdn.jsdmirror.com/gh/aaaa111ssf/images@main',
                'https://cdn.jsdelivr.net/gh/aaaa111ssf/images@main'
            ];
            // 仅替换当前图集里已有本地缩略图的封面；画廊仍使用原图。
            const LOCAL_COVERS = new Set(['249.webp', '248.webp', '247.webp', '246.webp', '245.webp', '244.webp', '243.webp', '49.webp']);
            function cardCover(url) {
                const name = url.slice(url.lastIndexOf('/') + 1);
                return LOCAL_COVERS.has(name) && CDN_MIRRORS.some(base => url === base + '/' + name)
                    ? '/assets/covers/' + name : url;
            }
            const IMG_TIMEOUT_MS = 3200;
            const MAX_IMG_MIRROR_ATTEMPTS = 3;

            /* ---------- 图片加载超时回退（慢则自动换源） ---------- */
            function armImgTimeout(img) {
                if (img._imgTimer) clearTimeout(img._imgTimer);
                img._imgTimer = setTimeout(function() {
                    img._imgTimer = null;
                    // 已成功加载则跳过
                    if (!img.isConnected || (img.complete && img.naturalWidth > 0)) return;
                    window.handleImgError(img);
                }, IMG_TIMEOUT_MS);
            }

            // 重新筛选时及时释放旧节点，防止滚出视口的图片被观察器一直持有。
            function releaseImages(root) {
                root.querySelectorAll('img.lazy-img').forEach(img => {
                    if (imgObserver) imgObserver.unobserve(img);
                    clearTimeout(img._imgTimer);
                });
            }

            /* ---------- 图片加载失败/超时回退 ---------- */
            function showImgPlaceholder(img) {
                const wrap = img.parentElement;
                if (!wrap) return;
                // 详情页封面与标题共用容器，画廊里还可能有其他可用图片。
                if (!wrap.matches('.card-image-wrap, .sug-img-wrap')) {
                    img.hidden = true;
                    img.style.display = 'none';
                    return;
                }
                wrap.classList.add('card-image-placeholder');
                const icon = img.dataset.icon || 'file';
                wrap.innerHTML = `
                    <div class="card-image-fallback">
                        <span class="fallback-icon">${svgIcon(icon)}</span>
                        <span class="fallback-text">暂无预览</span>
                    </div>
                `;
            }

            window.handleImgError = function(img) {
                clearTimeout(img._imgTimer);
                img.onerror = null;
                if (!img.isConnected) return;
                if (!img.classList.contains('lazy-img')) {
                    img.style.display = 'none';
                    return;
                }

                const currentSrc = img.src || '';
                const fileName = currentSrc.substring(currentSrc.lastIndexOf('/') + 1);
                // 按原始地址排除已尝试的来源，避免跳过排在当前源之前的镜像。
                if (!img._fallbackUrls) {
                    const known = currentSrc.startsWith(location.origin + '/assets/covers/') || CDN_MIRRORS.some(base => currentSrc.startsWith(base + '/'));
                    img._fallbackUrls = known && fileName ? CDN_MIRRORS.map(base => base + '/' + fileName)
                        .filter(url => url !== currentSrc).slice(0, MAX_IMG_MIRROR_ATTEMPTS) : [];
                }
                const next = img._fallbackUrls.shift();
                if (!next) {
                    showImgPlaceholder(img);
                    return;
                }
                img.onerror = function() { window.handleImgError(img); };
                img.src = next;
                armImgTimeout(img);
            };

            /* ---------- 图片加载完成移除骨架屏 ---------- */
            window.handleImgLoad = function(img) {
                if (img._imgTimer) { clearTimeout(img._imgTimer); img._imgTimer = null; }
                img.classList.add('loaded');
                const wrap = img.closest('.card-image-wrap');
                if (wrap) {
                    wrap.style.setProperty('--shimmer-done', '1');
                    wrap.classList.add('img-loaded');
                }
            }

            /* ---------- 工具 ---------- */
            // summary: 弹窗全关掉后解除整页锁定
            function checkAndRemoveModalOpen() {
                const anyActive = document.querySelector(
                    '.img-viewer-overlay.active, .mod-detail-overlay.active, .sponsor-modal-overlay.active, .dl-history-overlay.active, .blueprint-dependency-overlay.active, .settings-panel.active, .settings-panel-overlay.active, .announce-panel.active, .announce-panel-overlay.active, .forum-picker-overlay.active, .forum-manage-overlay.active'
                );
                if (!anyActive) document.body.classList.remove('modal-open');
            }

            // summary: 兜底——锁定状态卡住时整页点不动，这里自动松开
            function clearStuckModalOpen() {
                if (!document.body.classList.contains('modal-open')) return;
                checkAndRemoveModalOpen();
            }
            document.addEventListener('visibilitychange', function () {
                if (!document.hidden) setTimeout(clearStuckModalOpen, 120);
            });
            window.addEventListener('pageshow', function () { setTimeout(clearStuckModalOpen, 120); });
            window.addEventListener('load', function () { setTimeout(clearStuckModalOpen, 1500); });

            /* ---------- 图片懒加载 ---------- */
            let lazyLoad = true;
            function loadImage(img) {
                if (!img.isConnected || !img.dataset.src) return;
                img.decoding = 'async';
                img.loading = 'eager';
                img.src = img.dataset.src;
                img.removeAttribute('data-src');
                armImgTimeout(img);
            }
            const imgObserver = 'IntersectionObserver' in window
                ? new IntersectionObserver((entries, observer) => {
                    entries.forEach(entry => {
                        if (!entry.isIntersecting) return;
                        observer.unobserve(entry.target);
                        loadImage(entry.target);
                    });
                }, { rootMargin: '240px 0px' })
                : null;

            function observeLazyImages(root) {
                root.querySelectorAll('img.lazy-img').forEach(img => {
                    if (!img.dataset.src) {
                        if (!img.complete && !img._imgTimer) armImgTimeout(img);
                    } else if (lazyLoad && imgObserver) {
                        imgObserver.observe(img);
                    } else {
                        loadImage(img);
                    }
                });
            }
            window.addEventListener('sfs-lazy-load', event => {
                const wasLazy = lazyLoad;
                lazyLoad = event.detail;
                if (wasLazy && !lazyLoad) {
                    if (imgObserver) imgObserver.disconnect();
                    observeLazyImages(document);
                }
            });

            /* ---------- 下载方式 ---------- */
            const SITE_SETTINGS_KEY = 'sfs_site_settings';
            let downloadNavigationLockedUntil = 0;

            /* ---------- 蓝奏云提取码（2026-10-04 起） ----------
             * 背景：蓝奏云已改为强制密码制，免费用户无法取消提取码，下载前必须输入；
             *      且提取码区分大小写、输错 3 次锁页 15 分钟，所以本站的目标不是
             *      "让用户记住密码"，而是"让用户根本不需要手打"。
             *
             * ⚠️ 关键前提：**提取码不是全站都有的**。蓝奏云只对"新建/新设密码"的分享生效，
             *    改动之前上传的老链接依然免密。所以每条数据用 `pwd` 开关：
             *      pwd = 0 → 该条免密，不显示提取码（老链接一律用 0）
             *      pwd = 1 → 该条需要提取码，显示醒目徽章 + 点下载自动复制
             *    绝不能全站默认 1，否则老链接用户看到"提取码 afs"却输不进去，
             *    连错 3 次反被锁页，比不显示更糟。
             *
             * 提取码值集中在下面 LANZOU_PWD 一处 —— 以后换密码只改这一行，
             * 不必去数据里逐条改。
             */
            const LANZOU_PWD = 'afs';
            function isValidLanzouPwd(value) {
                return typeof value === 'string' && /^[A-Za-z0-9]{3,12}$/.test(value.trim());
            }
            // 把 1 / true / '1' / 'true' 都视为打开；其余（0 / '' / 缺失 / 非法）一律关闭。
            function isPwdEnabled(file) {
                if (!file) return false;
                const v = file.pwd;
                if (v === 1 || v === true) return true;
                if (typeof v === 'string') {
                    const s = v.trim().toLowerCase();
                    return s === '1' || s === 'true' || s === 'yes';
                }
                return false;
            }
            // 未开启 -> 返回 ''，调用方据此隐藏徽章、不复制剪贴板。
            function getLanzouPwd(file) {
                if (!isPwdEnabled(file)) return '';
                return isValidLanzouPwd(LANZOU_PWD) ? LANZOU_PWD : '';
            }
            // 点下载时静默把提取码放进剪贴板。必须在跳转前调用，
            // 因为 window.open 之后部分浏览器会限制剪贴板写入时机。
            // 失败不打扰用户：蓝奏云页面仍可手动输入。
            function copyLanzouPwd(pwd) {
                if (!pwd) return false;
                try {
                    if (navigator.clipboard && window.isSecureContext) {
                        return navigator.clipboard.writeText(pwd).then(() => true, () => false);
                    }
                } catch (e) {}
                // 回退：临时 textarea + execCommand，兼容非 https 环境。
                try {
                    const ta = document.createElement('textarea');
                    ta.value = pwd;
                    ta.setAttribute('readonly', '');
                    ta.style.position = 'fixed';
                    ta.style.left = '-9999px';
                    document.body.appendChild(ta);
                    ta.select();
                    const ok = document.execCommand('copy');
                    document.body.removeChild(ta);
                    return ok;
                } catch (e) {
                    return false;
                }
            }
            // 醒目密码条：卡片、紧凑卡片、详情弹窗三处复用同一套结构。
            // 醒目但不打扰 —— 蓝奏云老链接无密码，所以只在数据里确实带 pwd 时才显示。
            function getPwdBadgeHtml(file, options) {
                const pwd = getLanzouPwd(file);
                if (!pwd) return '';
                const compact = Boolean(options && options.compact);
                return `<div class="pwd-badge${compact ? ' pwd-badge-compact' : ''}">`
                    + `<span class="pwd-badge-tag">提取码</span>`
                    + `<code class="pwd-badge-value" data-pwd="${escapeHtml(pwd)}">${escapeHtml(pwd)}</code>`
                    + `<button type="button" class="pwd-badge-copy" data-copy-pwd="${escapeHtml(pwd)}" `
                    + `onclick="event.stopPropagation(); return copyPwdToClipboard('${escapeHtml(pwd)}')">复制</button>`
                    + (compact ? '' : '<span class="pwd-badge-hint">蓝奏云下载时使用</span>')
                    + `</div>`;
            }
            window.copyPwdToClipboard = function(pwd) {
                Promise.resolve(copyLanzouPwd(pwd)).then(ok => {
                    toast(ok ? '提取码已复制，去蓝奏云页面粘贴即可' : '复制失败，请手动输入提取码');
                });
                return false;
            };

            let selectedDownloadMode;
            function getDownloadMode() {
                if (selectedDownloadMode) return selectedDownloadMode;
                try {
                    const saved = JSON.parse(localStorage.getItem(SITE_SETTINGS_KEY) || '{}');
                    if (['direct', 'lanzou'].includes(saved.downloadMode)) return saved.downloadMode;
                    // 兼容旧版“手动”设置：旧手动下载即蓝奏云下载。
                    return saved.downloadMode === 'manual' ? 'lanzou' : 'direct';
                } catch (e) {
                    return 'direct';
                }
            }

            // summary: 直链放行任意 http/https 地址，不再限制域名
            function isAllowedDownloadSource(parsed) {
                return parsed.protocol === 'http:' || parsed.protocol === 'https:';
            }

            function getDirectDownload(file) {
                const installType = String(file && file.installType || '').toLowerCase();
                const installUrl = String(file && file.installUrl || '').trim();
                const sha256 = String(file && file.sha256 || '').trim();
                if (!file || !file.name || !installUrl || !['parts', 'textures'].includes(installType)) return null;
                try {
                    if (!isAllowedDownloadSource(new URL(installUrl))) return null;
                } catch (e) {
                    return null;
                }
                if (sha256 && !/^[a-f0-9]{64}$/i.test(sha256)) return null;
                return { installType, installUrl, sha256 };
            }

            function getDownloadLabel(file) {
                return getDownloadMode() === 'direct' && getDirectDownload(file) ? '直链下载' : '蓝奏云下载';
            }

            function openExternalDownload(url) {
                const target = String(url || '').trim();
                if (!target) {
                    toast('下载地址无效');
                    return false;
                }
                // 不使用 noopener 特性参数：部分浏览器会成功打开新页却返回 null，旧逻辑会因此再次改写当前页。
                const opened = window.open(target, '_blank');
                if (!opened) {
                    toast('浏览器阻止了新下载页面，请允许弹出窗口后重试');
                    return false;
                }
                try { opened.opener = null; } catch (e) {}
                return true;
            }

            function getBlueprintRequirements(blueprint) {
                if (!blueprint || !Array.isArray(blueprint.requirements)) return [];
                return blueprint.requirements
                    .filter(item => item && typeof item.name === 'string' && item.name.trim())
                    .map(item => ({ name: item.name.trim(), note: String(item.note || '').trim() }));
            }

            function createBlueprintCard(blueprint, index) {
                const safe = {
                    id: escapeJs(blueprint.id || blueprint.name || String(index)),
                    name: escapeHtml(blueprint.name || '未命名蓝图'),
                    size: escapeHtml(blueprint.size || '未知'),
                    date: escapeHtml(blueprint.date || ''),
                    tags: Array.isArray(blueprint.tags) ? blueprint.tags : []
                };
                const validImages = getValidImages(blueprint);
                const requirements = getBlueprintRequirements(blueprint);
                const tagsHtml = safe.tags.filter(tag => tag !== '配套蓝图').map(tag => `<span class="tag">${escapeHtml(tag)}</span>`).join('');
                const requirementHtml = requirements.length
                    ? requirements.map(requirement => `<span class="blueprint-requirement-chip">${svgIcon('box')}需要：${escapeHtml(requirement.name)}</span>`).join('')
                    : `<span class="blueprint-requirement-chip">${svgIcon('info')}无额外模组依赖</span>`;
                const imageHtml = validImages.length
                    ? `<div class="card-image-wrap blueprint-image-wrap"><img data-src="${escapeHtml(validImages[0])}" alt="${safe.name}预览图" class="lazy-img" data-icon="archive" data-mirror-idx="0" decoding="async" onerror="handleImgError(this)" onload="handleImgLoad(this)"></div>`
                    : `<div class="card-image-wrap card-image-placeholder blueprint-image-wrap"><div class="card-image-fallback"><span class="fallback-icon">${svgIcon('archive')}</span><span class="fallback-text">暂无预览</span></div></div>`;

                return `
                    <article class="file-card blueprint-card">
                        ${imageHtml}
                        <div class="card-body">
                            <div class="card-title">${safe.name}</div>
                            ${tagsHtml ? '<div class="card-tags">' + tagsHtml + '</div>' : ''}
                            <div class="blueprint-card-requirements">${requirementHtml}</div>
                            <div class="card-meta-boxes">
                                <div class="meta-box">${svgIcon('box')}<span>${safe.size}</span></div>
                                <div class="meta-box">${svgIcon('calendar')}<span>${safe.date}</span></div>
                            </div>
                            ${getPwdBadgeHtml(blueprint, { compact: true })}
                        </div>
                        <div class="card-actions">
                            <div class="card-actions-primary">
                                <button type="button" class="btn btn-download" onclick="openBlueprintDependency('${safe.id}', event)">${svgIcon('download')}<span>下载蓝图</span></button>
                            </div>
                        </div>
                    </article>
                `;
            }

            function renderBlueprints() {
                const grid = document.getElementById('blueprintGrid');
                const empty = document.getElementById('blueprintEmpty');
                if (!grid || !empty) return;
                if (!blueprints.length) {
                    grid.innerHTML = '';
                    empty.hidden = false;
                    return;
                }
                empty.hidden = true;
                grid.innerHTML = blueprints.map(createBlueprintCard).join('');
                observeLazyImages(grid);
            }

            window.openBlueprintDependency = function(id, event) {
                if (event) {
                    event.preventDefault();
                    event.stopPropagation();
                }
                const blueprint = blueprintIndexMap.get(String(id));
                if (!blueprint) return;
                pendingBlueprintDownload = blueprint;
                const requirements = getBlueprintRequirements(blueprint);
                const nameEl = document.getElementById('blueprintDependencyTitle');
                const descEl = document.getElementById('blueprintDependencyDesc');
                const requirementsEl = document.getElementById('blueprintRequirements');
                if (nameEl) nameEl.textContent = '“' + (blueprint.name || '该蓝图') + '”需要以下模组';
                if (descEl) descEl.textContent = requirements.length ? '请先下载并安装所列模组，再导入蓝图。' : '该蓝图未标记额外模组依赖。';
                if (requirementsEl) {
                    requirementsEl.innerHTML = requirements.length
                        ? requirements.map(requirement => `<div class="blueprint-requirement-row"><div><strong>${escapeHtml(requirement.name)}</strong><span>${escapeHtml(requirement.note || '需先下载并安装该模组')}</span></div><button type="button" onclick="openRequiredMod('${escapeJs(requirement.name)}')">查看模组</button></div>`).join('')
                        : `<div class="blueprint-requirement-row blueprint-requirement-free"><div><strong>无需额外模组</strong><span>可以继续下载并导入蓝图。</span></div></div>`;
                }
                const overlay = document.getElementById('blueprintDependencyOverlay');
                overlay.querySelector('.blueprint-dependency-dialog').scrollTop = 0;
                overlay.classList.add('active');
                overlay.setAttribute('aria-hidden', 'false');
                document.body.classList.add('modal-open');
            };

            window.closeBlueprintDependency = function() {
                const overlay = document.getElementById('blueprintDependencyOverlay');
                if (overlay) {
                    overlay.classList.remove('active');
                    overlay.setAttribute('aria-hidden', 'true');
                }
                pendingBlueprintDownload = null;
                checkAndRemoveModalOpen();
            };

            window.continueBlueprintDownload = function() {
                const blueprint = pendingBlueprintDownload;
                if (!blueprint) return;
                const url = String(blueprint.link || '').trim();
                if (!url) {
                    toast('该蓝图暂未配置下载地址');
                    return;
                }
                const pwd = getLanzouPwd(blueprint);
                if (pwd) copyLanzouPwd(pwd);
                closeBlueprintDependency();
                if (openExternalDownload(url)) addDlHistory('蓝图 · ' + (blueprint.name || '未命名蓝图'));
            };

            window.openRequiredMod = function(name) {
                closeBlueprintDependency();
                showPage('mods');
                applyCategory('all', { skipRender: true, skipHash: true });
                searchInput.value = name;
                runSearch();
                window.scrollTo({ top: 0 });
            };

            function updateDownloadLabels() {
                document.querySelectorAll('[data-download-label]').forEach(label => {
                    const index = Number(label.dataset.downloadLabel);
                    const value = getDownloadLabel(files[index]);
                    if (label.textContent !== value) label.textContent = value;
                    const badge = label.closest('.file-card')?.querySelector('.pwd-badge');
                    if (badge) badge.hidden = value === '直链下载';
                });
            }

            window.addEventListener('sfs-download-mode-change', event => {
                if (selectedDownloadMode === event.detail) return;
                selectedDownloadMode = event.detail;
                updateDownloadLabels();
            });

            /* ---------- 模组依赖关系 ----------
               数据格式（data/data.json）：
               1. 顶层 config.depsEnabled 控制依赖功能的总开关（缺省视为开启）；
               2. 单个模组可用 "depsEnabled": false 单独关闭；
               3. 模组用 requirements 数组声明前置模组：
                  "requirements": [{ "name": "猎鹰九号-V2", "note": "需先安装该模组" }]
                  name 必填；note 可选，缺省为「需先下载并安装该模组」。
               开启后：卡片与详情展示依赖徽章，下载前弹确认框（与蓝图依赖弹窗同款式）。 */
            function getDepsEnabled(file) {
                if (file && file.depsEnabled === false) return false;
                return !(siteConfig && siteConfig.depsEnabled === false);
            }

            function getModRequirements(file) {
                if (!file || !Array.isArray(file.requirements)) return [];
                return file.requirements
                    .map(item => {
                        if (typeof item === 'string') return { name: item.trim(), note: '' };
                        if (item && typeof item === 'object' && item.name) {
                            return { name: String(item.name).trim(), note: String(item.note || '').trim() };
                        }
                        return null;
                    })
                    .filter(item => item && item.name)
                    .map(item => ({ name: item.name, note: item.note || '需先下载并安装该模组' }));
            }

            function openModDependency(file, index, requirements) {
                pendingModDownload = index;
                const nameEl = document.getElementById('modDependencyTitle');
                const descEl = document.getElementById('modDependencyDesc');
                const requirementsEl = document.getElementById('modRequirements');
                if (nameEl) nameEl.textContent = '“' + (file.name || '该模组') + '”需要以下模组';
                if (descEl) descEl.textContent = '请先下载并安装所列模组，再安装本模组。';
                if (requirementsEl) {
                    requirementsEl.innerHTML = requirements.map(requirement =>
                        `<div class="blueprint-requirement-row"><div><strong>${escapeHtml(requirement.name)}</strong><span>${escapeHtml(requirement.note)}</span></div><button type="button" onclick="openRequiredModFromDetail('${escapeJs(requirement.name)}')">查看模组</button></div>`
                    ).join('');
                }
                const overlay = document.getElementById('modDependencyOverlay');
                if (!overlay) {
                    // 弹窗结构缺失时直接放行下载，避免功能异常把下载完全堵死
                    pendingModDownload = null;
                    window.handleModDownload(index, null, true);
                    return;
                }
                overlay.querySelector('.blueprint-dependency-dialog').scrollTop = 0;
                overlay.classList.add('active');
                overlay.setAttribute('aria-hidden', 'false');
                document.body.classList.add('modal-open');
            }

            window.closeModDependency = function() {
                const overlay = document.getElementById('modDependencyOverlay');
                if (overlay) {
                    overlay.classList.remove('active');
                    overlay.setAttribute('aria-hidden', 'true');
                }
                pendingModDownload = null;
                checkAndRemoveModalOpen();
            };

            window.continueModDownload = function() {
                const index = pendingModDownload;
                window.closeModDependency();
                if (index != null) window.handleModDownload(index, null, true);
            };

            // 从依赖弹窗 / 详情页跳到「所需模组」：关掉弹层后回到模组页并搜索
            window.openRequiredModFromDetail = function(name) {
                window.closeModDependency();
                window.closeModDetail();
                window.openRequiredMod(name);
            };

            window.handleModDownload = function(index, event, skipDepCheck) {
                if (event) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    event.stopPropagation();
                }
                const now = Date.now();
                if (now < downloadNavigationLockedUntil) return false;
                const file = files[index];
                if (!file) return false;
                // 依赖确认：声明了前置模组且依赖功能开启时，先弹确认框，
                // 用户点「我已了解，继续下载」后带 skipDepCheck 重入。
                if (!skipDepCheck) {
                    const requirements = getDepsEnabled(file) ? getModRequirements(file) : [];
                    if (requirements.length) {
                        openModDependency(file, index, requirements);
                        return false;
                    }
                }
                // 同一点击在浏览器、卡片父级或内联事件中重复传播时，只允许第一条路径执行。
                downloadNavigationLockedUntil = now + 1200;
                const mode = getDownloadMode();
                const payload = getDirectDownload(file);
                // 走蓝奏云时先把提取码放进剪贴板：用户跳过去可直接粘贴，
                // 完全绕开「记住/手打 3 位小写字母」以及连错 3 次锁页 15 分钟的风险。
                // 必须在 openExternalDownload 之前调用。
                const pwd = getLanzouPwd(file);
                function goLanzou() {
                    if (pwd) copyLanzouPwd(pwd);
                    if (openExternalDownload(file.link)) logDownload(index);
                }

                if (mode === 'direct' && payload) {
                    if (openExternalDownload(payload.installUrl)) logDownload(index);
                } else {
                    if (mode === 'direct') toast('此资源未配置直链，已改用蓝奏云下载');
                    goLanzou();
                }
                return false;
            };

            /* ---------- 渲染：主卡片（截图风格） ---------- */
            function createModCard(file, index, position) {
                const validImages = getValidImages(file);

                const safe = {
                    name: escapeHtml(file.name || '未命名模组'),
                    desc: escapeHtml(file.desc || '暂无描述'),
                    author: escapeHtml(file.author || 'A Future star'),
                    version: escapeHtml(file.version || 'v1.0'),
                    size: escapeHtml(file.size || '未知'),
                    date: escapeHtml(file.date || ''),
                    link: escapeHtml(file.link || '#'),
                    tags: Array.isArray(file.tags) ? file.tags : [],
                    type: file.type || 'default'
                };

                const tagsHtml = safe.tags.map(tag => `<span class="tag">${escapeHtml(tag)}</span>`).join('');
                const icon = typeIconNames[safe.type] || typeIconNames.default;
                // 依赖提示：声明了前置模组且依赖功能开启时，卡片上展示依赖徽章
                const requirements = getDepsEnabled(file) ? getModRequirements(file) : [];
                const depsHtml = requirements.length
                    ? `<div class="blueprint-card-requirements">${requirements.map(r => `<span class="blueprint-requirement-chip">${svgIcon('box')}依赖：${escapeHtml(r.name)}</span>`).join('')}</div>`
                    : '';

                let imageHtml = '';
                if (validImages.length > 0) {
                    const enableThumbs = window.matchMedia('(min-width: 769px)').matches;
                    const thumbs = enableThumbs ? validImages.slice(1, 3) : [];
                    const moreCount = enableThumbs && validImages.length > 3 ? validImages.length - 3 : 0;
                    const thumbsHtml = thumbs.length ? `
                        <div class="card-image-gallery" onclick="event.stopPropagation()">
                    ${thumbs.map((img, i) => `<img data-src="${escapeHtml(img)}" decoding="async" role="button" tabindex="0" onclick="openImgViewer(${index}, ${i+1})" alt="${escapeHtml(safe.name)}缩略图${i+1}" class="lazy-img" onload="handleImgLoad(this)" onerror="handleImgError(this)">`).join('')}
                            ${moreCount ? `<span style="color:#fff;font-size:0.7rem;padding:4px 6px;background:rgba(0,0,0,0.4);border-radius:4px;white-space:nowrap;">+${moreCount}</span>` : ''}
                        </div>
                    ` : '';
                    const eagerCount = window.matchMedia('(max-width: 640px)').matches ? 1 : 3;
                    const isAboveFold = main.dataset.page === 'mods' && position < eagerCount;
                    const fetchPriority = position === 0 ? 'fetchpriority="high"' : '';
                    imageHtml = `
                        <div class="card-image-wrap">
                        <img ${isAboveFold ? 'src' : 'data-src'}="${escapeHtml(cardCover(validImages[0]))}" alt="${safe.name}预览图" class="lazy-img" data-icon="${icon}" decoding="async" onerror="handleImgError(this)" onload="handleImgLoad(this)" ${isAboveFold ? `loading="eager" ${fetchPriority}` : 'loading="lazy"'}>
                            ${thumbsHtml}
                        </div>
                    `;
                } else {
                    imageHtml = `
                        <div class="card-image-wrap card-image-placeholder">
                            <div class="card-image-fallback">
                                <span class="fallback-icon">${svgIcon(icon)}</span>
                                <span class="fallback-text">暂无预览</span>
                            </div>
                        </div>
                    `;
                }

                return `
                    <article class="file-card" onclick="openModDetail(${index})" style="cursor:pointer;">
                        ${imageHtml}
                        <div class="card-body">
                            <div class="card-title">${safe.name}</div>
                            <div class="card-subtitle">
                                ${safe.author === '未知' ? '' : '<span class="card-inline-meta">' + svgIcon('user') + safe.author + '</span>'}
                                <span class="card-inline-meta">${svgIcon('tag')}${safe.version}</span>
                            </div>
                            <div class="card-tags">${tagsHtml}</div>
                            ${depsHtml}
                            ${safe.desc === safe.name ? '' : '<div class="card-desc">' + safe.desc + '</div>'}
                            <div class="card-meta-boxes">
                                <div class="meta-box">${svgIcon('box')}<span>${safe.size}</span></div>
                                <div class="meta-box">${svgIcon('calendar')}<span>${safe.date}</span></div>
                            </div>
                            ${getPwdBadgeHtml(file, { compact: true })}
                        </div>
                        <div class="card-actions">
                            <div class="card-actions-primary">
                                <button class="btn btn-detail" onclick="event.stopPropagation(); openModDetail(${index})">${svgIcon('info')}<span>详情</span></button>
                                <button type="button" class="btn btn-download" onclick="return handleModDownload(${index}, event)">${svgIcon('download')}<span data-download-label="${index}">${getDownloadLabel(file)}</span></button>
                            </div>
                        </div>
                    </article>
                `;
            }

            // 首屏分批入场，轻量模式保留前四张的动效。
            function appendCards(grid, batch, start, lite) {
                const fragment = document.createElement('template');
                fragment.innerHTML = batch.map((file, i) => createModCard(file, fileIndexMap.get(file), start + i)).join('');
                const cards = Array.from(fragment.content.children);
                cards.forEach((card, i) => {
                    if (start + i < (lite ? 4 : 8)) {
                        card.classList.add('card-enter');
                        card.style.setProperty('--card-enter-delay', ((start + i) * 0.03) + 's');
                    }
                });
                if (getDownloadMode() === 'direct') {
                    cards.forEach((card, i) => {
                        const badge = card.querySelector('.pwd-badge');
                        if (badge && getDirectDownload(batch[i])) badge.hidden = true;
                    });
                }
                grid.appendChild(fragment.content);
                cards.forEach(observeLazyImages);
            }

            // summary: 等下一帧再渲染下一批卡片，别让主线程一口气干到底
            const scheduleChunk = window.requestAnimationFrame
                ? function (fn) { window.requestAnimationFrame(fn); }
                : function (fn) { window.setTimeout(fn, 16); };

            /* ---------- 主渲染 ---------- */
            function renderFiles() {
                const grid = document.getElementById('fileGrid');
                const noResults = document.getElementById('noResults');
                if (!catalogReady) return;
                document.getElementById('gridLoading').classList.add('hidden');
                noResults.classList.remove('show');
                releaseImages(noResults);
                noResults.textContent = '';
                const rawQuery = searchKeyword.trim();
                const lowerFilter = rawQuery.toLowerCase();


                /* 标签搜索：#开头则在tags中查找 */
                const isTagSearch = rawQuery.startsWith('#');
                const tagQuery = isTagSearch ? rawQuery.slice(1).toLowerCase() : '';

                /* 允许搜索词按顺序匹配名称中的不连续字符 */
                function matchesInOrder(name, query) {
                    if (!query || !name) return false;
                    let qi = 0;
                    for (let ni = 0; ni < name.length && qi < query.length; ni++) {
                        if (name[ni].toLowerCase() === query[qi]) {
                            qi++;
                        }
                    }
                    return qi === query.length;
                }

                const matches = [];

                const sortedFiles = sortFiles(files);

                sortedFiles.forEach(file => {
                    const matchCategory = fileMatchesCategory(file, currentCategory);
                    let matchSearch = false;
                    if (isTagSearch) {
                        matchSearch = tagQuery && Array.isArray(file.tags) && file.tags.some(t => t.toLowerCase().includes(tagQuery));
                    } else if (lowerFilter) {
                        const searchText = fileSearchIndex.get(file) || '';
                        matchSearch = searchText.includes(lowerFilter) || matchesInOrder(file.name || '', lowerFilter);
                    } else {
                        matchSearch = true;
                    }
                    if (matchCategory && matchSearch) matches.push(file);
                });

                // 分帧生成并插入卡片，每帧只处理新增节点。快速筛选时取消旧批次。
                const seq = ++renderSeq;
                const lite = document.documentElement.classList.contains('lite');
                const chunkSize = lite ? 12 : 24;
                const visibleCount = matches.length;
                releaseImages(grid);
                grid.textContent = '';
                grid.style.display = visibleCount ? 'grid' : 'none';
                function renderChunk(start) {
                    if (seq !== renderSeq || start >= visibleCount) return;
                    appendCards(grid, matches.slice(start, start + chunkSize), start, lite);
                    if (start + chunkSize < visibleCount) scheduleChunk(() => renderChunk(start + chunkSize));
                }
                renderChunk(0);

                document.getElementById('totalCount').textContent = visibleCount;

                if (visibleCount === 0) {
                    noResults.classList.add('show');
                    noResults.innerHTML = '<h2>没有找到匹配的模组</h2><p>换个关键词，或查看全部模组。</p>' +
                        '<button type="button" class="load-error-retry">清除筛选</button>';
                    noResults.querySelector('button').addEventListener('click', function() {
                        searchInput.value = '';
                        applyCategory('all', { skipRender: true, skipHash: true });
                        runSearch();
                        searchInput.focus();
                    });
                }
            }

            /* ---------- 事件绑定 ---------- */
            const searchInput = document.getElementById('searchInput');
            searchInput.value = searchKeyword;
            function runSearch() {
                clearTimeout(searchRenderTimer);
                searchKeyword = searchInput.value;
                renderFiles();
                updatePageUrl();
            }
            searchInput.addEventListener('input', e => {
                clearTimeout(searchRenderTimer);
                if (!e.isComposing) searchRenderTimer = setTimeout(runSearch, 150);
            });
            searchInput.addEventListener('keydown', e => {
                if (e.key === 'Enter' && !e.isComposing) {
                    runSearch();
                    searchInput.blur();
                }
            });
            document.querySelector('.search-btn').addEventListener('click', runSearch);

            /* ---------- 分类导航（涂装包 / 自定义部件） ---------- */
            const categoryNav = document.getElementById('categoryNav');
            const categoryTabs = categoryNav
                ? Array.prototype.slice.call(categoryNav.querySelectorAll('.category-tab'))
                : [];

            const main = document.getElementById('main-content');
            const pageTabs = document.querySelectorAll('.nav-item[data-page]');
            function updatePageUrl() {
                const url = new URL(location.href);
                if (searchKeyword.trim()) url.searchParams.set('q', searchKeyword.trim());
                else url.searchParams.delete('q');
                if (main.dataset.page !== 'forum') clearForumParams(url);
                url.hash = main.dataset.page === 'mods' ? (currentCategory === 'all' ? '' : currentCategory) : main.dataset.page;
                try { history.replaceState(null, '', url); } catch (e) {}
            }

            function showPage(page) {
                main.dataset.page = page;
                pageTabs.forEach(tab => {
                    const active = tab.dataset.page === page;
                    tab.classList.toggle('active', active);
                    if (active) tab.setAttribute('aria-current', 'page');
                    else tab.removeAttribute('aria-current');
                });
                document.getElementById('tutorialSection').style.display = page === 'tutorial' ? 'block' : 'none';
                document.getElementById('toolsPage').hidden = page !== 'tools';
                document.getElementById('aboutPage').style.display = page === 'about' ? 'block' : 'none';
                document.getElementById('blueprintPage').style.display = page === 'blueprints' ? 'block' : 'none';
                const forumPage = document.getElementById('forumPage');
                if (forumPage) forumPage.hidden = page !== 'forum';
                if (page === 'blueprints') loadBlueprints();
                if (page === 'forum') initForum();
            }

            function applyCategory(key, options) {
                const opts = options || {};
                currentCategory = CATEGORY_ORDER.includes(key) ? key : 'all';
                categoryTabs.forEach(function(tab) {
                    const on = tab.dataset.category === currentCategory;
                    tab.classList.toggle('active', on);
                    tab.setAttribute('aria-pressed', on ? 'true' : 'false');
                });
                if (!opts.skipHash) updatePageUrl();
                if (!opts.skipRender) renderFiles();
            }

            // 分类标签点击
            categoryTabs.forEach(function(tab) {
                tab.addEventListener('click', function(e) {
                    e.preventDefault();
                    const key = this.dataset.category;
                    applyCategory(key);
                });
            });

            document.getElementById('sortSelect').addEventListener('change', function() {
                currentSort = this.value;
                renderFiles();
            });

            document.querySelectorAll('.tutorial-tab').forEach(tab => {
                tab.addEventListener('click', function() {
                    document.querySelectorAll('.tutorial-tab').forEach(t => t.classList.remove('active'));
                    this.classList.add('active');
                    document.querySelectorAll('.tutorial-content').forEach(c => c.classList.remove('active'));
                    document.getElementById('tutorial-' + this.dataset.tutorial).classList.add('active');
                });
            });

            pageTabs.forEach(tab => tab.addEventListener('click', e => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                showPage(tab.dataset.page);
                updatePageUrl();
            }));

            /* 只在本机生成草稿。用户可任选邮箱，也可以仅复制地址。 */
            const contact = document.getElementById('contact');
            const contactTopics = {
                submit: {
                    hint: document.getElementById('contactHint').textContent,
                    fields: ['模组名称', '作者', '适用版本', '模组简介', '下载链接', '所需依赖（如有）']
                },
                feedback: {
                    hint: '请说明出问题的页面或模组、设备和版本，以及出现问题的步骤。有截图也可以附上。',
                    fields: ['页面或模组', '设备与版本', '操作步骤', '遇到的问题']
                },
                other: { hint: '欢迎来信交流合作、提出建议或咨询其他事项。', fields: ['咨询内容'] }
            };
            function selectContactTopic(key) {
                const topic = contactTopics[key];
                const selected = contact.querySelector('[data-topic="' + key + '"]');
                contact.querySelectorAll('[data-topic]').forEach(button => {
                    button.setAttribute('aria-pressed', String(button === selected));
                });
                document.getElementById('contactHint').textContent = topic.hint;
                const subject = encodeURIComponent('【SFS 汉化模组站】' + selected.textContent);
                const body = encodeURIComponent(topic.fields.map(field => field + '：').join('\r\n'));
                contact.querySelectorAll('.mail-row a').forEach(link => {
                    link.href = 'mailto:' + link.textContent + '?subject=' + subject + '&body=' + body;
                });
            }
            selectContactTopic('submit');
            contact.querySelectorAll('[data-topic]').forEach(button => button.addEventListener('click', () => {
                const key = button.dataset.topic;
                selectContactTopic(key);
                const hash = key === 'submit' ? '#contact' : '#contact-' + key;
                try { history.replaceState(null, '', hash); } catch (e) {}
            }));
            contact.querySelectorAll('.mail-row button').forEach(button => button.addEventListener('click', async () => {
                const address = button.previousElementSibling.textContent;
                try {
                    await navigator.clipboard.writeText(address);
                    toast('已复制 ' + address);
                } catch (e) {
                    window.prompt('请手动复制邮箱地址', address);
                }
            }));

            /* ---------- 模组详情 ---------- */
            window.openModDetail = function(index) {
                const file = files[index];
                if (!file) return;
                const validImages = getValidImages(file);
                const box = document.getElementById('modDetailBox');
                const tags = (Array.isArray(file.tags) ? file.tags : []).map(t => `<span>${escapeHtml(t)}</span>`).join('');
                const icon = typeIconNames[file.type] || typeIconNames.default;
                const modName = file.name || '未命名模组';
                const slug = toSlug(modName);
                const modUrl = location.origin + '/mod/' + slug;
                const detailInfo = [
                    ['tag', '版本', file.version || 'v1.0'],
                    ['user', '作者', file.author || 'A Future star'],
                    ['code', '兼容', file.compat || '1.6.00.3+'],
                    ['box', '大小', file.size || '未知'],
                    ['calendar', '更新', file.date || '']
                ];
                const detailInfoHtml = detailInfo.map(([iconName, label, value]) => `<span class="detail-info-item">${svgIcon(iconName)}<span><b>${label}</b>${escapeHtml(value)}</span></span>`).join('');

                const firstImage = validImages.length > 0
                    ? `<img data-src="${escapeHtml(validImages[0])}" alt="${escapeHtml(file.name||'模组')}预览图" class="lazy-img" data-icon="${icon}" data-mirror-idx="0" loading="lazy" decoding="async" onerror="handleImgError(this)" onload="handleImgLoad(this)">`
                    : `<div style="height:100%;background:#f5f5f5;display:flex;align-items:center;justify-content:center;"><div class="card-image-fallback"><span class="fallback-icon">${svgIcon(icon)}</span><span class="fallback-text">暂无预览</span></div></div>`;

                const gallery = validImages.length > 0 ?
                    `<div class="detail-section"><h4>预览图</h4><div class="mod-detail-gallery">${validImages.map((img,i)=>`<img data-src="${escapeHtml(img)}" alt="${escapeHtml(file.name||'模组')}预览图${i+1}" data-icon="${icon}" class="lazy-img" data-mirror-idx="0" loading="lazy" decoding="async" role="button" tabindex="0" onclick="openImgViewer(${index},${i})" onerror="handleImgError(this)" onload="handleImgLoad(this)">`).join('')}</div></div>` : '';

                // 依赖模组区块：声明了前置模组且依赖功能开启时才显示
                const detailRequirements = getDepsEnabled(file) ? getModRequirements(file) : [];
                const depsSection = detailRequirements.length
                    ? `<div class="detail-section"><h4>依赖模组</h4><div class="blueprint-requirements">${detailRequirements.map(requirement =>
                        `<div class="blueprint-requirement-row"><div><strong>${escapeHtml(requirement.name)}</strong><span>${escapeHtml(requirement.note)}</span></div><button type="button" onclick="openRequiredModFromDetail('${escapeJs(requirement.name)}')">查看模组</button></div>`).join('')}</div></div>`
                    : '';

                box.innerHTML = `
                    <div class="mod-detail-header">
                        ${firstImage}
                        <div class="header-overlay">
                            <h2 id="modDetailTitle">${escapeHtml(modName)}</h2>
                            <div class="header-tags">${tags}</div>
                        </div>
                    </div>
                    <div class="mod-detail-body">
                        ${getDownloadLabel(file) === '直链下载' ? '' : getPwdBadgeHtml(file)}
                        <div class="detail-section"><h4>简介</h4><p>${escapeHtml(file.desc || '暂无描述')}</p></div>
                        <div class="detail-section"><h4>信息</h4><div class="detail-info-grid">${detailInfoHtml}</div></div>
                        ${depsSection}
                        <div class="detail-section detail-rating">
                            <div class="detail-section-heading">
                                <h4>评分</h4>
                                <button type="button" class="rating-edit-btn" id="ratingEditBtn" onclick="openRatingEditor()" aria-label="编辑评分">${svgIcon('edit')}<span>编辑评分</span></button>
                            </div>
                            <div class="rating-summary" id="detailRatingSummary" aria-live="polite">
                                <div class="rating-score" id="detailRatingScore">--</div>
                                <div class="stars rating-read-stars" id="detailRatingStars" aria-label="评分加载中"></div>
                                <span class="rating-count" id="detailRatingCount">正在加载评分...</span>
                            </div>
                            <div class="rating-msg" id="detailRatingMsg"></div>
                            <div class="rating-editor" id="ratingEditor" hidden aria-label="编辑评分">
                                <div class="rating-editor-head"><strong>为模组评分</strong><button type="button" class="rating-editor-close" onclick="closeRatingEditor()" aria-label="取消编辑">${svgIcon('close')}</button></div>
                                <p class="rating-editor-desc" id="ratingEditorDesc">请选择 1 至 5 星</p>
                                <div class="stars rating-editor-stars" id="ratingEditorStars" role="group" aria-label="选择星级"></div>
                                <div class="rating-editor-actions">
                                    <button type="button" class="rating-cancel-btn" onclick="closeRatingEditor()">取消</button>
                                    <button type="button" class="rating-submit-btn" id="ratingSubmitBtn" onclick="submitRating()" disabled>提交评分</button>
                                </div>
                            </div>
                        </div>
                        ${gallery}
                        <div class="detail-section detail-comments" id="commentSection">
                            <div class="detail-section-heading">
                                <h4>评论交流</h4>
                                <div class="comment-head-actions">
                                    <button type="button" class="comment-go-forum" onclick="openForumWithMod('${escapeJs(slug)}')">去交流区发帖</button>
                                    <span class="comment-tip">友善发言，刷屏会被自动拦截</span>
                                </div>
                            </div>
                            <div id="waline" class="waline-wrap">
                                <div class="comment-loading" id="commentLoading">评论加载中...</div>
                            </div>
                        </div>
                    </div>
                    <div class="mod-detail-footer">
                        <button aria-label="关闭详情" onclick="closeModDetail()" class="detail-btn detail-btn-secondary">${svgIcon('close')}<span>关闭</span></button>
                        <button aria-label="分享模组" onclick="shareModLink(${index})" class="detail-btn detail-btn-share">${svgIcon('share')}<span>分享</span></button>
                        <button type="button" class="detail-btn detail-btn-primary" onclick="return handleModDownload(${index}, event)">${svgIcon('download')}<span data-download-label="${index}">${getDownloadLabel(file)}</span></button>
                    </div>
                `;
                document.getElementById('modDetailOverlay').classList.add('active');
                document.body.classList.add('modal-open');
                box.scrollTop = 0;
                observeLazyImages(box);
                // 加载只读评分摘要
                loadRating(modName);
                // 加载评论区
                initModComments(slug);
            };

            window.closeModDetail = function() {
                ratingRequestId += 1;
                activeRatingMod = '';
                destroyModComments();
                releaseImages(document.getElementById('modDetailBox'));
                document.getElementById('modDetailOverlay').classList.remove('active');
                checkAndRemoveModalOpen();
            };

            /* ---------- 分享模组链接 ---------- */
            window.shareModLink = function(index) {
                const file = files[index];
                if (!file) return;
                const slug = toSlug(file.name || '');
                const url = location.origin + '/mod/' + slug;
                const text = file.name + ' - SFS汉化模组下载中心';
                if (navigator.share) {
                    navigator.share({ title: text, url }).catch(() => {});
                } else if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(url).then(() => {
                        toast('链接已复制：' + url);
                    }).catch(() => {
                        window.prompt('复制模组链接：', url);
                    });
                } else {
                    window.prompt('复制模组链接：', url);
                }
            };

            /* ---------- 评分：默认只读，编辑后再提交 ---------- */
            function makeStarSvg(cls) {
                const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                svg.setAttribute('viewBox', '0 0 24 24');
                svg.setAttribute('class', cls);
                svg.innerHTML = '<path d="M12 2l2.9 6.26 6.6.57-5 4.47 1.5 6.7L12 16.9 5.99 20l1.5-6.7-5-4.47 6.6-.57z"/>';
                return svg;
            }

            function renderStars(container, score, onClick) {
                if (!container) return;
                container.innerHTML = '';
                for (let i = 1; i <= 5; i++) {
                    const fill = Math.min(1, Math.max(0, Number(score) - i + 1));
                    const wrap = document.createElement(onClick ? 'button' : 'span');
                    wrap.className = 'star-wrap' + (onClick ? ' star-option' : '');
                    if (onClick) {
                        wrap.type = 'button';
                        wrap.title = '选择 ' + i + ' 星';
                        wrap.setAttribute('aria-label', '选择 ' + i + ' 星');
                        wrap.onclick = function() { onClick(i); };
                    }
                    const base = makeStarSvg('star-svg-base');
                    const fillSpan = document.createElement('span');
                    fillSpan.className = 'star-fill';
                    fillSpan.style.width = (fill * 100) + '%';
                    fillSpan.appendChild(makeStarSvg('star-svg-fill'));
                    wrap.appendChild(base);
                    wrap.appendChild(fillSpan);
                    container.appendChild(wrap);
                }
            }

            function renderRatingSummary(status) {
                const avg = Number(activeRating.average) || 0;
                const count = Number(activeRating.count) || 0;
                const scoreEl = document.getElementById('detailRatingScore');
                const countEl = document.getElementById('detailRatingCount');
                const stars = document.getElementById('detailRatingStars');
                const editBtn = document.getElementById('ratingEditBtn');
                if (scoreEl) scoreEl.textContent = avg ? avg.toFixed(1) : '--';
                if (countEl) countEl.textContent = status || (count ? count + ' 人评分' : '暂无评分');
                if (stars) {
                    renderStars(stars, avg);
                    stars.setAttribute('aria-label', avg ? '平均分数 ' + avg.toFixed(1) + ' 分' : '暂无评分');
                }
                if (editBtn) editBtn.querySelector('span').textContent = activeRating.myScore ? '修改评分' : '编辑评分';
            }

            function renderRatingEditor() {
                const editor = document.getElementById('ratingEditor');
                if (!editor || editor.hidden) return;
                const editorStars = document.getElementById('ratingEditorStars');
                const desc = document.getElementById('ratingEditorDesc');
                const submitBtn = document.getElementById('ratingSubmitBtn');
                renderStars(editorStars, pendingRating, function(score) {
                    if (ratingSubmitting) return;
                    pendingRating = score;
                    renderRatingEditor();
                });
                if (desc) desc.textContent = pendingRating ? '已选择 ' + pendingRating + ' 星，可提交或继续修改' : '请选择 1 至 5 星';
                if (submitBtn) {
                    submitBtn.disabled = !pendingRating || ratingSubmitting;
                    submitBtn.textContent = ratingSubmitting ? '正在保存...' : (activeRating.myScore ? '保存修改' : '提交评分');
                }
            }

            window.openRatingEditor = function() {
                if (!activeRatingMod) return;
                const editor = document.getElementById('ratingEditor');
                const msgEl = document.getElementById('detailRatingMsg');
                if (!editor) return;
                if (msgEl) msgEl.textContent = '';
                pendingRating = Number(activeRating.myScore) || 0;
                ratingSubmitting = false;
                editor.hidden = false;
                renderRatingEditor();
            };

            window.closeRatingEditor = function() {
                const editor = document.getElementById('ratingEditor');
                if (editor) editor.hidden = true;
                ratingSubmitting = false;
            };

            function loadRating(modName) {
                const requestId = ++ratingRequestId;
                activeRatingMod = modName;
                activeRating = { average: 0, count: 0, myScore: 0 };
                renderRatingSummary('正在加载评分...');
                fetch('/api/ratings?mod=' + encodeURIComponent(modName), { cache: 'no-store', headers: { 'Accept': 'application/json' } })
                    .then(r => r.ok ? r.json() : Promise.reject(new Error('评分加载失败')))
                    .then(d => {
                        if (requestId !== ratingRequestId || activeRatingMod !== modName) return;
                        activeRating = {
                            average: Number(d.average) || 0,
                            count: Number(d.count) || 0,
                            myScore: Number(d.myScore) || 0
                        };
                        renderRatingSummary();
                    })
                    .catch(() => {
                        if (requestId === ratingRequestId && activeRatingMod === modName) renderRatingSummary('评分暂时无法加载');
                    });
            }

            window.submitRating = function() {
                if (!activeRatingMod || !pendingRating || ratingSubmitting) return;
                ratingSubmitting = true;
                const requestId = ++ratingRequestId;
                renderRatingEditor();
                fetch('/api/ratings', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify({ mod: activeRatingMod, score: pendingRating }),
                    keepalive: true,
                    cache: 'no-store'
                })
                    .then(r => r.ok ? r.json() : Promise.reject(new Error('评分提交失败')))
                    .then(d => {
                        if (requestId !== ratingRequestId) return;
                        if (!d.ok) throw new Error(d.error || '评分提交失败');
                        activeRating = {
                            average: Number(d.average) || 0,
                            count: Number(d.count) || 0,
                            myScore: Number(d.myScore) || pendingRating
                        };
                        renderRatingSummary();
                        closeRatingEditor();
                        const msgEl = document.getElementById('detailRatingMsg');
                        if (msgEl) msgEl.textContent = activeRating.myScore === pendingRating ? '评分已保存，可随时点击编辑修改' : '评分已更新';
                    })
                    .catch((e) => {
                        if (requestId !== ratingRequestId) return;
                        ratingSubmitting = false;
                        renderRatingEditor();
                        const msgEl = document.getElementById('detailRatingMsg');
                        const reason = e && e.message && /[\u4e00-\u9fff]/.test(e.message) ? e.message : '评分提交失败，请稍后重试';
                        if (msgEl) msgEl.textContent = reason;
                    });
            };

            /* ---------- 评论区（Waline + 防刷屏） ---------- */
            // 按需加载评论脚本和样式，不拖慢首屏
            function loadWaline() {
                if (window.Waline && typeof window.Waline.init === 'function') return Promise.resolve(window.Waline);
                if (!walineLoadPromise) {
                    walineLoadPromise = new Promise(function(resolve, reject) {
                        if (!document.querySelector('link[data-waline-css]')) {
                            const link = document.createElement('link');
                            link.rel = 'stylesheet';
                            link.href = 'waline/waline.css';
                            link.setAttribute('data-waline-css', '');
                            document.head.appendChild(link);
                        }
                        if (!document.querySelector('script[data-waline-module]')) {
                            const script = document.createElement('script');
                            script.type = 'module';
                            script.src = 'waline/waline-loader.js';
                            script.setAttribute('data-waline-module', '');
                            document.head.appendChild(script);
                        }
                        let tries = 0;
                        (function waitWaline() {
                            if (window.Waline && typeof window.Waline.init === 'function') return resolve(window.Waline);
                            if (++tries > 80) {
                                walineLoadPromise = null;
                                return reject(new Error('评论组件加载超时'));
                            }
                            setTimeout(waitWaline, 150);
                        })();
                    });
                }
                return walineLoadPromise;
            }

            // 提交前先在本地拦一遍：空内容、太长、链接太多、复读刷屏
            function getCommentGuardError(text) {
                const content = String(text || '').trim();
                if (!content) return '评论内容不能为空';
                if (Array.from(content).length > COMMENT_MAX_LENGTH) return '评论最多 ' + COMMENT_MAX_LENGTH + ' 字';
                if ((content.match(/https?:\/\//gi) || []).length > 2) return '评论里的链接太多了，最多 2 个';
                if (/([\s\S])\1{19,}/.test(content)) return '不要连续刷同一个字哦';
                return '';
            }

            function showCommentLoadingError(message) {
                const box = document.getElementById('waline');
                if (!box) return;
                box.innerHTML = '<div class="comment-load-error">' + escapeHtml(message) + '<button type="button">重试</button></div>';
                const btn = box.querySelector('button');
                if (btn) btn.addEventListener('click', function() {
                    const currentSlug = document.getElementById('modDetailBox').dataset.commentSlug || '';
                    if (currentSlug) initModComments(currentSlug);
                });
            }

            function initModComments(slug) {
                const box = document.getElementById('waline');
                const boxWrap = document.getElementById('modDetailBox');
                if (!box || !boxWrap) return;
                destroyModComments();
                boxWrap.dataset.commentSlug = slug;
                const token = (boxWrap.dataset.commentToken = String(Date.now()) + Math.random().toString(36).slice(2));
                const path = '/mod/' + slug;
                loadWaline().then(function(Waline) {
                    if (boxWrap.dataset.commentToken !== token || !document.getElementById('waline')) return;
                    const loading = document.getElementById('commentLoading');
                    if (loading) loading.textContent = '评论加载中...';
                    try {
                        walineInstance = Waline.init({
                            el: '#waline',
                            serverURL: WALINE_SERVER,
                            path: path,
                            lang: 'zh-CN',
                            reaction: false,
                            pageview: false,
                            dark: 'body.dark-mode',
                            emoji: false,
                            search: false,
                            imageUploader: false,
                            tex: false,
                            login: 'disable',
                            noCopyright: true,
                            noRss: true,
                            meta: ['nick'],
                            requiredMeta: ['nick'],
                            wordLimit: [0, COMMENT_MAX_LENGTH],
                            pageSize: 10,
                            commentSorting: 'latest'
                        });
                        walineReadyPath = path;
                        setTimeout(function() { bindCommentGuards(token); }, 0);
                    } catch (err) {
                        showCommentLoadingError('评论加载失败，请稍后重试');
                    }
                }).catch(function() {
                    if (boxWrap.dataset.commentToken === token) showCommentLoadingError('评论加载失败，请检查网络后重试');
                });
            }

            // 绑定本地提交限制与成功提示
            function bindCommentGuards(token) {
                const box = document.getElementById('waline');
                const boxWrap = document.getElementById('modDetailBox');
                if (!box || !boxWrap || boxWrap.dataset.commentToken !== token) return;
                const loading = document.getElementById('commentLoading');
                if (loading) loading.remove();

                if (box.dataset.guardBound !== '1') {
                    box.dataset.guardBound = '1';
                    box.addEventListener('click', function(event) {
                        const btn = event.target.closest('.wl-btn.primary');
                        if (!btn || btn.disabled) return;
                        const editor = box.querySelector('.wl-editor');
                        const contentError = getCommentGuardError(editor ? editor.value : '');
                        if (contentError) {
                            event.preventDefault();
                            event.stopImmediatePropagation();
                            toast(contentError);
                            return;
                        }
                        let lastAt = 0;
                        try { lastAt = Number(localStorage.getItem(COMMENT_LAST_KEY)) || 0; } catch (e) {}
                        const waitMs = COMMENT_COOLDOWN_MS - (Date.now() - lastAt);
                        if (waitMs > 0) {
                            event.preventDefault();
                            event.stopImmediatePropagation();
                            toast('发得太快啦，' + Math.ceil(waitMs / 1000) + ' 秒后再试');
                            return;
                        }
                        try { localStorage.setItem(COMMENT_LAST_KEY, String(Date.now())); } catch (e) {}
                        commentSubmitPending = true;
                        toast('评论发送中...');
                        setTimeout(function() { commentSubmitPending = false; }, 8000);
                    }, true);
                }

                let prevCount = box.querySelectorAll('.wl-card-item').length;
                walineObserver = new MutationObserver(function() {
                    const cards = box.querySelectorAll('.wl-card-item');
                    if (cards.length > prevCount) {
                        prevCount = cards.length;
                        if (commentSubmitPending) {
                            commentSubmitPending = false;
                            toast('评论发布成功');
                        }
                    } else if (cards.length < prevCount) {
                        prevCount = cards.length;
                    }
                });
                walineObserver.observe(box, { childList: true, subtree: true });
            }

            function destroyModComments() {
                if (walineObserver) {
                    try { walineObserver.disconnect(); } catch (e) {}
                    walineObserver = null;
                }
                if (walineInstance) {
                    try { walineInstance.destroy && walineInstance.destroy(); } catch (e) {}
                    walineInstance = null;
                }
                walineReadyPath = '';
                commentSubmitPending = false;
                const boxWrap = document.getElementById('modDetailBox');
                if (boxWrap) delete boxWrap.dataset.commentToken;
            }

            /* ---------- 轻提示 ---------- */
            function toast(msg) {
                let t = document.getElementById('sfsToast');
                if (!t) {
                    t = document.createElement('div');
                    t.id = 'sfsToast';
                    t.setAttribute('role', 'status');
                    document.body.appendChild(t);
                }
                t.textContent = msg;
                t.style.opacity = '1';
                clearTimeout(t._timer);
                t._timer = setTimeout(function() { t.style.opacity = '0'; }, 2200);
            }
            window.sfsToast = toast;

            /* ---------- 图片查看器 ---------- */
            window.openImgViewer = function(fileIdx, imgIdx) {
                const file = files[fileIdx];
                if (!file) return;
                const validImages = getValidImages(file);
                if (!validImages.length) return;
                viewerImages = validImages;
                viewerIndex = Math.max(0, Math.min(imgIdx || 0, validImages.length - 1));
                updateImgViewer();
                document.getElementById('imgViewerOverlay').classList.add('active');
                document.body.classList.add('modal-open');
            };

            function updateImgViewer() {
                if (viewerImages.length === 0) {
                    closeImgViewer();
                    return;
                }
                const image = document.getElementById('imgViewerImg');
                const original = viewerImages[viewerIndex];
                image.onerror = function() {
                    image.onerror = null;
                    const local = cardCover(original);
                    if (local !== original) image.src = local;
                };
                image.src = original;
                document.querySelectorAll('.img-viewer-nav, .img-viewer-counter').forEach(el => {
                    el.hidden = viewerImages.length < 2;
                });
                document.getElementById('imgViewerCounter').textContent = `${viewerIndex + 1} / ${viewerImages.length}`;
            }

            window.changeImg = function(dir) {
                if (viewerImages.length === 0) return;
                viewerIndex = (viewerIndex + dir + viewerImages.length) % viewerImages.length;
                updateImgViewer();
            };

            window.closeImgViewer = function() {
                document.getElementById('imgViewerOverlay').classList.remove('active');
                checkAndRemoveModalOpen();
            };

            /* ---------- 赞助 ---------- */
            const SPONSOR_CACHE_KEY = 'sfs_sponsor_cache';
            const sponsorImageList = [
                "/sponsor-qr-v2.png"
            ];
            // 网络挂了也要能打开赞助窗口，用这份兜底内容
            const FALLBACK_SPONSOR = {
                headline: '如果这里帮到了你',
                intro: '站里的模组都是业余时间挑、翻、打包的，全部免费提供。觉得这里省了时间，可以扫码支持一下，金额随意。',
                links: [],
                qrcodes: [{ label: '微信扫码 · 金额自填', img: sponsorImageList[0] }],
                wall: [],
                wallEmptyText: '赞助名单暂未加载，感谢大家的支持。',
                note: '目前仅支持微信扫码。赞助完全自愿，不影响任何下载与更新。'
            };
            let sponsorData = null;

            // 统计点击次数，用来看赞助入口到底有没有人点（失败也不影响页面）
            function sendEvent(name) {
                try {
                    const payload = JSON.stringify({ name: name });
                    if (navigator.sendBeacon) {
                        navigator.sendBeacon('/api/event', new Blob([payload], { type: 'application/json' }));
                        return;
                    }
                    fetch('/api/event', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: payload,
                        keepalive: true
                    }).catch(function () {});
                } catch (e) {}
            }

            function renderSponsor() {
                const box = document.getElementById('sponsorBody');
                if (!box) return;
                const cfg = sponsorData || FALLBACK_SPONSOR;
                const goal = cfg.goal || {};
                const target = Number(goal.target) || 0;
                const current = Number(goal.current) || 0;
                const percent = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
                const links = (Array.isArray(cfg.links) ? cfg.links : []).filter(l => l && l.url);
                const qrs = Array.isArray(cfg.qrcodes) ? cfg.qrcodes : [];
                const wall = sponsorNames(cfg);

                box.innerHTML = `
                    <div class="sponsor-head">
                        <svg class="sponsor-heart" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
                        <div class="sponsor-title" id="sponsorTitle">${escapeHtml(cfg.headline)}</div>
                        <p class="sponsor-intro">${escapeHtml(cfg.intro)}</p>
                    </div>
                    ${target > 0 ? `
                    <div class="sponsor-goal">
                        <div class="sponsor-goal-top">
                            <span>${escapeHtml(goal.label || '本月目标')}</span>
                            <span class="sponsor-goal-num">¥${current} / ¥${target}</span>
                        </div>
                        <div class="sponsor-goal-bar"><div class="sponsor-goal-fill" style="width:${percent}%"></div></div>
                    </div>` : ''}
                    ${links.length ? `<div class="sponsor-actions">${links.map(l => `
                        <a class="sponsor-btn ${l.primary ? 'primary' : ''}" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer" data-sponsor-link>${escapeHtml(l.label)}</a>`).join('')}</div>` : ''}
                    ${qrs.length ? `<div class="sponsor-qrs">${qrs.map(q => `
                        <div class="sponsor-qr">
                            <img src="${escapeHtml(q.img)}" alt="${escapeHtml(q.label || '赞助码')}" loading="lazy" decoding="async" data-qr="${escapeHtml(q.img)}" role="button" tabindex="0" aria-label="放大赞助码">
                            <span>${escapeHtml(q.label || '')}</span>
                        </div>`).join('')}</div>` : ''}
                    <div class="sponsor-wall">
                        <div class="sponsor-wall-title">赞助名单（不分先后）</div>
                        ${wall.length
                            ? `<div class="sponsor-wall-list">${wall.map(name => '<span class="sponsor-wall-item">' + escapeHtml(name) + '</span>').join('')}</div>`
                            : `<div class="sponsor-wall-empty">${escapeHtml(cfg.wallEmptyText || '')}</div>`}
                    </div>
                    <p class="sponsor-note">${escapeHtml(cfg.note || '')}</p>
                `;

                box.querySelectorAll('[data-sponsor-link]').forEach(el => {
                    el.addEventListener('click', function () { sendEvent('sponsor_click'); });
                });
                box.querySelectorAll('[data-qr]').forEach(el => {
                    el.style.cursor = 'zoom-in';
                    el.addEventListener('click', function () {
                        sendEvent('sponsor_qr');
                        try { window.open(el.getAttribute('data-qr'), '_blank', 'noopener'); } catch (e) {}
                    });
                });
            }

            // 两处名单共用同一份纯文本，不按时间或金额排序。
            function sponsorNames(cfg) {
                const wall = Array.isArray(cfg.wall) ? cfg.wall : [];
                const names = wall.filter(w => w && !w.anonymous && w.name).map(w => String(w.name));
                const count = wall.filter(w => w && w.anonymous).length;
                if (count) names.push('匿名赞助者' + (count > 1 ? ' × ' + count : ''));
                return names;
            }

            function loadSponsor() {
                try {
                    const cached = JSON.parse(localStorage.getItem(SPONSOR_CACHE_KEY));
                    if (cached && Array.isArray(cached.wall)) {
                        document.getElementById('sponsorFloatBtn').hidden = cached.enabled === false;
                        sponsorData = cached;
                        renderSponsorWall(cached);
                    }
                } catch (e) {}
                fetch('data/sponsor.json?v=20261215-1', { cache: 'no-cache' })
                    .then(r => r.ok ? r.json() : null)
                    .then(data => {
                        if (!data) throw new Error();
                        // 赞助名单和赞助开关无关，先渲染
                        renderSponsorWall(data);
                        document.getElementById('sponsorFloatBtn').hidden = data.enabled === false;
                        if (data.enabled === false) closeSponsorModal();
                        sponsorData = data;
                        try { localStorage.setItem(SPONSOR_CACHE_KEY, JSON.stringify(data)); } catch (e) {}
                        // 窗口开着就顺手刷新一下内容
                        if (document.getElementById('sponsorModalOverlay').classList.contains('active')) renderSponsor();
                    })
                    .catch(() => { if (!sponsorData) renderSponsorWall(FALLBACK_SPONSOR); });
            }

            function renderSponsorWall(cfg) {
                const box = document.getElementById('sponsorWallList');
                const list = sponsorNames(cfg);
                box.innerHTML = list.length ? list.map(name =>
                    '<div class="sponsor-wall-card" role="listitem">'
                    + '<span class="sponsor-wall-avatar" aria-hidden="true">' + escapeHtml(Array.from(name)[0]) + '</span>'
                    + '<span class="sponsor-wall-name">' + escapeHtml(name) + '</span></div>'
                ).join('') : '<div class="sponsor-wall-empty">' + escapeHtml(cfg.wallEmptyText) + '</div>';
            }

            function openSponsorModal() {
                renderSponsor();
                document.querySelector('.sponsor-modal-box').scrollTop = 0;
                document.getElementById('sponsorModalOverlay').classList.add('active');
                document.body.classList.add('modal-open');
                sendEvent('sponsor_open');
            }

            function closeSponsorModal() {
                document.getElementById('sponsorModalOverlay').classList.remove('active');
                checkAndRemoveModalOpen();
            }

            document.getElementById('sponsorFloatBtn').addEventListener('click', openSponsorModal);
            window.closeSponsorModal = closeSponsorModal;
            loadSponsor();

            /* ---------- 交流区（发帖、引用模组卡片、站主/管理员） ---------- */
            const FORUM_NICK_KEY = 'sfs_forum_nick';
            const FORUM_LAST_KEY = 'sfs_forum_last_at';
            const FORUM_REPLY_LAST_KEY = 'sfs_forum_reply_last_at';
            let forumInitialized = false;
            let forumRequest = null;
            let forumPublishing = false;
            let forumReplyBusy = false;
            let forumReplyTarget = null;
            let forumSort = 'latest';
            try { if (localStorage.getItem('sfs_forum_sort') === 'active') forumSort = 'active'; } catch (e) {}
            let forumLikeBusy = false;
            const forumDrafts = new Map();
            let forumView = readForumView();
            let forumSelectedRef = '';
            let forumPickerQuery = '';
            let forumRoles = [];
            let forumInvite = null;
            let forumState = {
                posts: [],
                pagination: {},
                me: { role: 'user', roleLabel: '游客', nick: '' },
                notice: '',
                hasOwner: false
            };

            function forumIsStaff() {
                return forumState.me.role === 'owner' || forumState.me.role === 'admin';
            }

            function forumFormatTime(value) {
                if (!value) return '';
                const date = new Date(String(value).replace(' ', 'T') + (String(value).includes('Z') ? '' : 'Z'));
                if (isNaN(date.getTime())) return String(value);
                const diff = Date.now() - date.getTime();
                if (diff < 60000) return '刚刚';
                if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
                if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
                if (diff < 7 * 86400000) return Math.floor(diff / 86400000) + ' 天前';
                return (date.getMonth() + 1) + '-' + date.getDate() + ' ' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
            }

            async function forumApi(action, payload) {
                const response = await fetch('/api/forum', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify(Object.assign({ action: action }, payload || {})),
                    cache: 'no-store',
                    credentials: 'same-origin'
                });
                let data = {};
                try { data = await response.json(); } catch (e) {}
                if (!response.ok || data.error) throw new Error(data.error || '操作失败，请稍后再试');
                return data;
            }

            function readForumView() {
                const params = new URLSearchParams(location.search);
                function number(key, fallback) {
                    const value = Number(params.get(key));
                    return Number.isSafeInteger(value) && value > 0 ? value : fallback;
                }
                const scope = params.get('scope');
                return {
                    q: (params.get('fq') || '').trim().slice(0, 60),
                    scope: ['mine', 'joined', 'unanswered'].includes(scope) ? scope : 'all',
                    page: number('fp', 1), post: number('post', 0),
                    reply: number('reply', 0), replyPage: number('rp', 1)
                };
            }

            function clearForumParams(url) {
                for (const key of ['fq', 'scope', 'fp', 'post', 'reply', 'rp']) url.searchParams.delete(key);
            }

            function saveForumView(push) {
                if (main.dataset.page !== 'forum') return;
                const url = new URL(location.href);
                clearForumParams(url);
                const view = forumView;
                if (view.q) url.searchParams.set('fq', view.q);
                if (view.scope !== 'all') url.searchParams.set('scope', view.scope);
                if (view.page > 1) url.searchParams.set('fp', view.page);
                if (view.post) {
                    url.searchParams.set('post', view.post);
                    if (view.reply) url.searchParams.set('reply', view.reply);
                    else if (view.replyPage > 1) url.searchParams.set('rp', view.replyPage);
                }
                url.hash = 'forum';
                try {
                    if (push && url.href !== location.href) history.pushState(null, '', url);
                    else history.replaceState(null, '', url);
                } catch (e) {}
            }

            function changeForumView(changes, push = false, scroll = true) {
                Object.assign(forumView, { reply: 0, replyPage: 1 }, changes);
                saveForumView(push);
                return loadForum(scroll);
            }

            async function loadForum(scroll = false) {
                if (forumRequest) forumRequest.abort();
                const request = new AbortController();
                forumRequest = request;
                const view = forumView;
                const params = view.post ? new URLSearchParams({ post: view.post, reply: view.reply, replyPage: view.replyPage })
                    : new URLSearchParams({ page: view.page, sort: forumSort, scope: view.scope, q: view.q });
                const board = document.getElementById('forumBoard');
                const error = document.getElementById('forumError');
                board.setAttribute('aria-busy', 'true');
                error.hidden = true;
                document.getElementById('forumStats').textContent = '正在加载…';
                document.getElementById('forumBack').hidden = !view.post;
                document.getElementById('forumFind').hidden = Boolean(view.post);
                document.getElementById('forumSortTabs').hidden = Boolean(view.post);
                document.querySelector('#forumPage .forum-composer').hidden = Boolean(view.post);
                try {
                    const response = await fetch('/api/forum?' + params, { signal: request.signal, cache: 'no-store', credentials: 'same-origin', headers: { 'Accept': 'application/json' } });
                    const data = await response.json();
                    if (forumRequest !== request) return;
                    if (!response.ok || data.error) throw new Error(data.error || '加载失败');
                    if (forumState.me.username && forumState.me.username !== data.me.username) {
                        forumDrafts.clear();
                        forumReplyTarget = null;
                        document.getElementById('forumContent').value = '';
                        document.getElementById('forumNick').value = '';
                        forumSelectedRef = '';
                        renderForumRefPreview();
                    }
                    forumState = {
                        posts: Array.isArray(data.posts) ? data.posts : [],
                        pagination: data.pagination || {},
                        me: data.me || { role: 'user', roleLabel: '游客', nick: '', avatar: '', loggedIn: false, username: '', accountNick: '' },
                        notice: data.notice || '',
                        hasOwner: Boolean(data.hasOwner)
                    };
                    if (view.post) view.replyPage = forumState.pagination.replyPage || 1;
                    else view.page = forumState.pagination.page || 1;
                    saveForumView(false);
                    renderForum();
                    if (scroll && main.dataset.page === 'forum') focusForumBoard();
                } catch (e) {
                    if (request.signal.aborted) return;
                    document.getElementById('forumStats').textContent = '';
                    error.querySelector('span').textContent = '交流区暂时加载失败，请稍后重试。';
                    error.hidden = false;
                    document.getElementById('forumList').replaceChildren();
                    document.getElementById('forumEmpty').hidden = true;
                    document.getElementById('forumPager').hidden = true;
                } finally {
                    if (forumRequest === request) {
                        forumRequest = null;
                        board.setAttribute('aria-busy', 'false');
                    }
                }
            }

            function findModIndexBySlug(slug) {
                return files.findIndex(file => toSlug(file.name) === slug);
            }

            // 把引用的模组渲染成一张小卡片
            function forumModCardHtml(slug, preview) {
                const index = findModIndexBySlug(slug);
                if (index < 0) {
                    return '<div class="forum-mod-card is-missing"><span class="forum-mod-info"><strong>引用的模组已下架</strong></span></div>';
                }
                const file = files[index];
                const images = getValidImages(file);
                const thumb = images[0]
                    ? '<img src="' + escapeHtml(cardCover(images[0])) + '" alt="" loading="lazy" class="lazy-img" onload="handleImgLoad(this)" onerror="handleImgError(this)">'
                    : svgIcon('box');
                const desc = (file.desc || '暂无描述').slice(0, 46);
                const tag = preview ? 'div' : 'button';
                const attrs = preview ? '' : ' type="button" data-forum-mod="' + escapeHtml(slug) + '" title="查看模组详情"';
                return '<' + tag + ' class="forum-mod-card"' + attrs + '>' +
                    '<span class="forum-mod-thumb">' + thumb + '</span>' +
                    '<span class="forum-mod-info"><strong>' + escapeHtml(file.name || '未命名模组') + '</strong>' +
                    '<small>' + escapeHtml(file.author || 'A Future star') + ' · ' + escapeHtml(file.version || 'v1.0') + '</small>' +
                    '<em>' + escapeHtml(desc) + '</em></span>' +
                    (preview ? '' : '<span class="forum-mod-arrow">查看 ↗</span>') +
                    '</' + tag + '>';
            }

            function renderForumRefPreview() {
                const box = document.getElementById('forumRefPreview');
                if (!box) return;
                if (!forumSelectedRef) {
                    box.hidden = true;
                    box.innerHTML = '';
                    return;
                }
                box.hidden = false;
                box.innerHTML = '<span class="forum-ref-label">将引用：</span>' + forumModCardHtml(forumSelectedRef, true) +
                    '<button type="button" class="forum-ref-remove" id="forumRefRemove" aria-label="取消引用">×</button>';
                const remove = document.getElementById('forumRefRemove');
                if (remove) remove.addEventListener('click', function() {
                    forumSelectedRef = '';
                    renderForumRefPreview();
                });
            }

            function forumBadgesHtml(role, flags) {
                const badges = [];
                if (role === 'owner') badges.push('<span class="forum-badge owner">站主</span>');
                else if (role === 'admin') badges.push('<span class="forum-badge admin">管理员</span>');
                if (flags && flags.op) badges.push('<span class="forum-badge op">楼主</span>');
                if (flags && flags.pinned) badges.push('<span class="forum-badge pin">置顶</span>');
                if (flags && flags.mine) badges.push('<span class="forum-badge me">我</span>');
                return badges.join('');
            }

            function forumAvatarTone(nick) {
                let hash = 0;
                const text = String(nick || '');
                for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
                return Math.abs(hash) % 6;
            }

            function forumAvatarInner(avatar, nick) {
                if (avatar && /^data:image\/(png|jpeg|webp);base64,/.test(avatar)) {
                    return '<img class="forum-avatar-img" src="' + escapeHtml(avatar) + '" alt="">';
                }
                return escapeHtml(Array.from(String(nick || '客'))[0] || '客');
            }

            function forumAvatarHtml(avatar, nick, role, extraClass) {
                const roleName = role === 'owner' || role === 'admin' ? role : 'user';
                const tone = roleName === 'user' ? ' tone-' + forumAvatarTone(nick) : '';
                return '<span class="forum-avatar' + (extraClass ? ' ' + extraClass : '') + ' role-' + roleName + tone + '" aria-hidden="true">' + forumAvatarInner(avatar, nick) + '</span>';
            }

            const FORUM_LIKE_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10v10H4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3zm0 0l4.2-6.3A1.6 1.6 0 0 1 14 4.7V9h4.3a1.8 1.8 0 0 1 1.8 2.1l-1.2 6.4A2 2 0 0 1 17 19H7"/></svg>';
            const FORUM_SHARE_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>';

            const FORUM_EMOJI_SETS = {
                common: {
                    label: '常用',
                    items: ['👍', '❤️', '😂', '🤣', '😄', '😁', '😊', '😍', '🥳', '😎', '🤔', '🙏', '🔥', '✨', '🎉', '💯', '👏', '😭', '😅', '🤝', '👌', '💪', '🎮', '🚀']
                },
                faces: {
                    label: '表情',
                    items: ['😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🤐', '😐', '😑', '😶', '😏', '😒', '🙄', '😬', '😮', '😴', '🤤', '😪', '😵', '🥴', '🤢', '🤮', '🤧', '😷', '🥳', '🥺', '😎', '🤓', '🧐', '😕', '😟', '😢', '😭', '😤', '😠', '😡', '🤯', '😳', '🥵', '🥶', '😱']
                },
                hands: {
                    label: '手势',
                    items: ['👍', '👎', '👌', '✌️', '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '👇', '☝️', '✋', '🤚', '🖐️', '🖖', '👋', '🤝', '🙏', '💪', '👏', '🙌', '👐', '🤲', '✍️', '💅']
                },
                animals: {
                    label: '动物',
                    items: ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐮', '🐷', '🐸', '🐵', '🐔', '🐧', '🐦', '🦄', '🐝', '🦋', '🐢', '🐬', '🐳', '🌸', '🌼', '🌻', '🍀', '🌈', '⭐', '🌙', '☀️', '⚡', '❄️']
                },
                things: {
                    label: '物品',
                    items: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💔', '💯', '✨', '🎉', '🎊', '🎁', '🏆', '🥇', '🎯', '🎮', '🕹️', '🚀', '💡', '📌', '✅', '❌', '❗', '❓', '💬', '🔔', '⚙️', '📷', '🍕', '🍔', '🍟', '🍻', '☕']
                }
            };

            function forumIsStickerContent(text) {
                const value = String(text || '').trim();
                if (!value || value.length > 24) return false;
                try {
                    if (!/\p{Extended_Pictographic}/u.test(value)) return false;
                    return /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\uFE0F|\u200D|\s)+$/u.test(value);
                } catch (e) {
                    return false;
                }
            }

            function renderForumEmojiPanel(panel) {
                if (!panel) return;
                const keys = Object.keys(FORUM_EMOJI_SETS);
                const cat = panel.dataset.cat && FORUM_EMOJI_SETS[panel.dataset.cat] ? panel.dataset.cat : 'common';
                panel.dataset.cat = cat;
                if (!panel.dataset.built) {
                    panel.innerHTML = '<div class="forum-emoji-tabs">' + keys.map(function(key) {
                        return '<button type="button" class="forum-emoji-tab" data-emoji-cat="' + key + '">' + FORUM_EMOJI_SETS[key].label + '</button>';
                    }).join('') + '</div>' +
                    '<div class="forum-emoji-grid"></div>' +
                    '<div class="forum-emoji-hint">点一下插入光标位置；只发表情时会自动放大成贴图</div>';
                    panel.dataset.built = '1';
                }
                panel.querySelectorAll('.forum-emoji-tab').forEach(function(tab) {
                    tab.classList.toggle('active', tab.dataset.emojiCat === cat);
                });
                const grid = panel.querySelector('.forum-emoji-grid');
                grid.innerHTML = FORUM_EMOJI_SETS[cat].items.map(function(emoji) {
                    return '<button type="button" class="forum-emoji-item" data-emoji="' + escapeHtml(emoji) + '" aria-label="插入表情">' + emoji + '</button>';
                }).join('');
            }

            function insertForumEmoji(textarea, emoji) {
                if (!textarea) return;
                const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : textarea.value.length;
                const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : textarea.value.length;
                const nextValue = textarea.value.slice(0, start) + emoji + textarea.value.slice(end);
                const max = textarea.maxLength > 0 ? textarea.maxLength : 500;
                if (Array.from(nextValue).length > max) { toast('内容最多 ' + max + ' 字'); return; }
                textarea.value = nextValue;
                const pos = start + emoji.length;
                try { textarea.setSelectionRange(pos, pos); } catch (e) {}
                textarea.focus();
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
            }

            function closeForumEmojiPanels(except) {
                document.querySelectorAll('#forumPage .forum-emoji-panel').forEach(function(panel) {
                    if (panel !== except) panel.hidden = true;
                });
                document.querySelectorAll('#forumPage [data-emoji-toggle]').forEach(function(btn) {
                    const ownComposer = btn.closest('.forum-composer, .forum-reply-composer');
                    const ownPanel = ownComposer ? ownComposer.querySelector('.forum-emoji-panel') : null;
                    btn.setAttribute('aria-expanded', ownPanel && !ownPanel.hidden ? 'true' : 'false');
                });
            }

            function forumDisplayNick() {
                if (forumState.me.loggedIn && forumState.me.accountNick) return forumState.me.accountNick;
                let nick = forumState.me.nick || '';
                if (!nick) { try { nick = localStorage.getItem(FORUM_NICK_KEY) || ''; } catch (e) {} }
                return nick || '访客';
            }

            function updateForumAvatarPreviews() {
                const meAvatar = forumState.me.avatar || '';
                const meNick = forumDisplayNick();
                const mini = document.getElementById('forumMeAvatar');
                if (mini) {
                    const roleName = forumState.me.role === 'owner' || forumState.me.role === 'admin' ? forumState.me.role : 'user';
                    mini.className = 'forum-avatar forum-avatar-mini role-' + roleName + (roleName === 'user' ? ' tone-' + forumAvatarTone(meNick) : '');
                    mini.innerHTML = forumAvatarInner(meAvatar, meNick);
                }
                const preview = document.getElementById('forumAvatarPreview');
                if (preview) {
                    const shown = typeof forumAvatarDraft === 'string' ? forumAvatarDraft : meAvatar;
                    preview.innerHTML = forumAvatarInner(shown, meNick);
                }
            }

            function updateForumSortTabs() {
                document.querySelectorAll('#forumSortTabs [data-forum-sort]').forEach(function(tab) {
                    const active = tab.dataset.forumSort === forumSort;
                    tab.classList.toggle('active', active);
                    tab.setAttribute('aria-pressed', active ? 'true' : 'false');
                });
            }

            function renderForumReplyComposer(post) {
                const target = forumReplyTarget || {};
                const draft = forumDrafts.get(post.id + ':' + (target.replyToId || 0)) || '';
                let nick = '';
                try { nick = localStorage.getItem(FORUM_NICK_KEY) || ''; } catch (e) {}
                if (forumState.me.loggedIn) nick = forumState.me.accountNick || '';
                else if (forumState.me.nick) nick = forumState.me.nick;
                const nickExtra = forumState.me.loggedIn ? ' readonly title="已登录账号，昵称请在「账号」里修改"' : '';
                const max = forumState.me.role === 'user' ? 300 : 500;
                const hint = target.replyToNick ? '回复 @' + escapeHtml(target.replyToNick) : '回复这条帖子';
                return '<div class="forum-reply-composer" data-reply-box="' + post.id + '">' +
                    '<div class="forum-reply-composer-head"><span>' + hint + '</span>' +
                        '<span class="forum-reply-head-actions">' +
                            '<button type="button" class="forum-reply-act forum-emoji-toggle" data-emoji-toggle="reply" aria-expanded="false">表情</button>' +
                            '<button type="button" class="forum-reply-cancel" data-forum-reply-cancel>取消</button>' +
                        '</span>' +
                    '</div>' +
                    '<label class="forum-nick-field forum-reply-nickfield"><span>昵称</span>' +
                        '<input type="text" class="forum-reply-nick" maxlength="16" placeholder="怎么称呼你" value="' + escapeHtml(nick) + '" autocomplete="nickname"' + nickExtra + '>' +
                    '</label>' +
                    '<textarea class="forum-editor forum-reply-editor" maxlength="' + max + '" rows="2" aria-label="回复内容" placeholder="写下你的回复…（友善发言，链接不超过 2 个）">' + escapeHtml(draft) + '</textarea>' +
                    '<div class="forum-emoji-panel" data-emoji-panel="reply" hidden></div>' +
                    '<div class="forum-composer-foot">' +
                        '<span class="forum-counter forum-reply-counter">' + Array.from(draft).length + ' / ' + max + '</span>' +
                        '<button type="button" class="forum-submit-btn forum-reply-submit" data-forum-reply-submit="' + post.id + '">发送回复</button>' +
                    '</div>' +
                '</div>';
            }

            function renderForumNavigation() {
                const paging = forumState.pagination;
                const thread = Boolean(forumView.post);
                const filtered = forumView.q || forumView.scope !== 'all';
                const current = thread ? paging.replyPage : paging.page;
                const pages = thread ? paging.replyPages : paging.pages;
                const search = document.getElementById('forumSearch');
                if (document.activeElement !== search) search.value = forumView.q;
                document.getElementById('forumScope').value = forumView.scope;
                document.getElementById('forumReset').hidden = thread || !filtered;
                document.getElementById('forumStats').textContent = thread
                    ? (paging.topics ? '帖子 #' + forumView.post + ' · ' + paging.replies + ' 条回复' : '帖子已失效')
                    : (filtered ? '找到 ' : '共 ') + paging.topics + ' 个主题 · ' + paging.replies + ' 条回复';
                const empty = document.getElementById('forumEmpty');
                empty.hidden = forumState.posts.length > 0;
                if (!empty.hidden) {
                    empty.textContent = thread ? '该帖子不存在或已被删除。' : filtered
                        ? '没有找到相关主题，试试其他关键词或清除筛选。' : '还没有帖子，来发第一条吧。';
                }
                document.getElementById('forumPager').hidden = !(pages > 1);
                document.getElementById('forumPageNumber').textContent = (current || 1) + ' / ' + (pages || 1);
                const prev = document.getElementById('forumPrev');
                const next = document.getElementById('forumNext');
                prev.disabled = current <= 1;
                next.disabled = current >= pages;
                prev.textContent = thread ? '较新回复' : '上一页';
                next.textContent = thread ? '较早回复' : '下一页';
            }

            function renderForumPosts(animate = false) {
                const list = document.getElementById('forumList');
                if (!list) return;
                list.classList.toggle('forum-enter', animate);
                list.innerHTML = forumState.posts.map(function(post) {
                    const replies = Array.isArray(post.replies) ? post.replies : [];
                    const total = post.replyCount ?? replies.length;
                    const actions = [];
                    // 任何访客都可以回复帖子
                    actions.push('<button type="button" class="forum-post-act" data-forum-reply="' + post.id + '">回复</button>');
                    if (post.canPin) {
                        actions.push('<button type="button" class="forum-post-act" data-forum-pin="' + post.id + '" data-pinned="' + (post.pinned ? '1' : '0') + '">' + (post.pinned ? '取消置顶' : '置顶') + '</button>');
                    }
                    // 管理员看不到站主帖的删除按钮，后端也会再拦一次
                    if (post.canDelete) {
                        actions.push('<button type="button" class="forum-post-act danger" data-forum-delete="' + post.id + '">删除</button>');
                    }
                    const repliesHtml = replies.length ? '<div class="forum-replies">' + replies.map(function(reply, replyIndex) {
                        let quote = '';
                        if (reply.quote) {
                            const chars = Array.from(reply.quote);
                            quote = '<div class="forum-reply-quote">' + escapeHtml(chars.slice(0, 80).join('')) + (chars.length > 80 ? '…' : '') + '</div>';
                        } else if (reply.replyToNick) {
                            quote = '<div class="forum-reply-quote">原回复已删除</div>';
                        }
                        return '<div class="forum-reply' + (reply.role === 'owner' ? ' is-owner' : '') + '" data-reply-id="' + reply.id + '">' +
                            '<div class="forum-reply-head">' +
                                forumAvatarHtml(reply.avatar, reply.nick, reply.role, 'forum-reply-avatar') +
                                '<span class="forum-reply-name">' + escapeHtml(reply.nick || '匿名') + forumBadgesHtml(reply.role, { op: reply.isOp, mine: reply.mine }) + '</span>' +
                                '<span class="forum-reply-floor" title="回复楼层">#' + (reply.floor || replyIndex + 1) + '</span>' +
                                (reply.replyToNick ? '<span class="forum-reply-to">回复 @' + escapeHtml(reply.replyToNick) + '</span>' : '') +
                                '<time class="forum-reply-time" title="' + escapeHtml(String(reply.createdAt || '')) + '">' + escapeHtml(forumFormatTime(reply.createdAt)) + '</time>' +
                            '</div>' +
                            quote +
                            '<div class="forum-reply-text' + (forumIsStickerContent(reply.content) ? ' is-sticker' : '') + '">' + escapeHtml(reply.content || '') + '</div>' +
                            '<div class="forum-reply-actions">' +
                                '<button type="button" class="forum-reply-act forum-like-act' + (reply.liked ? ' is-liked' : '') + '" data-forum-like="reply:' + reply.id + '" aria-pressed="' + (reply.liked ? 'true' : 'false') + '">赞' + (Number(reply.likeCount) ? ' ' + Number(reply.likeCount) : '') + '</button>' +
                                '<button type="button" class="forum-reply-act" data-forum-reply-to="' + reply.id + '" data-forum-reply-post="' + post.id + '" data-forum-reply-nick="' + escapeHtml(reply.nick || '匿名') + '">回复</button>' +
                                (reply.replyToId ? '<button type="button" class="forum-reply-act" data-scroll-reply="' + reply.replyToId + '" data-scroll-post="' + post.id + '">查看被回复</button>' : '') +
                                (reply.canDelete ? '<button type="button" class="forum-reply-act danger" data-forum-reply-delete="' + reply.id + '">删除</button>' : '') +
                            '</div>' +
                        '</div>';
                    }).join('') + '</div>' : '';
                    const replying = forumReplyTarget && Number(forumReplyTarget.postId) === Number(post.id);
                    return '<article class="forum-post' + (post.pinned ? ' is-pinned' : '') + (post.role === 'owner' ? ' is-owner' : '') + '" data-post-id="' + post.id + '">' +
                        '<header class="forum-post-head">' +
                            forumAvatarHtml(post.avatar, post.nick, post.role) +
                            '<div class="forum-post-meta">' +
                                '<div class="forum-post-name"><span class="forum-floor" title="帖子编号">#' + post.id + '</span>' + escapeHtml(post.nick || '匿名') + forumBadgesHtml(post.role, { pinned: post.pinned, mine: post.mine }) + '</div>' +
                                '<time class="forum-post-time" title="' + escapeHtml(String(post.createdAt || '')) + '">' + escapeHtml(forumFormatTime(post.createdAt)) + '</time>' +
                            '</div>' +
                            (actions.length ? '<div class="forum-post-actions">' + actions.join('') + '</div>' : '') +
                        '</header>' +
                        '<div class="forum-post-text' + (forumIsStickerContent(post.content) ? ' is-sticker' : '') + '">' + escapeHtml(post.content || '') + '</div>' +
                        (post.modRef ? '<div class="forum-post-ref">' + forumModCardHtml(post.modRef, false) + '</div>' : '') +
                        '<div class="forum-post-foot">' +
                            '<button type="button" class="forum-like-btn' + (post.liked ? ' is-liked' : '') + '" data-forum-like="post:' + post.id + '" aria-pressed="' + (post.liked ? 'true' : 'false') + '">' + FORUM_LIKE_ICON + '<span>赞</span><b>' + (Number(post.likeCount) || 0) + '</b></button>' +
                            '<button type="button" class="forum-share-btn" data-forum-share="' + post.id + '">' + FORUM_SHARE_ICON + '<span>分享</span></button>' +
                            (!forumView.post ? '<button type="button" class="forum-thread-link" data-thread="' + post.id + '" data-match="' + (post.matchReplyId || 0) + '">' +
                                (post.matchReplyId ? '定位匹配的回复' : total ? '查看全部 ' + total + ' 条回复' : '查看主题') + ' →</button>' : '') +
                        '</div>' +
                        repliesHtml +
                        (replying ? renderForumReplyComposer(post) : '') +
                    '</article>';
                }).join('');
            }

            function renderForumRole() {
                const badge = document.getElementById('forumRoleBadge');
                const manageBtn = document.getElementById('forumManageBtn');
                const nickInput = document.getElementById('forumNick');
                const content = document.getElementById('forumContent');
                const role = forumState.me.role;
                if (badge) {
                    if (role === 'owner' || role === 'admin') {
                        badge.hidden = false;
                        badge.className = 'forum-role-badge role-' + role;
                        badge.textContent = role === 'owner' ? '站主' : '管理员';
                    } else {
                        badge.hidden = true;
                        badge.textContent = '';
                    }
                }
                if (manageBtn) {
                    manageBtn.textContent = role === 'owner' ? '站主设置' : role === 'admin' ? '管理设置' : (forumState.hasOwner ? '站主登录 / 管理员验证' : '站主设置');
                }
                const accountBtn = document.getElementById('forumAccountBtn');
                if (accountBtn) {
                    accountBtn.textContent = forumState.me.loggedIn
                        ? '账号 · ' + (forumState.me.accountNick || forumState.me.username || '')
                        : '登录 / 注册';
                }
                if (nickInput) {
                    if (forumState.me.loggedIn) {
                        nickInput.value = forumState.me.accountNick || '';
                        nickInput.readOnly = true;
                        nickInput.title = '已登录账号，昵称请在「账号」里修改';
                    } else {
                        nickInput.readOnly = false;
                        nickInput.title = '';
                        if ((role === 'owner' || role === 'admin') && forumState.me.nick) nickInput.value = forumState.me.nick;
                        else { try { nickInput.value = localStorage.getItem(FORUM_NICK_KEY) || nickInput.value; } catch (e) {} }
                    }
                }
                if (content) content.maxLength = role === 'user' ? 300 : 500;
                const notice = document.getElementById('forumNotice');
                if (notice) {
                    if (forumState.notice) {
                        notice.hidden = false;
                        notice.innerHTML = '<span class="forum-notice-tag">公告</span><span>' + escapeHtml(forumState.notice) + '</span>';
                    } else {
                        notice.hidden = true;
                        notice.innerHTML = '';
                    }
                }
                updateForumCounter();
            }

            function updateForumCounter() {
                const content = document.getElementById('forumContent');
                const counter = document.getElementById('forumCounter');
                if (!content || !counter) return;
                const max = forumState.me.role === 'user' ? 300 : 500;
                const length = Array.from(content.value).length;
                counter.textContent = length + ' / ' + max;
                counter.classList.toggle('over', length > max);
            }

            function renderForum() {
                renderForumRole();
                renderForumNavigation();
                renderForumPosts(true);
                updateForumAvatarPreviews();
            }

            async function submitForumPost() {
                if (forumPublishing) return;
                const nickInput = document.getElementById('forumNick');
                const contentEl = document.getElementById('forumContent');
                const btn = document.getElementById('forumSubmitBtn');
                if (!nickInput || !contentEl) return;
                const nick = nickInput.value.trim();
                const content = contentEl.value.trim();
                const max = forumState.me.role === 'user' ? 300 : 500;
                if (!nick) { toast('请先填写昵称'); nickInput.focus(); return; }
                if (Array.from(nick).length > 16) { toast('昵称最多 16 个字'); return; }
                if (!content) { toast('说点什么再发布吧'); contentEl.focus(); return; }
                if (Array.from(content).length > max) { toast('内容最多 ' + max + ' 字'); return; }
                if ((content.match(/https?:\/\//gi) || []).length > 2) { toast('内容里的链接太多了（最多 2 个）'); return; }
                if (/([\s\S])\1{19,}/.test(content)) { toast('不要连续刷同一个字哦'); return; }
                if (forumState.me.role === 'user') {
                    let lastAt = 0;
                    try { lastAt = Number(localStorage.getItem(FORUM_LAST_KEY)) || 0; } catch (e) {}
                    const wait = 15000 - (Date.now() - lastAt);
                    if (wait > 0) { toast('发得太快啦，' + Math.ceil(wait / 1000) + ' 秒后再试'); return; }
                }
                forumPublishing = true;
                if (btn) { btn.disabled = true; btn.textContent = '发布中...'; }
                try {
                    const created = await forumApi('post', { nick: nick, content: content, modRef: forumSelectedRef });
                    if (forumState.me.role === 'user') {
                        try { localStorage.setItem(FORUM_LAST_KEY, String(Date.now())); } catch (e) {}
                    }
                    if (!forumState.me.loggedIn) try { localStorage.setItem(FORUM_NICK_KEY, nick); } catch (e) {}
                    if (contentEl.value.trim() === content) {
                        contentEl.value = '';
                        forumSelectedRef = '';
                    }
                    renderForumRefPreview();
                    updateForumCounter();
                    toast('发布成功');
                    await changeForumView({ page: 1, q: '', scope: 'all', post: 0 });
                    flashForumItem(document.querySelector('[data-post-id="' + created.post.id + '"]'));
                } catch (e) {
                    toast(e.message || '发布失败，请稍后再试');
                } finally {
                    forumPublishing = false;
                    if (btn) { btn.disabled = false; btn.textContent = '发布'; }
                }
            }

            async function handleForumLike(key) {
                if (forumLikeBusy) return;
                const parts = String(key || '').split(':');
                const targetType = parts[0] === 'reply' ? 'reply' : 'post';
                const targetId = Number(parts[1]);
                if (!Number.isFinite(targetId)) return;
                forumLikeBusy = true;
                try {
                    const data = await forumApi('like', { targetType: targetType, targetId: targetId });
                    // 只更新这条内容的点赞状态，不整页重载，回复框不会被清掉
                    forumState.posts.forEach(function(post) {
                        if (targetType === 'post' && post.id === targetId) {
                            post.liked = Boolean(data.liked);
                            post.likeCount = Number(data.likeCount) || 0;
                        }
                        if (Array.isArray(post.replies)) {
                            post.replies.forEach(function(reply) {
                                if (targetType === 'reply' && reply.id === targetId) {
                                    reply.liked = Boolean(data.liked);
                                    reply.likeCount = Number(data.likeCount) || 0;
                                }
                            });
                        }
                    });
                    const button = document.querySelector('[data-forum-like="' + key + '"]');
                    if (button) {
                        const count = Number(data.likeCount) || 0;
                        button.classList.toggle('is-liked', Boolean(data.liked));
                        button.setAttribute('aria-pressed', String(Boolean(data.liked)));
                        if (targetType === 'post') button.querySelector('b').textContent = count;
                        else button.textContent = '赞' + (count ? ' ' + count : '');
                    }
                } catch (e) {
                    toast(e.message || '操作失败，请稍后再试');
                } finally {
                    forumLikeBusy = false;
                }
            }

            async function shareForumPost(postId) {
                const url = location.origin + location.pathname + '?post=' + postId + '#forum';
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        await navigator.clipboard.writeText(url);
                        toast('帖子链接已复制');
                    } else {
                        window.prompt('复制帖子链接', url);
                    }
                } catch (e) {
                    window.prompt('复制帖子链接', url);
                }
            }

            function flashForumItem(el) {
                if (!el || main.dataset.page !== 'forum') return;
                const reply = el.hasAttribute('data-reply-id');
                const name = reply ? 'is-flash' : 'is-flash-post';
                el.scrollIntoView({ block: reply ? 'center' : 'nearest' });
                el.classList.add(name);
                setTimeout(function() { el.classList.remove(name); }, 1600);
            }

            function focusForumBoard() {
                const board = document.getElementById('forumBoard');
                board.focus({ preventScroll: true });
                if (forumView.reply) {
                    const target = board.querySelector('[data-reply-id="' + forumView.reply + '"]');
                    if (target) return flashForumItem(target);
                    toast('该回复不存在或已删除');
                }
                board.scrollIntoView({ block: 'start' });
            }

            async function handleForumPostAction(kind, id, extra) {
                try {
                    if (kind === 'delete') {
                        if (!window.confirm('确定删除这条帖子吗？')) return;
                        await forumApi('delete', { id: id });
                        toast('已删除');
                        if (forumView.post === id) return changeForumView({ post: 0 });
                    } else if (kind === 'pin') {
                        await forumApi('pin', { id: id, pinned: extra });
                        toast(extra ? '已置顶' : '已取消置顶');
                    }
                    await loadForum();
                } catch (e) {
                    toast(e.message || '操作失败');
                }
            }

            function focusForumReplyBox(postId) {
                setTimeout(function() {
                    const box = document.querySelector('.forum-reply-composer[data-reply-box="' + postId + '"]');
                    if (!box) return;
                    const editor = box.querySelector('.forum-reply-editor');
                    if (!editor) return;
                    try { editor.scrollIntoView({ block: 'nearest' }); } catch (e) {}
                    try { editor.focus({ preventScroll: true }); } catch (e) {}
                }, 30);
            }

            function openForumReply(postId, replyToId, replyToNick) {
                if (forumReplyBusy) return;
                const post = forumState.posts.find(item => item.id === postId);
                const article = document.querySelector('#forumList [data-post-id="' + postId + '"]');
                if (!post || !article) return;
                document.querySelector('#forumList .forum-reply-composer')?.remove();
                forumReplyTarget = {
                    postId: Number(postId),
                    replyToId: Number(replyToId) || 0,
                    replyToNick: replyToNick || ''
                };
                article.insertAdjacentHTML('beforeend', renderForumReplyComposer(post));
                focusForumReplyBox(postId);
            }

            async function submitForumReply(postId) {
                if (forumReplyBusy) return;
                const box = document.querySelector('.forum-reply-composer[data-reply-box="' + postId + '"]');
                if (!box) return;
                const nickInput = box.querySelector('.forum-reply-nick');
                const contentEl = box.querySelector('.forum-reply-editor');
                const btn = box.querySelector('.forum-reply-submit');
                const nick = nickInput ? nickInput.value.trim() : '';
                const content = contentEl ? contentEl.value.trim() : '';
                const max = forumState.me.role === 'user' ? 300 : 500;
                if (!nick) { toast('请先填写昵称'); if (nickInput) nickInput.focus(); return; }
                if (Array.from(nick).length > 16) { toast('昵称最多 16 个字'); return; }
                if (!content) { toast('说点什么再回复吧'); if (contentEl) contentEl.focus(); return; }
                if (Array.from(content).length > max) { toast('内容最多 ' + max + ' 字'); return; }
                if ((content.match(/https?:\/\//gi) || []).length > 2) { toast('内容里的链接太多了（最多 2 个）'); return; }
                if (/([\s\S])\1{19,}/.test(content)) { toast('不要连续刷同一个字哦'); return; }
                if (forumState.me.role === 'user') {
                    let lastAt = 0;
                    try { lastAt = Number(localStorage.getItem(FORUM_REPLY_LAST_KEY)) || 0; } catch (e) {}
                    const wait = 15000 - (Date.now() - lastAt);
                    if (wait > 0) { toast('回得太快啦，' + Math.ceil(wait / 1000) + ' 秒后再试'); return; }
                }
                const target = forumReplyTarget || {};
                forumReplyBusy = true;
                if (btn) { btn.disabled = true; btn.textContent = '发送中...'; }
                try {
                    const result = await forumApi('reply', { postId: postId, nick: nick, content: content, replyToId: target.replyToId || 0 });
                    if (forumState.me.role === 'user') {
                        try { localStorage.setItem(FORUM_REPLY_LAST_KEY, String(Date.now())); } catch (e) {}
                    }
                    if (!forumState.me.loggedIn) try { localStorage.setItem(FORUM_NICK_KEY, nick); } catch (e) {}
                    forumDrafts.delete(postId + ':' + (target.replyToId || 0));
                    forumReplyTarget = null;
                    toast('回复成功');
                    if (forumView.post || forumView.scope === 'unanswered' || (forumSort === 'active' && forumView.page !== 1)) {
                        await changeForumView({ post: postId, reply: result.reply.id }, !forumView.post);
                    } else {
                        await loadForum();
                        flashForumItem(document.querySelector('[data-reply-id="' + result.reply.id + '"]'));
                    }
                } catch (e) {
                    toast(e.message || '回复失败，请稍后再试');
                    if (btn) { btn.disabled = false; btn.textContent = '发送回复'; }
                } finally {
                    forumReplyBusy = false;
                }
            }

            async function deleteForumReply(id) {
                if (!window.confirm('确定删除这条回复吗？')) return;
                try {
                    await forumApi('delete_reply', { id: id });
                    toast('回复已删除');
                    await loadForum();
                } catch (e) {
                    toast(e.message || '删除失败');
                }
            }

            /* ---------- 我的头像 ---------- */
            let forumAvatarDraft = null;
            let forumAvatarSaving = false;

            function forumAvatarMsg(text, isError) {
                const el = document.getElementById('forumAvatarMsg');
                if (!el) return;
                el.textContent = text || '';
                el.classList.toggle('is-error', Boolean(isError));
            }

            function readForumAvatarFile(file) {
                return new Promise(function(resolve, reject) {
                    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) { reject(new Error('请选择 PNG / JPG / WebP 图片')); return; }
                    if (file.size > 3 * 1024 * 1024) { reject(new Error('图片太大了（最多 3MB）')); return; }
                    const url = URL.createObjectURL(file);
                    const img = new Image();
                    img.onload = function() {
                        try {
                            const size = 128;
                            const canvas = document.createElement('canvas');
                            canvas.width = size;
                            canvas.height = size;
                            const ctx = canvas.getContext('2d');
                            const side = Math.min(img.width, img.height);
                            const sx = (img.width - side) / 2;
                            const sy = (img.height - side) / 2;
                            ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
                            URL.revokeObjectURL(url);
                            let data = canvas.toDataURL('image/webp', 0.84);
                            if (!/^data:image\/webp;/.test(data)) data = canvas.toDataURL('image/jpeg', 0.85);
                            if (data.length > 40000) data = canvas.toDataURL('image/jpeg', 0.68);
                            if (data.length > 40000) { reject(new Error('图片压缩后仍然太大，换一张试试')); return; }
                            resolve(data);
                        } catch (e) {
                            reject(new Error('图片处理失败'));
                        }
                    };
                    img.onerror = function() { URL.revokeObjectURL(url); reject(new Error('图片解析失败')); };
                    img.src = url;
                });
            }

            async function submitForumAvatar(avatar) {
                if (forumAvatarSaving) return;
                forumAvatarSaving = true;
                const saveBtn = document.getElementById('forumAvatarSave');
                const clearBtn = document.getElementById('forumAvatarClear');
                if (saveBtn) saveBtn.disabled = true;
                if (clearBtn) clearBtn.disabled = true;
                try {
                    await forumApi('set_avatar', { avatar: avatar || '' });
                    forumState.me.avatar = avatar || '';
                    forumAvatarDraft = null;
                    toast(avatar ? '头像已更新' : '头像已清除');
                    window.closeForumAvatar();
                    await loadForum();
                } catch (e) {
                    forumAvatarMsg(e.message || '保存失败，请稍后再试', true);
                    if (saveBtn) saveBtn.disabled = !(typeof forumAvatarDraft === 'string' && forumAvatarDraft);
                    if (clearBtn) clearBtn.disabled = !forumState.me.avatar;
                } finally {
                    forumAvatarSaving = false;
                }
            }

            window.openForumAvatar = function() {
                const overlay = document.getElementById('forumAvatarOverlay');
                if (!overlay) return;
                forumAvatarDraft = null;
                const file = document.getElementById('forumAvatarFile');
                if (file) file.value = '';
                const save = document.getElementById('forumAvatarSave');
                if (save) save.disabled = true;
                const clear = document.getElementById('forumAvatarClear');
                if (clear) clear.disabled = !forumState.me.avatar;
                forumAvatarMsg('');
                updateForumAvatarPreviews();
                overlay.classList.add('active');
                document.body.classList.add('modal-open');
            };

            window.closeForumAvatar = function() {
                const overlay = document.getElementById('forumAvatarOverlay');
                if (overlay) overlay.classList.remove('active');
                checkAndRemoveModalOpen();
            };

            /* ---------- 我的账号 ---------- */
            let forumAccountBusy = false;

            function forumAccountMsg(text, isError) {
                const el = document.getElementById('forumAccountMsg');
                if (!el) return;
                el.textContent = text || '';
                el.classList.toggle('is-error', Boolean(isError));
            }

            function renderForumAccount() {
                const body = document.getElementById('forumAccountBody');
                if (!body) return;
                const me = forumState.me || {};
                if (me.loggedIn) {
                    body.innerHTML =
                        '<div class="forum-manage-block"><p class="forum-manage-hint">已登录账号 <b>' + escapeHtml(me.username || '') + '</b>：头像、发帖、回复、点赞和管理身份都会跟着账号走，换浏览器登录也能看到。</p>' +
                            '<label class="forum-field"><span>显示昵称（最多 16 字，历史帖子和回复会一起改名）</span><input type="text" id="forumAccountNick" maxlength="16" value="' + escapeHtml(me.accountNick || '') + '"></label>' +
                            '<button type="button" class="forum-primary-btn" data-fa="save-nick">保存昵称</button></div>' +
                        '<div class="forum-manage-block"><p class="forum-manage-hint">站主 / 管理员换账号或换设备时，登录账号后再到「站主设置」输入口令或兑换邀请码，把管理权限绑定到账号上。</p>' +
                            '<button type="button" class="forum-ghost-btn" data-fa="logout">退出登录</button></div>' +
                        '<div class="forum-manage-msg" id="forumAccountMsg" aria-live="polite"></div>';
                    return;
                }
                body.innerHTML =
                    '<div class="forum-manage-block"><h4>登录账号</h4>' +
                        '<label class="forum-field"><span>用户名</span><input type="text" id="forumLoginUser" maxlength="20" placeholder="输入用户名" autocomplete="username"></label>' +
                        '<label class="forum-field"><span>密码</span><input type="password" id="forumLoginPass" maxlength="64" placeholder="输入密码" autocomplete="current-password"></label>' +
                        '<button type="button" class="forum-primary-btn" data-fa="login">登录</button></div>' +
                    '<div class="forum-manage-block"><h4>注册新账号</h4>' +
                        '<label class="forum-field"><span>用户名（3-20 位字母、数字、下划线或中文）</span><input type="text" id="forumRegUser" maxlength="20" placeholder="设置用户名" autocomplete="username"></label>' +
                        '<label class="forum-field"><span>昵称（可选，默认同用户名）</span><input type="text" id="forumRegNick" maxlength="16" placeholder="别人看到的名字"></label>' +
                        '<label class="forum-field"><span>密码（至少 8 位）</span><input type="password" id="forumRegPass" maxlength="64" placeholder="设置密码" autocomplete="new-password"></label>' +
                        '<button type="button" class="forum-primary-btn" data-fa="register">注册并登录</button></div>' +
                    '<div class="forum-manage-msg" id="forumAccountMsg" aria-live="polite"></div>';
            }

            window.openForumAccount = function() {
                const overlay = document.getElementById('forumAccountOverlay');
                if (!overlay) return;
                renderForumAccount();
                overlay.classList.add('active');
                document.body.classList.add('modal-open');
            };

            window.closeForumAccount = function() {
                const overlay = document.getElementById('forumAccountOverlay');
                if (overlay) overlay.classList.remove('active');
                checkAndRemoveModalOpen();
            };

            async function handleForumAccountAction(fa) {
                if (forumAccountBusy) return;
                try {
                    if (fa === 'login') {
                        const username = (document.getElementById('forumLoginUser').value || '').trim();
                        const password = document.getElementById('forumLoginPass').value || '';
                        if (!username) { forumAccountMsg('请填写用户名', true); return; }
                        if (!password) { forumAccountMsg('请填写密码', true); return; }
                        forumAccountBusy = true;
                        await forumApi('login_account', { username: username, password: password });
                        toast('登录成功');
                        await loadForum();
                        renderForumAccount();
                    } else if (fa === 'register') {
                        const username = (document.getElementById('forumRegUser').value || '').trim();
                        const nick = (document.getElementById('forumRegNick').value || '').trim();
                        const password = document.getElementById('forumRegPass').value || '';
                        if (!username) { forumAccountMsg('请填写用户名', true); return; }
                        if (password.length < 8) { forumAccountMsg('密码至少 8 位', true); return; }
                        forumAccountBusy = true;
                        await forumApi('register', { username: username, nick: nick, password: password });
                        toast('注册成功，已自动登录');
                        await loadForum();
                        renderForumAccount();
                    } else if (fa === 'save-nick') {
                        const nick = (document.getElementById('forumAccountNick').value || '').trim();
                        if (!nick) { forumAccountMsg('昵称不能为空', true); return; }
                        forumAccountBusy = true;
                        await forumApi('update_account', { nick: nick });
                        toast('昵称已更新');
                        await loadForum();
                        renderForumAccount();
                    } else if (fa === 'logout') {
                        forumAccountBusy = true;
                        await forumApi('logout_account');
                        toast('已退出登录');
                        await loadForum();
                        renderForumAccount();
                    }
                } catch (e) {
                    forumAccountMsg(e.message || '操作失败，请稍后再试', true);
                } finally {
                    forumAccountBusy = false;
                }
            }

            /* ---------- 引用模组选择器 ---------- */
            function renderForumPicker() {
                const list = document.getElementById('forumPickerList');
                if (!list) return;
                const query = forumPickerQuery.trim().toLowerCase();
                const matches = [];
                files.forEach(function(file, index) {
                    const text = ((file.name || '') + ' ' + (file.author || '') + ' ' + (Array.isArray(file.tags) ? file.tags.join(' ') : '')).toLowerCase();
                    if (!query || text.includes(query)) matches.push({ file: file, index: index });
                });
                if (!matches.length) {
                    list.innerHTML = '<div class="forum-picker-empty">没有找到匹配的模组</div>';
                    return;
                }
                list.innerHTML = matches.slice(0, 80).map(function(item) {
                    const file = item.file;
                    const active = toSlug(file.name) === forumSelectedRef;
                    return '<button type="button" class="forum-picker-item' + (active ? ' active' : '') + '" data-pick-index="' + item.index + '">' +
                        '<strong>' + escapeHtml(file.name || '未命名模组') + '</strong>' +
                        '<small>' + escapeHtml(file.author || 'A Future star') + ' · ' + escapeHtml(file.version || 'v1.0') + '</small>' +
                    '</button>';
                }).join('');
            }

            function openForumPicker() {
                const overlay = document.getElementById('forumPickerOverlay');
                if (!overlay) return;
                forumPickerQuery = '';
                const search = document.getElementById('forumPickerSearch');
                if (search) search.value = '';
                renderForumPicker();
                overlay.classList.add('active');
                document.body.classList.add('modal-open');
                if (search) setTimeout(function() { search.focus(); }, 60);
            }

            window.closeForumPicker = function() {
                const overlay = document.getElementById('forumPickerOverlay');
                if (overlay) overlay.classList.remove('active');
                checkAndRemoveModalOpen();
            };

            /* ---------- 管理设置面板（站主/管理员入口） ---------- */
            function renderForumManage() {
                const body = document.getElementById('forumManageBody');
                if (!body) return;
                const role = forumState.me.role;
                const msg = '<div class="forum-manage-msg" aria-live="polite"></div>';
                if (!forumState.hasOwner) {
                    body.innerHTML = '<p class="forum-manage-hint">还没有设置站主。设置后当前浏览器会获得站主权限，可以管理帖子、公告和管理员。</p>' +
                        '<label class="forum-field"><span>站主昵称</span><input type="text" id="forumSetupNick" maxlength="16" placeholder="站主" value="站主"></label>' +
                        '<label class="forum-field"><span>站主口令（至少 8 位）</span><input type="password" id="forumSetupPass" maxlength="64" placeholder="设置一个只有你知道的口令" autocomplete="new-password"></label>' +
                        '<button type="button" class="forum-primary-btn" data-fm="setup">设为站主</button>' + msg;
                    return;
                }
                if (role === 'user') {
                    body.innerHTML = '<div class="forum-manage-block"><h4>站主登录</h4>' +
                        '<label class="forum-field"><span>站主口令</span><input type="password" id="forumLoginPass" maxlength="64" placeholder="输入站主口令" autocomplete="current-password"></label>' +
                        '<button type="button" class="forum-primary-btn" data-fm="login">登录站主</button></div>' +
                        '<div class="forum-manage-block"><h4>激活管理员邀请码</h4>' +
                        '<label class="forum-field"><span>邀请码</span><input type="text" id="forumRedeemCode" maxlength="12" placeholder="站主发给你的 8 位邀请码" style="text-transform:uppercase"></label>' +
                        '<label class="forum-field"><span>管理员昵称</span><input type="text" id="forumRedeemNick" maxlength="16" placeholder="显示在帖子里"></label>' +
                        '<button type="button" class="forum-primary-btn" data-fm="redeem">激活管理员</button></div>' + msg;
                    return;
                }
                if (role === 'admin') {
                    body.innerHTML = '<div class="forum-manage-block"><p class="forum-manage-hint">你当前是<b>管理员</b>：可以置顶（最多 3 条）和删除普通帖子，不能删除站主的帖子和回复，也不能修改站主设置。</p>' +
                        '<button type="button" class="forum-ghost-btn" data-fm="logout">退出管理员身份</button></div>' + msg;
                    return;
                }
                const noticeEsc = escapeHtml(forumState.notice || '');
                const rolesHtml = forumRoles.length ? forumRoles.map(function(item) {
                    const canRevoke = item.role !== 'owner';
                    return '<div class="forum-role-row"><span class="forum-role-name">' + escapeHtml(item.nick) +
                        ' <span class="forum-badge ' + (item.role === 'owner' ? 'owner' : 'admin') + '">' + escapeHtml(item.roleLabel) + '</span>' + (item.self ? ' <span class="forum-badge me">我</span>' : '') + '</span>' +
                        (canRevoke ? '<button type="button" class="forum-post-act danger" data-fm="revoke" data-id="' + escapeHtml(item.id) + '">移除</button>' : '') +
                        '</div>';
                }).join('') : '<div class="forum-role-empty">暂无其他管理员</div>';
                body.innerHTML =
                    '<div class="forum-manage-block"><h4>交流区公告</h4>' +
                        '<textarea id="forumNoticeInput" class="forum-editor" rows="2" maxlength="200" placeholder="写一条给所有访客看的公告">' + noticeEsc + '</textarea>' +
                        '<button type="button" class="forum-primary-btn" data-fm="notice">保存公告</button></div>' +
                    '<div class="forum-manage-block"><h4>管理员邀请码</h4>' +
                        '<p class="forum-manage-hint">生成后 24 小时内有效，对方在「管理设置 → 激活管理员邀请码」输入即可成为管理员。</p>' +
                        (forumInvite ? '<div class="forum-invite-box"><code>' + escapeHtml(forumInvite) + '</code><button type="button" class="forum-ghost-btn" data-fm="copy-invite">复制</button></div>' : '') +
                        '<button type="button" class="forum-primary-btn" data-fm="invite">生成新的邀请码</button></div>' +
                    '<div class="forum-manage-block"><h4>成员与权限</h4>' + rolesHtml + '</div>' +
                    '<div class="forum-manage-block"><button type="button" class="forum-ghost-btn" data-fm="logout">退出站主身份</button></div>' + msg;
            }

            async function refreshForumRoles() {
                if (forumState.me.role !== 'owner') { forumRoles = []; return; }
                try {
                    const data = await forumApi('admins');
                    forumRoles = Array.isArray(data.roles) ? data.roles : [];
                } catch (e) {
                    forumRoles = [];
                }
                renderForumManage();
            }

            function forumManageMsg(text, isError) {
                const el = document.querySelector('#forumManageBody .forum-manage-msg');
                if (!el) { if (isError) toast(text); return; }
                el.textContent = text || '';
                el.classList.toggle('is-error', Boolean(isError));
            }

            async function handleForumManageAction(fm, button) {
                const body = document.getElementById('forumManageBody');
                try {
                    if (fm === 'setup') {
                        const nick = (document.getElementById('forumSetupNick').value || '站主').trim();
                        const password = document.getElementById('forumSetupPass').value || '';
                        if (password.length < 8) { forumManageMsg('口令至少 8 位', true); return; }
                        await forumApi('setup', { nick: nick, password: password });
                        toast('已设为站主');
                        await loadForum();
                        forumInvite = null;
                        await refreshForumRoles();
                        renderForumManage();
                    } else if (fm === 'login') {
                        const password = document.getElementById('forumLoginPass').value || '';
                        await forumApi('login', { password: password });
                        toast('站主登录成功');
                        await loadForum();
                        await refreshForumRoles();
                        renderForumManage();
                    } else if (fm === 'redeem') {
                        const code = (document.getElementById('forumRedeemCode').value || '').trim();
                        const nick = (document.getElementById('forumRedeemNick').value || '').trim();
                        if (!code) { forumManageMsg('请填写邀请码', true); return; }
                        await forumApi('redeem', { code: code, nick: nick });
                        toast('已激活管理员');
                        await loadForum();
                        renderForumManage();
                    } else if (fm === 'logout') {
                        await forumApi('logout');
                        forumRoles = [];
                        forumInvite = null;
                        toast('已退出管理身份');
                        await loadForum();
                        renderForumManage();
                    } else if (fm === 'notice') {
                        const input = document.getElementById('forumNoticeInput');
                        const notice = (input ? input.value : '').trim();
                        await forumApi('notice', { notice: notice });
                        forumState.notice = notice;
                        renderForumRole();
                        toast(notice ? '公告已更新' : '公告已清空');
                    } else if (fm === 'invite') {
                        const data = await forumApi('invite');
                        forumInvite = data.code || '';
                        await refreshForumRoles();
                        renderForumManage();
                        forumManageMsg('邀请码已生成，24 小时内有效');
                    } else if (fm === 'copy-invite') {
                        try {
                            await navigator.clipboard.writeText(forumInvite || '');
                            forumManageMsg('邀请码已复制');
                        } catch (e) {
                            window.prompt('复制邀请码', forumInvite || '');
                        }
                    } else if (fm === 'revoke') {
                        const id = button.getAttribute('data-id') || '';
                        if (!window.confirm('确定移除该管理员吗？')) return;
                        await forumApi('revoke', { id: id });
                        toast('已移除');
                        await refreshForumRoles();
                    }
                } catch (e) {
                    forumManageMsg(e.message || '操作失败', true);
                }
            }

            window.openForumManage = function() {
                const overlay = document.getElementById('forumManageOverlay');
                if (!overlay) return;
                renderForumManage();
                overlay.classList.add('active');
                document.body.classList.add('modal-open');
                if (forumState.me.role === 'owner') refreshForumRoles();
            };

            window.closeForumManage = function() {
                const overlay = document.getElementById('forumManageOverlay');
                if (overlay) overlay.classList.remove('active');
                checkAndRemoveModalOpen();
            };

            window.openForumWithMod = function(slug) {
                closeModDetail();
                forumView.post = forumView.reply = 0;
                forumView.replyPage = 1;
                showPage('forum');
                saveForumView(false);
                forumSelectedRef = slug || '';
                renderForumRefPreview();
                window.scrollTo({ top: 0 });
            };

            function initForum() {
                if (forumInitialized) {
                    loadForum(Boolean(forumView.post));
                    return;
                }
                forumInitialized = true;
                const nickInput = document.getElementById('forumNick');
                const contentEl = document.getElementById('forumContent');
                const submitBtn = document.getElementById('forumSubmitBtn');
                const refBtn = document.getElementById('forumRefBtn');
                const manageBtn = document.getElementById('forumManageBtn');
                const pickerSearch = document.getElementById('forumPickerSearch');
                const pickerList = document.getElementById('forumPickerList');
                const list = document.getElementById('forumList');
                const sortTabs = document.getElementById('forumSortTabs');
                const search = document.getElementById('forumSearch');
                const scope = document.getElementById('forumScope');
                search.value = forumView.q;
                scope.value = forumView.scope;
                function searchForum() {
                    changeForumView({ page: 1, q: search.value.trim(), scope: scope.value }, false, false);
                }
                document.getElementById('forumFind').addEventListener('submit', function(event) {
                    event.preventDefault();
                    searchForum();
                });
                search.addEventListener('input', function(event) {
                    if (!event.isComposing && !search.value && forumView.q) searchForum();
                });
                scope.addEventListener('change', searchForum);
                document.getElementById('forumReset').addEventListener('click', function() {
                    search.value = '';
                    scope.value = 'all';
                    searchForum();
                });
                document.getElementById('forumRetry').addEventListener('click', () => loadForum(true));
                document.getElementById('forumBack').addEventListener('click', () => changeForumView({ post: 0 }));
                function turnPage(step) {
                    const field = forumView.post ? 'replyPage' : 'page';
                    changeForumView({ [field]: forumView[field] + step }, true);
                }
                document.getElementById('forumPrev').addEventListener('click', () => turnPage(-1));
                document.getElementById('forumNext').addEventListener('click', () => turnPage(1));
                window.addEventListener('popstate', function() {
                    if (location.hash === '#forum' && main.dataset.page === 'forum') {
                        forumView = readForumView();
                        loadForum(true);
                    }
                });
                const manageBody = document.getElementById('forumManageBody');
                const accountOpenBtn = document.getElementById('forumAccountBtn');
                const accountBody = document.getElementById('forumAccountBody');
                const avatarOpenBtn = document.getElementById('forumAvatarOpenBtn');
                const avatarPickBtn = document.getElementById('forumAvatarPick');
                const avatarFileInput = document.getElementById('forumAvatarFile');
                const avatarSaveBtn = document.getElementById('forumAvatarSave');
                const avatarClearBtn = document.getElementById('forumAvatarClear');

                try { if (nickInput) nickInput.value = localStorage.getItem(FORUM_NICK_KEY) || ''; } catch (e) {}
                if (nickInput) nickInput.addEventListener('input', function() {
                    try { localStorage.setItem(FORUM_NICK_KEY, nickInput.value.trim()); } catch (e) {}
                });
                if (contentEl) contentEl.addEventListener('input', updateForumCounter);
                if (submitBtn) submitBtn.addEventListener('click', submitForumPost);
                if (refBtn) refBtn.addEventListener('click', openForumPicker);
                if (manageBtn) manageBtn.addEventListener('click', window.openForumManage);
                if (accountOpenBtn) accountOpenBtn.addEventListener('click', window.openForumAccount);
                if (accountBody) accountBody.addEventListener('click', function(event) {
                    const btn = event.target.closest('[data-fa]');
                    if (!btn) return;
                    handleForumAccountAction(btn.dataset.fa);
                });
                if (accountBody) accountBody.addEventListener('keydown', function(event) {
                    if (event.key !== 'Enter' || event.isComposing) return;
                    if (!event.target || event.target.tagName !== 'INPUT') return;
                    event.preventDefault();
                    const block = event.target.closest('.forum-manage-block') || accountBody;
                    const primary = block.querySelector('.forum-primary-btn[data-fa]');
                    if (primary) primary.click();
                });
                if (avatarOpenBtn) avatarOpenBtn.addEventListener('click', window.openForumAvatar);
                if (avatarPickBtn && avatarFileInput) avatarPickBtn.addEventListener('click', function() { avatarFileInput.click(); });
                if (avatarFileInput) avatarFileInput.addEventListener('change', async function() {
                    const file = avatarFileInput.files && avatarFileInput.files[0];
                    if (!file) return;
                    try {
                        forumAvatarMsg('正在处理图片...');
                        const data = await readForumAvatarFile(file);
                        forumAvatarDraft = data;
                        updateForumAvatarPreviews();
                        if (avatarSaveBtn) avatarSaveBtn.disabled = false;
                        if (avatarClearBtn) avatarClearBtn.disabled = false;
                        forumAvatarMsg('图片已选好，点「保存头像」生效');
                    } catch (e) {
                        forumAvatarMsg(e.message || '图片处理失败', true);
                    } finally {
                        avatarFileInput.value = '';
                    }
                });
                if (avatarSaveBtn) avatarSaveBtn.addEventListener('click', function() {
                    if (typeof forumAvatarDraft === 'string' && forumAvatarDraft) submitForumAvatar(forumAvatarDraft);
                });
                if (avatarClearBtn) avatarClearBtn.addEventListener('click', function() {
                    if (!forumState.me.avatar) { forumAvatarMsg('当前还没有头像'); return; }
                    submitForumAvatar('');
                });
                if (sortTabs) sortTabs.addEventListener('click', function(event) {
                    const tab = event.target.closest('[data-forum-sort]');
                    if (!tab) return;
                    forumSort = tab.dataset.forumSort === 'active' ? 'active' : 'latest';
                    try { localStorage.setItem('sfs_forum_sort', forumSort); } catch (e) {}
                    updateForumSortTabs();
                    changeForumView({ page: 1 }, false, false);
                });
                updateForumSortTabs();
                if (pickerSearch) pickerSearch.addEventListener('input', function() {
                    forumPickerQuery = pickerSearch.value || '';
                    renderForumPicker();
                });
                if (pickerList) pickerList.addEventListener('click', function(event) {
                    const item = event.target.closest('[data-pick-index]');
                    if (!item) return;
                    const file = files[Number(item.dataset.pickIndex)];
                    if (!file) return;
                    forumSelectedRef = toSlug(file.name);
                    window.closeForumPicker();
                    renderForumRefPreview();
                });
                if (list) list.addEventListener('click', function(event) {
                    const thread = event.target.closest('[data-thread]');
                    if (thread) {
                        changeForumView({ post: Number(thread.dataset.thread), reply: Number(thread.dataset.match) || 0 }, true);
                        return;
                    }
                    const replyOpenBtn = event.target.closest('[data-forum-reply]');
                    if (replyOpenBtn) {
                        openForumReply(Number(replyOpenBtn.dataset.forumReply), 0, '');
                        return;
                    }
                    const replyToBtn = event.target.closest('[data-forum-reply-to]');
                    if (replyToBtn) {
                        openForumReply(Number(replyToBtn.dataset.forumReplyPost), Number(replyToBtn.dataset.forumReplyTo), replyToBtn.dataset.forumReplyNick || '');
                        return;
                    }
                    const replyCancel = event.target.closest('[data-forum-reply-cancel]');
                    if (replyCancel) {
                        if (forumReplyBusy) return;
                        forumReplyTarget = null;
                        replyCancel.closest('.forum-reply-composer').remove();
                        return;
                    }
                    const scrollReplyBtn = event.target.closest('[data-scroll-reply]');
                    if (scrollReplyBtn) {
                        const targetReply = list.querySelector('[data-reply-id="' + scrollReplyBtn.dataset.scrollReply + '"]');
                        if (targetReply) {
                            flashForumItem(targetReply);
                        } else {
                            changeForumView({ post: Number(scrollReplyBtn.dataset.scrollPost), reply: Number(scrollReplyBtn.dataset.scrollReply) }, true);
                        }
                        return;
                    }
                    const replyDelBtn = event.target.closest('[data-forum-reply-delete]');
                    if (replyDelBtn) {
                        deleteForumReply(Number(replyDelBtn.dataset.forumReplyDelete));
                        return;
                    }
                    const replySubmitBtn = event.target.closest('[data-forum-reply-submit]');
                    if (replySubmitBtn) {
                        submitForumReply(Number(replySubmitBtn.dataset.forumReplySubmit));
                        return;
                    }
                    const likeBtn = event.target.closest('[data-forum-like]');
                    if (likeBtn) {
                        handleForumLike(likeBtn.dataset.forumLike);
                        return;
                    }
                    const shareBtn = event.target.closest('[data-forum-share]');
                    if (shareBtn) {
                        shareForumPost(Number(shareBtn.dataset.forumShare));
                        return;
                    }
                    const pinBtn = event.target.closest('[data-forum-pin]');
                    if (pinBtn) {
                        handleForumPostAction('pin', Number(pinBtn.dataset.forumPin), pinBtn.dataset.pinned !== '1');
                        return;
                    }
                    const delBtn = event.target.closest('[data-forum-delete]');
                    if (delBtn) {
                        handleForumPostAction('delete', Number(delBtn.dataset.forumDelete));
                        return;
                    }
                    const modCard = event.target.closest('[data-forum-mod]');
                    if (modCard) {
                        const index = findModIndexBySlug(modCard.dataset.forumMod);
                        if (index >= 0) openModDetail(index);
                    }
                });
                if (list) list.addEventListener('input', function(event) {
                    const target = event.target;
                    if (!target || !target.classList) return;
                    if (target.classList.contains('forum-reply-editor')) {
                        const box = target.closest('.forum-reply-composer');
                        if (box && forumReplyTarget) {
                            const key = box.dataset.replyBox + ':' + forumReplyTarget.replyToId;
                            if (target.value) forumDrafts.set(key, target.value);
                            else forumDrafts.delete(key);
                        }
                        const counter = box && box.querySelector('.forum-reply-counter');
                        const max = forumState.me.role === 'user' ? 300 : 500;
                        const length = Array.from(target.value).length;
                        if (counter) {
                            counter.textContent = length + ' / ' + max;
                            counter.classList.toggle('over', length > max);
                        }
                    } else if (target.classList.contains('forum-reply-nick')) {
                        try { localStorage.setItem(FORUM_NICK_KEY, target.value.trim()); } catch (e) {}
                    }
                });
                if (manageBody) manageBody.addEventListener('click', function(event) {
                    const btn = event.target.closest('[data-fm]');
                    if (!btn) return;
                    handleForumManageAction(btn.dataset.fm, btn);
                });
                // 输入框里按回车直接点当前区域的主按钮，避免软键盘回车无反应或被页面误解
                if (manageBody) manageBody.addEventListener('keydown', function(event) {
                    if (event.key !== 'Enter' || event.isComposing) return;
                    if (!event.target || event.target.tagName !== 'INPUT') return;
                    event.preventDefault();
                    const block = event.target.closest('.forum-manage-block') || manageBody;
                    const primary = block.querySelector('.forum-primary-btn[data-fm]') || manageBody.querySelector('.forum-primary-btn[data-fm]');
                    if (primary) primary.click();
                });
                const forumPageEl = document.getElementById('forumPage');
                if (forumPageEl) {
                    forumPageEl.addEventListener('click', function(event) {
                        const toggle = event.target.closest('[data-emoji-toggle]');
                        if (toggle) {
                            const composer = toggle.closest('.forum-composer, .forum-reply-composer');
                            const panel = composer ? composer.querySelector('.forum-emoji-panel') : null;
                            if (!panel) return;
                            const willOpen = panel.hidden;
                            closeForumEmojiPanels(panel);
                            panel.hidden = !willOpen;
                            if (willOpen) renderForumEmojiPanel(panel);
                            toggle.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true');
                            return;
                        }
                        const catBtn = event.target.closest('[data-emoji-cat]');
                        if (catBtn) {
                            const panel = catBtn.closest('.forum-emoji-panel');
                            if (!panel) return;
                            panel.dataset.cat = catBtn.dataset.emojiCat;
                            renderForumEmojiPanel(panel);
                            return;
                        }
                        const emojiBtn = event.target.closest('[data-emoji]');
                        if (emojiBtn) {
                            const panel = emojiBtn.closest('.forum-emoji-panel');
                            const composer = panel ? panel.closest('.forum-composer, .forum-reply-composer') : null;
                            const textarea = composer ? composer.querySelector('.forum-editor') : null;
                            insertForumEmoji(textarea, emojiBtn.dataset.emoji || '');
                        }
                    });
                    document.addEventListener('click', function(event) {
                        const pageEl = document.getElementById('forumPage');
                        if (!pageEl || pageEl.hidden) return;
                        if (event.target.closest('.forum-emoji-panel') || event.target.closest('[data-emoji-toggle]')) return;
                        closeForumEmojiPanels(null);
                    });
                }
                updateForumCounter();
                loadForum(Boolean(forumView.post));
            }

            /* ---------- 初始化 ---------- */
            function setFiles(data) {
                if (Array.isArray(data)) {
                    files = data;
                    siteConfig = {};
                } else if (data && typeof data === 'object' && Array.isArray(data.files)) {
                    files = data.files;
                    siteConfig = (data.config && typeof data.config === 'object') ? data.config : {};
                } else {
                    throw new Error('数据格式错误');
                }
                catalogReady = true;
                fileIndexMap = new Map();
                fileSearchIndex = new WeakMap();
                dateSortedFiles = null;
                files.forEach(function(file, index) {
                    fileIndexMap.set(file, index);
                    fileSearchIndex.set(file, ((file.name || '') + ' ' + (file.author || '') + ' ' + (file.desc || '') + ' ' + (Array.isArray(file.tags) ? file.tags.join(' ') : '')).toLowerCase());
                });
                // 模组数据到了再补渲染一次交流区，避免引用卡片显示已下架
                if (forumInitialized && forumState.posts.length) {
                    document.querySelectorAll('#forumList .forum-post-ref').forEach(function(ref) {
                        const id = Number(ref.closest('[data-post-id]').dataset.postId);
                        const post = forumState.posts.find(item => item.id === id);
                        if (post) ref.innerHTML = forumModCardHtml(post.modRef, false);
                    });
                    if (forumSelectedRef) renderForumRefPreview();
                }
            }

            function handleDataError() {
                document.getElementById('gridLoading').classList.add('hidden');
                document.getElementById('loadError').classList.add('show');
                document.getElementById('fileGrid').style.display = 'none';
                document.getElementById('totalCount').textContent = '—';
            }

            function setBlueprints(data) {
                const list = Array.isArray(data) ? data : (data && Array.isArray(data.blueprints) ? data.blueprints : []);
                blueprints = list.filter(item => item && typeof item === 'object' && item.name && item.link);
                blueprintIndexMap = new Map();
                blueprints.forEach(function(blueprint, index) {
                    blueprintIndexMap.set(String(blueprint.id || blueprint.name || index), blueprint);
                });
            }

            function restorePage() {
                const hash = location.hash.slice(1).toLowerCase();
                if (hash === 'main-content') return;
                if (['contact', 'contact-feedback', 'contact-other'].includes(hash)) {
                    showPage('about');
                    selectContactTopic(hash.split('-')[1] || 'submit');
                    contact.focus({ preventScroll: true });
                    const revealContact = () => {
                        if (location.hash.slice(1) === hash) contact.scrollIntoView({ block: 'start', behavior: 'instant' });
                    };
                    revealContact();
                    if (document.readyState !== 'complete') {
                        window.addEventListener('pageshow', () => requestAnimationFrame(revealContact), { once: true });
                    }
                    return;
                }
                const page = ['about', 'tutorial', 'blueprints', 'tools', 'forum'].includes(hash) ? hash : 'mods';
                if (page === 'forum') forumView = readForumView();
                showPage(page);
                if (page === 'mods') applyCategory(CATEGORY_ORDER.includes(hash) ? hash : 'all', { skipHash: true });
            }
            let blueprintStatus = 'idle';
            restorePage();
            window.addEventListener('hashchange', restorePage);
            // 页脚链接与当前地址相同时，浏览器不会再次触发 hashchange。
            document.querySelectorAll('a[href^="#contact"]').forEach(link => link.addEventListener('click', event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.hash !== location.hash) return;
                event.preventDefault();
                restorePage();
            }));

            // 优先从本地缓存读取并立即渲染
            let cachedCatalog = '';
            try {
                const cacheRaw = localStorage.getItem('sfs_data_cache');
                if (cacheRaw) {
                    setFiles(JSON.parse(cacheRaw));
                    renderFiles();
                    cachedCatalog = cacheRaw;
                }
            } catch (e) {
                console.warn('缓存读取失败:', e);
            }

            fetch('data/data.json?v=20261215-1', { cache: 'no-cache' })
                .then(response => {
                    if (!response.ok) throw new Error('HTTP ' + response.status);
                    return response.json();
                })
                .then(data => {
                    const newVersion = JSON.stringify(data);
                    if (newVersion !== cachedCatalog) {
                        setFiles(data);
                        renderFiles();
                        try {
                            localStorage.removeItem('sfs_data_version');
                            localStorage.setItem('sfs_data_cache', newVersion);
                        } catch (e) {
                            console.warn('缓存写入失败:', e);
                        }
                    }
                })
                .catch(err => {
                    console.error('数据加载失败:', err);
                    if (!cachedCatalog) {
                        handleDataError();
                    }
                });

            async function loadBlueprints() {
                if (blueprintStatus !== 'idle') return;
                blueprintStatus = 'loading';
                const empty = document.getElementById('blueprintEmpty');
                empty.hidden = false;
                empty.textContent = '正在加载蓝图…';
                try {
                    const response = await fetch('data/blueprints.json?v=20261215-1', { cache: 'no-cache' });
                    if (!response.ok) throw new Error('HTTP ' + response.status);
                    setBlueprints(await response.json());
                    empty.textContent = '暂时没有可下载的配套蓝图。';
                    renderBlueprints();
                    blueprintStatus = 'ready';
                } catch (err) {
                    blueprintStatus = 'idle';
                    empty.innerHTML = '蓝图加载失败，<button type="button">重新加载</button>';
                    empty.querySelector('button').onclick = loadBlueprints;
                }
            }

            // 记录下载
            function logDownload(index) {
                const file = files[index];
                if (!file) return;
                const name = (file.name || '').trim();
                // 记录个人下载历史
                addDlHistory(name);
                // 后台上报（不阻塞下载）
                fetch('/api/log', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify({ mod: name }),
                    keepalive: true,
                    cache: 'no-store'
                }).catch(() => {});
            }

            /* ---------- 下载记录弹窗 ---------- */
            window.openDlHistory = function() {
                // 关闭设置面板
                const sp = document.getElementById('settingsPanel');
                const spo = document.getElementById('settingsPanelOverlay');
                if (sp) sp.classList.remove('active');
                if (spo) spo.classList.remove('active');
                document.getElementById('dlHistoryOverlay').classList.add('active');
                document.body.classList.add('modal-open');
                renderDlHistoryMine();
                renderDlHistoryRecent();
            };
            window.closeDlHistory = function() {
                document.getElementById('dlHistoryOverlay').classList.remove('active');
                checkAndRemoveModalOpen();
            };
            window.switchDlTab = function(tab) {
                const mine = document.getElementById('dlTabMine');
                const recent = document.getElementById('dlTabRecent');
                const mineBody = document.getElementById('dlHistoryMine');
                const recentBody = document.getElementById('dlHistoryRecent');
                if (tab === 'mine') {
                    mine.classList.add('active'); recent.classList.remove('active');
                    mineBody.style.display = ''; recentBody.style.display = 'none';
                } else {
                    recent.classList.add('active'); mine.classList.remove('active');
                    recentBody.style.display = ''; mineBody.style.display = 'none';
                }
            };
            function renderDlHistoryMine() {
                const el = document.getElementById('dlHistoryMine');
                if (!dlHistory.length) {
                    el.innerHTML = '<div class="dl-empty">还没有下载记录</div>';
                    return;
                }
                el.innerHTML = dlHistory.map(h => {
                    const d = new Date(h.time);
                    const dateStr = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0') + ' ' + String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
                    return `<div class="dl-item"><span class="dl-item-name">${escapeHtml(h.name)}</span><span class="dl-item-time">${dateStr}</span></div>`;
                }).join('');
            }
            async function renderDlHistoryRecent() {
                const el = document.getElementById('dlHistoryRecent');
                try {
                    const resp = await fetch('/api/downloads?limit=20');
                    const data = await resp.json();
                    const records = data.records || [];
                    if (!records.length) {
                        el.innerHTML = '<div class="dl-empty">暂无最近下载</div>';
                        return;
                    }
                    el.innerHTML = records.map(r => {
                        const d = new Date((r.created_at || '').replace(' ', 'T') + 'Z');
                        const dateStr = isNaN(d) ? (r.created_at || '') : (d.getMonth()+1) + '-' + d.getDate() + ' ' + String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
                        return `<div class="dl-item"><span class="dl-item-name">${escapeHtml(r.mod_name)}</span><span class="dl-item-time">${escapeHtml(dateStr)}</span></div>`;
                    }).join('');
                } catch (e) {
                    el.innerHTML = '<div class="dl-empty">加载失败</div>';
                }
            }

            // 设置面板中的"下载记录"按钮
            const dlBtn = document.getElementById('settingsDlBtn');
            if (dlBtn) dlBtn.addEventListener('click', openDlHistory);

        })();

        /* ============================================
           设置面板逻辑
           ============================================ */
        (function() {
            'use strict';

            const STORAGE_KEY = 'sfs_site_settings';
            const toast = typeof window.sfsToast === 'function'
                ? window.sfsToast
                : function(message) { console.info('[SFS]', message); };

            // 默认设置
            const DEFAULTS = {
                darkMode: false,
                animations: true,
                cardWidth: 280,
                compact: false,
                imgHeight: 180,
                lazyLoad: true,
                columns: 0,
                layoutStyle: 'grid',
                cardRadius: 16,
                cardGap: 20,
                cardOpacity: 100,
                accentColor: '#111111',
                colorTheme: 'solid',
                titleGradient: true,
                liquidGlass: false,
                backgroundStyle: 'plain',
                backgroundImage: '',
                backgroundSource: 'default',
                backgroundFit: 'cover',
                backgroundOverlay: 82,
                downloadMode: 'direct'
            };

            // 读取设置
            function loadSettings() {
                try {
                    const saved = localStorage.getItem(STORAGE_KEY);
                    if (saved) return { ...DEFAULTS, ...JSON.parse(saved) };
                } catch(e) {}
                return { ...DEFAULTS };
            }

            // 保存设置
            // summary: 保存失败要出声，多半是背景图太大把本地存储撑爆了
            function saveSettings(settings) {
                try {
                    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
                } catch (e) {
                    console.warn('[sfs] 设置保存失败：' + (e && e.name) + ' / ' + (e && e.message));
                    if (window.sfsToast) window.sfsToast('设置保存失败，可能是背景图太大，换张小图试试');
                }
            }

            let settings = loadSettings();

            /* ---------- 公告栏 + 吸顶横幅 ---------- */
            const ANNOUNCE_KEY = 'sfs_announcements';
            const ANNOUNCE_CACHE_KEY = 'sfs_announce_cache';
            const BANNER_CLOSED_KEY = 'sfs_banner_closed';
            let announceData = { banner: null, items: [] };

            // summary: 这段代码单独在一个作用域里，自己带一个转义函数
            function escText(s) {
                if (s == null) return '';
                return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
            }

            // summary: 上报一次点击，失败就算了，不影响页面
            function trackBanner(name) {
                try {
                    const payload = JSON.stringify({ name: name });
                    if (navigator.sendBeacon) {
                        navigator.sendBeacon('/api/event', new Blob([payload], { type: 'application/json' }));
                    } else {
                        fetch('/api/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(function () {});
                    }
                } catch (e) {}
            }

            // summary: 兼容两种公告格式——老格式是数组，新格式是 { banner, items }
            function normalizeAnnounce(raw) {
                if (Array.isArray(raw)) return { banner: null, items: raw };
                if (raw && typeof raw === 'object') {
                    return { banner: raw.banner || null, items: Array.isArray(raw.items) ? raw.items : [] };
                }
                return { banner: null, items: [] };
            }

            // summary: 渲染右侧公告面板里的列表
            function renderAnnouncements(announcements) {
                const list = document.getElementById('announceList');
                if (!announcements || !announcements.length) {
                    list.innerHTML = '<div class="announce-empty">暂无公告</div>';
                    return;
                }
                const typeLabel = (t) => t === 'info' ? '通知' : t === 'warn' ? '警告' : t === 'success' ? '更新' : t === 'error' ? '紧急' : t === 'sponsor' ? '赞助' : '通知';
                list.innerHTML = announcements.map(a => `
                    <div class="announce-item">
                        <div class="announce-item-header">
                            <span class="announce-item-type ${escText(a.type || 'info')}">${typeLabel(a.type)}</span>
                            <span class="announce-item-date">${escText(a.date || '')}</span>
                        </div>
                        <div class="announce-item-title">${escText(a.title || '')}</div>
                        <div class="announce-item-content">${escText(a.content || '')}</div>
                    </div>`).join('');

                // 检查是否有未读公告
                let readIds = [];
                try { readIds = JSON.parse(localStorage.getItem(ANNOUNCE_KEY)) || []; } catch (e) {}
                const hasUnread = !Array.isArray(readIds) || announcements.some(item => !readIds.includes(item.date + '|' + item.title));
                const badge = document.getElementById('announceBadge');
                badge.classList.toggle('show', hasUnread);
            }

            // summary: 判断横幅现在该不该显示（开关、时间窗口、用户关过没有）
            function isBannerActive(b) {
                if (!b || b.enabled === false) return false;
                const now = Date.now();
                if (b.startAt && now < Date.parse(b.startAt)) return false;
                if (b.endAt && now > Date.parse(b.endAt)) return false;
                try {
                    if (localStorage.getItem(BANNER_CLOSED_KEY) === String(b.id || '')) return false;
                } catch (e) {}
                return true;
            }

            // summary: 收起横幅，并把页面顶部让出来
            function hideBanner() {
                const bar = document.getElementById('announceBar');
                if (bar) {
                    bar.hidden = true;
                    bar.innerHTML = '';
                }
                document.body.classList.remove('has-announce-bar');
            }

            // summary: 按 announce.json 的 banner 配置渲染吸顶横幅
            function renderBanner() {
                const bar = document.getElementById('announceBar');
                if (!bar) return;
                const b = announceData.banner;
                if (!isBannerActive(b)) {
                    hideBanner();
                    return;
                }

                bar.className = 'announce-bar type-' + (b.type || 'info');
                bar.innerHTML = '<span class="abar-tag">' + escText(b.tag || '公告') + '</span>' +
                    '<span class="abar-text">' + escText(b.text || '') + '</span>' +
                    (b.linkText ? '<span class="abar-action">' + escText(b.linkText) + '</span>' : '') +
                    '<button class="abar-close" type="button" aria-label="关闭公告">&times;</button>';
                bar.hidden = false;
                document.body.classList.add('has-announce-bar');

                // 点正文或按钮：按 action 决定打开赞助窗口、外链还是公告面板
                const openTarget = function () {
                    trackBanner('banner_click');
                    const action = b.action || '';
                    if (action === 'sponsor') {
                        // 赞助弹窗在主脚本里，点那个按钮让它的监听器去开
                        const btn = document.getElementById('sponsorFloatBtn');
                        if (btn) btn.click();
                    } else if (action === 'url' && b.url) {
                        window.open(b.url, '_blank', 'noopener');
                    } else {
                        openAnnouncePanel();
                    }
                };
                const textEl = bar.querySelector('.abar-text');
                if (textEl && b.linkText) {
                    textEl.style.cursor = 'pointer';
                    textEl.addEventListener('click', openTarget);
                }
                const actionEl = bar.querySelector('.abar-action');
                if (actionEl) actionEl.addEventListener('click', openTarget);
                const closeEl = bar.querySelector('.abar-close');
                if (closeEl) closeEl.addEventListener('click', function (e) {
                    e.stopPropagation();
                    try { localStorage.setItem(BANNER_CLOSED_KEY, String(b.id || '')); } catch (err) {}
                    hideBanner();
                });
            }

            // summary: 拉公告数据，同步更新横幅和面板，并缓存一份给下次首屏用
            function loadAnnounce() {
                fetch('data/announce.json?v=20261215-1', { cache: 'no-cache' })
                    .then(r => r.ok ? r.json() : null)
                    .then(data => {
                        if (!data) return;
                        announceData = normalizeAnnounce(data);
                        try { localStorage.setItem(ANNOUNCE_CACHE_KEY, JSON.stringify(announceData)); } catch (e) {}
                        renderAnnouncements(announceData.items);
                        renderBanner();
                    })
                    .catch(function () {});
            }

            // 优先显示之前加载的公告，再刷新。
            try { announceData = normalizeAnnounce(JSON.parse(localStorage.getItem(ANNOUNCE_CACHE_KEY))); } catch (e) {}
            renderAnnouncements(announceData.items);
            loadAnnounce();

            function openAnnouncePanel() {
                document.getElementById('announcePanel').classList.add('active');
                document.getElementById('announcePanelOverlay').classList.add('active');
                document.body.classList.add('modal-open');
                const badge = document.getElementById('announceBadge');
                badge.classList.remove('show');
                const readIds = announceData.items.map(item => item.date + '|' + item.title);
                try { localStorage.setItem(ANNOUNCE_KEY, JSON.stringify(readIds)); } catch (e) {}
            }
            function closeAnnouncePanel() {
                document.getElementById('announcePanel').classList.remove('active');
                document.getElementById('announcePanelOverlay').classList.remove('active');
                // 检查是否还有其他弹窗/面板打开
                const anyOpen = document.querySelector('.mod-detail-overlay.active, .sponsor-modal-overlay.active, .img-viewer-overlay.active, .settings-panel.active, .settings-panel-overlay.active');
                if (!anyOpen) document.body.classList.remove('modal-open');
            }

            document.getElementById('announceFloatBtn').addEventListener('click', openAnnouncePanel);
            document.getElementById('announceCloseBtn').addEventListener('click', closeAnnouncePanel);
            document.getElementById('announcePanelOverlay').addEventListener('click', closeAnnouncePanel);

            // DOM 引用
            const panel = document.getElementById('settingsPanel');
            const overlay = document.getElementById('settingsPanelOverlay');
            const openBtn = document.getElementById('settingsFloatBtn');
            const closeBtn = document.getElementById('settingsPanelClose');
            const resetBtn = document.getElementById('settingsResetBtn');

            const darkModeToggle = document.getElementById('settingDarkMode');
            const animationsToggle = document.getElementById('settingAnimations');
            const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
            function updateMotionHint() {
                document.getElementById('motionHint').textContent = reducedMotion.matches
                    ? '系统已开启减少动态效果，当前暂停动画' : '页面切换、卡片入场和按钮反馈';
            }
            updateMotionHint();
            reducedMotion.addEventListener?.('change', updateMotionHint);
            const titleGradientToggle = document.getElementById('settingTitleGradient');
            const liquidGlassToggle = document.getElementById('settingLiquidGlass');
            const compactToggle = document.getElementById('settingCompact');
            const lazyLoadToggle = document.getElementById('settingLazyLoad');
            const cardWidthSlider = document.getElementById('settingCardWidth');
            const cardWidthValue = document.getElementById('cardWidthValue');
            const imgHeightSlider = document.getElementById('settingImgHeight');
            const imgHeightValue = document.getElementById('imgHeightValue');
            const columnsSlider = document.getElementById('settingColumns');
            const columnsValue = document.getElementById('columnsValue');
            const cardRadiusSlider = document.getElementById('settingCardRadius');
            const cardRadiusValue = document.getElementById('cardRadiusValue');
            const cardGapSlider = document.getElementById('settingCardGap');
            const cardGapValue = document.getElementById('cardGapValue');
            const cardOpacitySlider = document.getElementById('settingCardOpacity');
            const cardOpacityValue = document.getElementById('cardOpacityValue');
            const styleSelector = document.getElementById('styleSelector');
            const accentColorItem = document.getElementById('accentColorItem');
            const accentColorControl = document.getElementById('accentColorControl');
            const accentColorInput = document.getElementById('settingAccentColor');
            const accentColorValue = document.getElementById('accentColorValue');
            const accentColorDesc = document.getElementById('accentColorDesc');
            const customPaletteItem = document.getElementById('customPaletteItem');
            const customPaletteDesc = document.getElementById('customPaletteDesc');
            const customColorPicker = document.getElementById('customColorPicker');
            const customColorPreview = document.getElementById('customColorPreview');
            const customHexInput = document.getElementById('customHexInput');
            const colorSurface = document.getElementById('colorSurface');
            const colorSurfaceThumb = document.getElementById('colorSurfaceThumb');
            const hueSlider = document.getElementById('hueSlider');
            const themePresetRow = document.getElementById('themePresetRow');
            const backgroundStyleSelector = document.getElementById('backgroundStyleSelector');
            const backgroundImageInput = document.getElementById('settingBackgroundImage');
            const clearBackgroundImageBtn = document.getElementById('clearBackgroundImage');
            const backgroundUploadStatus = document.getElementById('backgroundUploadStatus');
            const backgroundSourceTabs = document.getElementById('backgroundSourceTabs');
            const backgroundSourceDesc = document.getElementById('backgroundSourceDesc');
            const backgroundUrlRow = document.getElementById('backgroundUrlRow');
            const backgroundUrlInput = document.getElementById('settingBackgroundUrl');
            const applyBackgroundUrlBtn = document.getElementById('applyBackgroundUrl');
            const backgroundPreview = document.getElementById('backgroundPreview');
            const backgroundPreviewEmpty = document.getElementById('backgroundPreviewEmpty');
            const backgroundFitSelector = document.getElementById('backgroundFitSelector');
            const backgroundOverlaySlider = document.getElementById('settingBackgroundOverlay');
            const backgroundOverlayValue = document.getElementById('backgroundOverlayValue');
            const downloadModeSelector = document.getElementById('downloadModeSelector');
            const downloadModeDesc = document.getElementById('downloadModeDesc');
            const downloadModeNote = document.getElementById('downloadModeNote');
            const DEFAULT_DESKTOP_BACKGROUND = 'assets/backgrounds/default-desktop.webp';
            const DEFAULT_MOBILE_BACKGROUND = 'assets/backgrounds/default-mobile.webp';

            function normalizeAccentColor(value) {
                return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toUpperCase() : DEFAULTS.accentColor;
            }
            function normalizeCardOpacity(value) {
                const parsed = parseInt(value, 10);
                return Number.isFinite(parsed) ? Math.min(100, Math.max(70, parsed)) : DEFAULTS.cardOpacity;
            }
            function getOnAccentColor(hex) {
                const value = normalizeAccentColor(hex).slice(1);
                const r = parseInt(value.slice(0, 2), 16);
                const g = parseInt(value.slice(2, 4), 16);
                const b = parseInt(value.slice(4, 6), 16);
                return (r * 0.299 + g * 0.587 + b * 0.114) > 176 ? '#111111' : '#FFFFFF';
            }
            function hexToHsv(hex) {
                const value = normalizeAccentColor(hex).slice(1);
                const rgb = [0, 2, 4].map(offset => parseInt(value.slice(offset, offset + 2), 16) / 255);
                const max = Math.max(...rgb);
                const min = Math.min(...rgb);
                const delta = max - min;
                let hue = 0;
                if (delta) {
                    if (max === rgb[0]) hue = 60 * (((rgb[1] - rgb[2]) / delta) % 6);
                    else if (max === rgb[1]) hue = 60 * ((rgb[2] - rgb[0]) / delta + 2);
                    else hue = 60 * ((rgb[0] - rgb[1]) / delta + 4);
                }
                return {
                    h: (hue + 360) % 360,
                    s: max === 0 ? 0 : (delta / max) * 100,
                    v: max * 100
                };
            }
            function hsvToHex(h, s, v) {
                const chroma = (v / 100) * (s / 100);
                const x = chroma * (1 - Math.abs((h / 60) % 2 - 1));
                const m = v / 100 - chroma;
                const channels = h < 60 ? [chroma, x, 0] : h < 120 ? [x, chroma, 0] : h < 180 ? [0, chroma, x] : h < 240 ? [0, x, chroma] : h < 300 ? [x, 0, chroma] : [chroma, 0, x];
                return '#' + channels.map(channel => Math.round((channel + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
            }
            // 标题渐变的第二个色标：由主题色派生出一个对比色。
            // 深色主题色往亮处提，浅色主题色（含夜间模式的纯白）往暗处压，
            // 保证任何主题色下渐变都看得出来。这里在 JS 侧算好再写进 CSS 变量，
            // 避免 color-mix 在部分移动内核的 background-clip 下裁剪不一致。
            function getAccentShiftColor(hex) {
                const hsv = hexToHsv(hex);
                if (hsv.v > 62) {
                    return hsvToHex(hsv.h, Math.min(100, hsv.s * 1.1), Math.max(20, hsv.v - 46));
                }
                return hsvToHex(hsv.h, hsv.s * 0.55, Math.min(100, hsv.v + 34));
            }
            function getSafeBackgroundImage(value) {
                const source = String(value || '').trim();
                if (source.startsWith('data:image/')) return source;
                try {
                    const url = new URL(source);
                    return url.protocol === 'https:' ? url.href : '';
                } catch (error) {
                    return '';
                }
            }
            function hasCustomBackgroundImage() {
                return Boolean(getSafeBackgroundImage(settings.backgroundImage));
            }
            function getDefaultBackgroundPreviewUrl() {
                return window.matchMedia('(max-width: 768px)').matches
                    ? DEFAULT_MOBILE_BACKGROUND
                    : DEFAULT_DESKTOP_BACKGROUND;
            }
            function normalizeBackgroundFit(value) {
                return value === 'contain' ? 'contain' : 'cover';
            }
            function normalizeBackgroundOverlay(value) {
                const parsed = parseInt(value, 10);
                return Number.isFinite(parsed) ? Math.min(92, Math.max(45, parsed)) : DEFAULTS.backgroundOverlay;
            }
            function applyCustomStyle() {
                const selectedAccent = normalizeAccentColor(settings.accentColor);
                settings.backgroundSource = ['default', 'local', 'url'].includes(settings.backgroundSource) ? settings.backgroundSource : 'default';
                const imageUrl = getSafeBackgroundImage(settings.backgroundImage);
                const usesDefaultBackground = settings.backgroundSource === 'default';
                const imageReady = usesDefaultBackground || Boolean(imageUrl);
                const activeBackground = settings.backgroundStyle === 'image' && !imageReady ? 'grid' : settings.backgroundStyle;
                // 图片背景不再锁定调色盘：允许在图片背景下继续使用主题颜色。
                // 目前仅深色模式仍锁定为高对比配色。
                const colorAdjustmentLocked = Boolean(settings.darkMode);
                const activeAccent = settings.darkMode ? '#FFFFFF' : selectedAccent;
                settings.accentColor = selectedAccent;
                document.documentElement.style.setProperty('--site-accent', activeAccent);
                document.documentElement.style.setProperty('--site-on-accent', getOnAccentColor(activeAccent));
                // 标题渐变的第二个色标跟随主题色，因此「标题渐变」开关在任何主题下都有效果。
                document.documentElement.style.setProperty('--site-accent-shift', getAccentShiftColor(activeAccent));
                document.body.classList.toggle('title-gradient-disabled', !settings.titleGradient);
                document.body.classList.toggle('liquid-glass', Boolean(settings.liquidGlass));
                document.querySelectorAll('meta[name="theme-color"]').forEach(meta => {
                    meta.content = settings.darkMode ? '#0D0D0D' : activeAccent;
                });
                accentColorInput.value = selectedAccent;
                accentColorValue.textContent = selectedAccent;
                accentColorInput.disabled = colorAdjustmentLocked;
                accentColorItem.classList.toggle('is-disabled', colorAdjustmentLocked);
                accentColorControl.setAttribute('aria-disabled', String(colorAdjustmentLocked));
                titleGradientToggle.checked = Boolean(settings.titleGradient);
                liquidGlassToggle.checked = Boolean(settings.liquidGlass);
                customPaletteItem.classList.toggle('is-disabled', colorAdjustmentLocked);
                customColorPicker.setAttribute('aria-disabled', String(colorAdjustmentLocked));
                customHexInput.disabled = colorAdjustmentLocked;
                hueSlider.disabled = colorAdjustmentLocked;
                const hsv = hexToHsv(selectedAccent);
                colorSurface.style.setProperty('--picker-hue', String(Math.round(hsv.h)));
                colorSurfaceThumb.style.left = hsv.s + '%';
                colorSurfaceThumb.style.top = (100 - hsv.v) + '%';
                colorSurface.setAttribute('aria-valuetext', `饱和度 ${Math.round(hsv.s)}%，明度 ${Math.round(hsv.v)}%`);
                hueSlider.value = String(Math.round(hsv.h));
                customHexInput.value = selectedAccent;
                customColorPreview.style.background = selectedAccent;
                customPaletteDesc.textContent = colorAdjustmentLocked
                    ? '深色模式下已锁定为高对比配色'
                    : '无需浏览器系统取色器，拖动即可选择颜色';
                const activePreset = settings.colorTheme === 'solid' && selectedAccent === '#111111'
                        ? 'ink'
                        : settings.colorTheme;
                themePresetRow.querySelectorAll('[data-theme-preset]').forEach(btn => {
                    const active = btn.dataset.themePreset === activePreset;
                    btn.classList.toggle('active', active);
                    btn.setAttribute('aria-checked', String(active));
                    btn.disabled = colorAdjustmentLocked;
                });
                accentColorDesc.textContent = settings.darkMode
                    ? '深色模式下已锁定为高对比配色；切回浅色模式后可调整'
                    : '同步应用于卡片、设置、公告、赞助和主按钮';
                document.body.classList.remove('background-plain', 'background-grid', 'background-image');
                document.body.classList.add('background-' + activeBackground);
                settings.backgroundFit = normalizeBackgroundFit(settings.backgroundFit);
                settings.backgroundOverlay = normalizeBackgroundOverlay(settings.backgroundOverlay);
                document.documentElement.style.setProperty('--custom-background-fit', settings.backgroundFit);
                document.documentElement.style.setProperty('--background-image-overlay', String(settings.backgroundOverlay / 100));
                if (activeBackground === 'image') {
                    const safeUrl = usesDefaultBackground ? 'var(--default-background-image)' : 'url("' + imageUrl.replace(/"/g, '%22') + '")';
                    document.documentElement.style.setProperty('--custom-background-image', safeUrl);
                } else {
                    document.documentElement.style.removeProperty('--custom-background-image');
                }
                backgroundStyleSelector.querySelectorAll('.background-style-btn').forEach(btn => {
                    btn.classList.toggle('active', btn.dataset.background === activeBackground);
                });
                clearBackgroundImageBtn.disabled = !imageReady || usesDefaultBackground;
                backgroundSourceTabs.querySelectorAll('[data-background-source]').forEach(btn => {
                    const active = btn.dataset.backgroundSource === settings.backgroundSource;
                    btn.classList.toggle('active', active);
                    btn.setAttribute('aria-checked', String(active));
                });
                backgroundUrlRow.hidden = settings.backgroundSource !== 'url';
                backgroundUrlInput.value = settings.backgroundSource === 'url' && imageReady ? imageUrl : '';
                backgroundSourceDesc.textContent = settings.backgroundSource === 'default'
                    ? '已按设备使用横屏或竖屏默认壁纸；可随时改为本地图片或链接'
                    : settings.backgroundSource === 'url'
                    ? '仅接受公开 HTTPS 图片地址；提交前会检查图片能否加载'
                    : '从本机选择 JPG、PNG 或 WebP 图片';
                backgroundPreview.classList.toggle('has-image', imageReady);
                const previewUrl = usesDefaultBackground ? getDefaultBackgroundPreviewUrl() : imageUrl;
                backgroundPreview.style.backgroundImage = imageReady && (activeBackground === 'image' || backgroundPreview.closest('details').open) ? 'url("' + previewUrl.replace(/"/g, '%22') + '")' : '';
                backgroundPreview.style.backgroundSize = settings.backgroundFit;
                backgroundPreviewEmpty.hidden = imageReady;
                backgroundUploadStatus.textContent = usesDefaultBackground
                    ? '当前使用设备适配的默认壁纸；本地图片文件大小不再限制'
                    : imageReady
                        ? (settings.backgroundSource === 'url' ? '当前使用 HTTPS 图片链接，可随时移除或改为本地图片' : '当前图片仅保存在此浏览器，可随时移除或更换')
                        : '支持 JPG、PNG、WebP';
                backgroundFitSelector.querySelectorAll('[data-background-fit]').forEach(btn => {
                    const active = btn.dataset.backgroundFit === settings.backgroundFit;
                    btn.classList.toggle('active', active);
                    btn.setAttribute('aria-checked', String(active));
                });
                backgroundOverlaySlider.value = settings.backgroundOverlay;
                backgroundOverlayValue.textContent = settings.backgroundOverlay + '%';
            }

            // 打开/关闭面板
            backgroundPreview.closest('details').addEventListener('toggle', applyCustomStyle);
            function openPanel() {
                panel.classList.add('active');
                overlay.classList.add('active');
                document.body.classList.add('modal-open');
            }
            function closePanel() {
                panel.classList.remove('active');
                overlay.classList.remove('active');
                const anyOpen = document.querySelector('.mod-detail-overlay.active, .sponsor-modal-overlay.active, .img-viewer-overlay.active, .announce-panel.active, .announce-panel-overlay.active');
                if (!anyOpen) document.body.classList.remove('modal-open');
            }

            openBtn.addEventListener('click', openPanel);
            closeBtn.addEventListener('click', closePanel);
            overlay.addEventListener('click', closePanel);

            // 应用设置到 UI
            function applySettings() {
                // 自定义主题与背景
                // summary: 这里出错只影响配色，不能拖垮后面的开关和布局
                try { applyCustomStyle(); } catch (e) { console.warn('[sfs] 自定义样式应用失败', e); }

                // 深色模式
                document.body.classList.toggle('dark-mode', settings.darkMode);
                darkModeToggle.checked = settings.darkMode;

                // 动画
                document.documentElement.classList.toggle('motion-off', !settings.animations);
                document.body.classList.toggle('no-animations', !settings.animations);
                animationsToggle.checked = settings.animations;

                // 卡片宽度
                document.documentElement.style.setProperty('--card-min-width', settings.cardWidth + 'px');
                cardWidthSlider.value = settings.cardWidth;
                cardWidthValue.textContent = settings.cardWidth + 'px';

                const grid = document.getElementById('fileGrid');

                // 紧凑模式
                document.body.classList.toggle('compact-mode', settings.compact);
                compactToggle.checked = settings.compact;

                // 图片高度
                document.documentElement.style.setProperty('--card-img-height', settings.imgHeight + 'px');
                const style = document.getElementById('dynamicImgHeightStyle');
                if (style) {
                    style.textContent = '.card-image-wrap { height: ' + settings.imgHeight + 'px !important; }';
                }
                imgHeightSlider.value = settings.imgHeight;
                imgHeightValue.textContent = settings.imgHeight + 'px';

                // 布局风格（先于列数处理，因为布局风格可能覆盖列数）
                document.body.classList.remove('layout-list', 'layout-wide');
                if (settings.layoutStyle !== 'grid') {
                    document.body.classList.add('layout-' + settings.layoutStyle);
                }
                styleSelector.querySelectorAll('.style-btn').forEach(btn => {
                    btn.classList.toggle('active', btn.dataset.style === settings.layoutStyle);
                });

                // 一行显示个数（仅在网格布局下生效）
                if (settings.layoutStyle === 'grid') {
                    if (settings.columns > 0) {
                        // 首选列数只设上限，窄屏自动减少列数。
                        const count = Math.min(5, Math.max(1, Math.floor(settings.columns)));
                        grid.style.gridTemplateColumns = 'repeat(auto-fill, minmax(min(100%, max(220px, (100% - ' + (count - 1) + ' * var(--card-gap)) / ' + count + ')), 1fr))';
                    } else {
                        grid.style.gridTemplateColumns = '';
                    }
                } else {
                    grid.style.gridTemplateColumns = '';
                }
                columnsSlider.value = settings.columns;
                columnsValue.textContent = settings.columns === 0 ? '自动' : settings.columns + '列';

                // 卡片宽度：仅自动列数时可用
                const cardWidthItem = document.getElementById('cardWidthItem');
                const cardWidthDesc = document.getElementById('cardWidthDesc');
                if (settings.columns > 0) {
                    cardWidthSlider.disabled = true;
                    cardWidthItem.style.opacity = '0.5';
                    cardWidthItem.style.pointerEvents = 'none';
                    cardWidthDesc.textContent = '手动列数模式下不可用';
                } else {
                    cardWidthSlider.disabled = false;
                    cardWidthItem.style.opacity = '1';
                    cardWidthItem.style.pointerEvents = 'auto';
                    cardWidthDesc.textContent = '调整卡片大小（仅自动列数时生效）';
                }

                // 卡片圆角
                document.documentElement.style.setProperty('--card-radius', settings.cardRadius + 'px');
                cardRadiusSlider.value = settings.cardRadius;
                cardRadiusValue.textContent = settings.cardRadius + 'px';

                // 卡片间距
                document.documentElement.style.setProperty('--card-gap', settings.cardGap + 'px');
                cardGapSlider.value = settings.cardGap;
                cardGapValue.textContent = settings.cardGap + 'px';

                // 卡片透明度：保留至少 70% 表面不透明度，避免图片背景或深色模式中文字失去对比。
                settings.cardOpacity = normalizeCardOpacity(settings.cardOpacity);
                document.documentElement.style.setProperty('--card-surface-alpha', settings.cardOpacity + '%');
                cardOpacitySlider.value = settings.cardOpacity;
                cardOpacityValue.textContent = settings.cardOpacity + '%';

                // 懒加载
                lazyLoadToggle.checked = settings.lazyLoad;
                window.dispatchEvent(new CustomEvent('sfs-lazy-load', { detail: settings.lazyLoad !== false }));

                // 兼容历史设置，现有下载方式为直链和蓝奏云。
                if (!['direct', 'lanzou'].includes(settings.downloadMode)) {
                    settings.downloadMode = settings.downloadMode === 'manual' ? 'lanzou' : 'direct';
                }
                if (downloadModeSelector) {
                    downloadModeSelector.querySelectorAll('[data-download-mode]').forEach(btn => {
                        const active = btn.dataset.downloadMode === settings.downloadMode;
                        btn.classList.toggle('active', active);
                        btn.setAttribute('aria-checked', String(active));
                    });
                    const messages = {
                        direct: {
                            desc: '通过直链下载 ZIP 文件',
                            note: '部分直链使用 HTTP，若浏览器拦截或下载失败，请切换到蓝奏云。'
                        },
                        lanzou: {
                            desc: '打开原蓝奏云分享页后手动下载',
                            note: '也可以在设置中切换为直链下载。'
                        }
                    };
                    const msg = messages[settings.downloadMode] || messages.direct;
                    downloadModeDesc.textContent = msg.desc;
                    downloadModeNote.textContent = msg.note;
                    window.dispatchEvent(new CustomEvent('sfs-download-mode-change', { detail: settings.downloadMode }));
                }
            }

            // 创建动态样式标签
            const dynamicStyle = document.createElement('style');
            dynamicStyle.id = 'dynamicImgHeightStyle';
            document.head.appendChild(dynamicStyle);

            // 事件绑定
            function saveAccentColor(value) {
                if (settings.darkMode) return;
                settings.accentColor = normalizeAccentColor(value);
                settings.colorTheme = 'solid';
                saveSettings(settings);
                applySettings();
            }

            accentColorInput.addEventListener('input', function() {
                saveAccentColor(this.value);
            });
            // 部分 Android 浏览器只会在关闭系统调色盘后触发 change，因此保留该事件作为回退。
            accentColorInput.addEventListener('change', function() {
                saveAccentColor(this.value);
            });

            function openAccentColorPicker(event) {
                if (event) event.preventDefault();
                if (accentColorInput.disabled) {
                    toast(settings.darkMode
                        ? '深色模式下主题颜色已锁定；切回浅色模式后可调整'
                        : '图片背景下主题颜色已锁定；切回网格或纯色背景后可调整');
                    return;
                }
                try {
                    if (typeof accentColorInput.showPicker === 'function') {
                        accentColorInput.showPicker();
                        return;
                    }
                } catch (error) {
                    // 若浏览器拒绝 showPicker，继续使用原生 click 回退。
                }
                accentColorInput.click();
            }

            accentColorControl.addEventListener('click', openAccentColorPicker);
            accentColorControl.addEventListener('keydown', function(event) {
                if (event.key === 'Enter' || event.key === ' ') openAccentColorPicker(event);
            });

            function updateCustomColorFromSurface(clientX, clientY) {
                if (settings.darkMode) return;
                const rect = colorSurface.getBoundingClientRect();
                const saturation = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
                const brightness = Math.max(0, Math.min(100, (1 - (clientY - rect.top) / rect.height) * 100));
                saveAccentColor(hsvToHex(Number(hueSlider.value), saturation, brightness));
            }
            colorSurface.addEventListener('pointerdown', function(event) {
                event.preventDefault();
                colorSurface.setPointerCapture(event.pointerId);
                updateCustomColorFromSurface(event.clientX, event.clientY);
            });
            colorSurface.addEventListener('pointermove', function(event) {
                if (colorSurface.hasPointerCapture(event.pointerId)) updateCustomColorFromSurface(event.clientX, event.clientY);
            });
            colorSurface.addEventListener('keydown', function(event) {
                const hsv = hexToHsv(settings.accentColor);
                const step = event.shiftKey ? 10 : 2;
                if (event.key === 'ArrowLeft') hsv.s -= step;
                else if (event.key === 'ArrowRight') hsv.s += step;
                else if (event.key === 'ArrowUp') hsv.v += step;
                else if (event.key === 'ArrowDown') hsv.v -= step;
                else return;
                event.preventDefault();
                saveAccentColor(hsvToHex(Number(hueSlider.value), Math.max(0, Math.min(100, hsv.s)), Math.max(0, Math.min(100, hsv.v))));
            });
            hueSlider.addEventListener('input', function() {
                const hsv = hexToHsv(settings.accentColor);
                saveAccentColor(hsvToHex(Number(this.value), hsv.s, hsv.v));
            });
            customHexInput.addEventListener('change', function() {
                const candidate = String(this.value || '').trim();
                if (/^#[0-9a-f]{6}$/i.test(candidate)) saveAccentColor(candidate);
                else {
                    this.value = normalizeAccentColor(settings.accentColor);
                    toast('请输入 #RRGGBB 格式的颜色，例如 #2563EB');
                }
            });
            customHexInput.addEventListener('keydown', function(event) {
                if (event.key === 'Enter') this.blur();
            });
            themePresetRow.querySelectorAll('[data-theme-preset]').forEach(btn => {
                btn.addEventListener('click', function() {
                    // 仅深色模式锁定配色；图片背景不再阻止切换主题预设
                    if (settings.darkMode) return;
                    settings.accentColor = normalizeAccentColor(this.dataset.color);
                    settings.colorTheme = this.dataset.themePreset;
                    saveSettings(settings);
                    applySettings();
                });
            });

            backgroundStyleSelector.querySelectorAll('.background-style-btn').forEach(btn => {
                btn.addEventListener('click', function() {
                    const nextStyle = this.dataset.background;
                    if (nextStyle === 'image' && settings.backgroundSource !== 'default' && !hasCustomBackgroundImage()) {
                        if (settings.backgroundSource === 'url') {
                            backgroundUrlInput.focus();
                            toast('请先粘贴公开 HTTPS 图片地址并点击“应用”');
                        } else {
                            backgroundImageInput.click();
                        }
                        return;
                    }
                    settings.backgroundStyle = nextStyle;
                    saveSettings(settings);
                    applySettings();
                });
            });

            backgroundImageInput.addEventListener('change', function() {
                const file = this.files && this.files[0];
                this.value = '';
                if (!file) return;
                const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
                if (!allowedTypes.includes(file.type)) {
                    toast('请选择 JPG、PNG 或 WebP 图片');
                    return;
                }
                const reader = new FileReader();
                reader.onload = function() {
                    settings.backgroundImage = String(reader.result || '');
                    settings.backgroundSource = 'local';
                    settings.backgroundStyle = 'image';
                    saveSettings(settings);
                    applySettings();
                    toast('已应用自定义背景图片');
                };
                reader.onerror = function() { toast('图片读取失败，请更换后重试'); };
                reader.readAsDataURL(file);
            });

            clearBackgroundImageBtn.addEventListener('click', function() {
                settings.backgroundImage = '';
                settings.backgroundSource = 'default';
                settings.backgroundStyle = 'image';
                saveSettings(settings);
                applySettings();
                toast('已恢复设备适配的默认壁纸');
            });

            backgroundSourceTabs.querySelectorAll('[data-background-source]').forEach(btn => {
                btn.addEventListener('click', function() {
                    settings.backgroundSource = ['default', 'url'].includes(this.dataset.backgroundSource) ? this.dataset.backgroundSource : 'local';
                    if (settings.backgroundSource === 'default') {
                        settings.backgroundImage = '';
                        settings.backgroundStyle = 'image';
                    }
                    saveSettings(settings);
                    applySettings();
                });
            });
            function applyBackgroundUrl() {
                const candidate = getSafeBackgroundImage(backgroundUrlInput.value);
                if (!candidate) {
                    toast('请输入可公开访问的 HTTPS 图片地址');
                    return;
                }
                applyBackgroundUrlBtn.disabled = true;
                applyBackgroundUrlBtn.textContent = '检查中';
                const probe = new Image();
                let settled = false;
                const finish = function(success) {
                    if (settled) return;
                    settled = true;
                    window.clearTimeout(timeout);
                    applyBackgroundUrlBtn.disabled = false;
                    applyBackgroundUrlBtn.textContent = '应用';
                    if (!success) {
                        toast('该图片地址无法加载，请检查链接是否公开可访问');
                        return;
                    }
                    settings.backgroundImage = candidate;
                    settings.backgroundSource = 'url';
                    settings.backgroundStyle = 'image';
                    saveSettings(settings);
                    applySettings();
                    toast('已应用图片链接背景');
                };
                const timeout = window.setTimeout(() => finish(false), 10000);
                probe.onload = () => finish(true);
                probe.onerror = () => finish(false);
                probe.src = candidate;
            }
            applyBackgroundUrlBtn.addEventListener('click', applyBackgroundUrl);
            backgroundUrlInput.addEventListener('keydown', function(event) {
                if (event.key === 'Enter') applyBackgroundUrl();
            });
            backgroundFitSelector.querySelectorAll('[data-background-fit]').forEach(btn => {
                btn.addEventListener('click', function() {
                    settings.backgroundFit = normalizeBackgroundFit(this.dataset.backgroundFit);
                    saveSettings(settings);
                    applySettings();
                });
            });
            backgroundOverlaySlider.addEventListener('input', function() {
                settings.backgroundOverlay = normalizeBackgroundOverlay(this.value);
                saveSettings(settings);
                applySettings();
            });

            darkModeToggle.addEventListener('change', function() {
                settings.darkMode = this.checked;
                saveSettings(settings);
                applySettings();
            });

            animationsToggle.addEventListener('change', function() {
                settings.animations = this.checked;
                saveSettings(settings);
                applySettings();
            });

            titleGradientToggle.addEventListener('change', function() {
                settings.titleGradient = this.checked;
                saveSettings(settings);
                applySettings();
            });

            liquidGlassToggle.addEventListener('change', function() {
                settings.liquidGlass = this.checked;
                saveSettings(settings);
                applySettings();
            });

            cardWidthSlider.addEventListener('input', function() {
                settings.cardWidth = parseInt(this.value);
                saveSettings(settings);
                applySettings();
            });

            compactToggle.addEventListener('change', function() {
                settings.compact = this.checked;
                saveSettings(settings);
                applySettings();
            });

            imgHeightSlider.addEventListener('input', function() {
                settings.imgHeight = parseInt(this.value);
                saveSettings(settings);
                applySettings();
            });

            lazyLoadToggle.addEventListener('change', function() {
                settings.lazyLoad = this.checked;
                saveSettings(settings);
                applySettings();
            });

            columnsSlider.addEventListener('input', function() {
                settings.columns = parseInt(this.value);
                saveSettings(settings);
                applySettings();
            });

            cardRadiusSlider.addEventListener('input', function() {
                settings.cardRadius = parseInt(this.value);
                saveSettings(settings);
                applySettings();
            });

            cardGapSlider.addEventListener('input', function() {
                settings.cardGap = parseInt(this.value);
                saveSettings(settings);
                applySettings();
            });

            cardOpacitySlider.addEventListener('input', function() {
                settings.cardOpacity = normalizeCardOpacity(this.value);
                saveSettings(settings);
                applySettings();
            });

            styleSelector.querySelectorAll('.style-btn').forEach(btn => {
                btn.addEventListener('click', function() {
                    settings.layoutStyle = this.dataset.style;
                    saveSettings(settings);
                    applySettings();
                });
            });

            downloadModeSelector.querySelectorAll('[data-download-mode]').forEach(btn => {
                btn.addEventListener('click', function() {
                    if (this.disabled) return;
                    settings.downloadMode = ['direct', 'lanzou'].includes(this.dataset.downloadMode) ? this.dataset.downloadMode : 'direct';
                    saveSettings(settings);
                    applySettings();
                    if (settings.downloadMode === 'direct') {
                        toast('已选择直链下载，将直接下载 ZIP 文件');
                    }
                });
            });

            // 重置
            resetBtn.addEventListener('click', function() {
                settings = { ...DEFAULTS };
                saveSettings(settings);
                applySettings();
            });

            // 初始化应用设置
            applySettings();

        })();

        /* ============================================
           回到顶部按钮逻辑
           ============================================ */
        (function() {
            'use strict';

            var btn = document.getElementById('backToTopBtn');
            var scrollThreshold = 300;

            var scrollFramePending = false;
            var backToTopVisible = false;

            function toggleVisibility() {
                var shouldShow = window.scrollY > scrollThreshold;
                if (shouldShow === backToTopVisible) return;
                backToTopVisible = shouldShow;
                if (shouldShow) {
                    btn.classList.add('visible');
                } else {
                    btn.classList.remove('visible');
                }
            }

            btn.addEventListener('click', function() {
                window.scrollTo({ top: 0 });
            });

            window.addEventListener('scroll', function() {
                if (scrollFramePending) return;
                scrollFramePending = true;
                window.requestAnimationFrame(function() {
                    scrollFramePending = false;
                    toggleVisibility();
                });
            }, { passive: true });
            toggleVisibility();

        })();

        // 对话框按打开顺序处理键盘操作，关闭上层时将焦点交还给触发按钮。
        (function() {
            const closeActions = {
                modDetailOverlay: () => closeModDetail(),
                imgViewerOverlay: () => closeImgViewer(),
                sponsorModalOverlay: () => closeSponsorModal(),
                dlHistoryOverlay: () => closeDlHistory(),
                blueprintDependencyOverlay: () => closeBlueprintDependency(),
                modDependencyOverlay: () => closeModDependency(),
                settingsPanel: () => document.getElementById('settingsPanelClose').click(),
                announcePanel: () => document.getElementById('announceCloseBtn').click(),
                forumPickerOverlay: () => window.closeForumPicker(),
                forumAccountOverlay: () => window.closeForumAccount(),
                forumAvatarOverlay: () => window.closeForumAvatar(),
                forumManageOverlay: () => window.closeForumManage()
            };
            const stack = [];
            const watch = new MutationObserver(changes => {
                for (const { target } of changes) {
                    const index = stack.findIndex(entry => entry.target === target);
                    if (target.classList.contains('active')) {
                        if (index >= 0) continue;
                        stack.push({ target, before: document.activeElement });
                        const dialog = target.querySelector('[role="dialog"]') || target;
                        dialog.tabIndex = -1;
                        dialog.focus({ preventScroll: true });
                    } else if (index >= 0) {
                        const [entry] = stack.splice(index, 1);
                        if (entry.before && entry.before.isConnected && entry.before.getClientRects().length) {
                            entry.before.focus({ preventScroll: true });
                        }
                    }
                }
            });
            Object.keys(closeActions).forEach(id => watch.observe(document.getElementById(id), {
                attributes: true, attributeFilter: ['class']
            }));
            document.addEventListener('keydown', event => {
                if (event.defaultPrevented || event.isComposing) return;
                if (event.target.matches('img[role="button"]') && ['Enter', ' '].includes(event.key)) {
                    event.preventDefault();
                    event.target.click();
                    return;
                }
                if (!stack.length) return;
                const { target } = stack[stack.length - 1];
                if (event.key === 'Escape') {
                    event.preventDefault();
                    const editor = target.querySelector('#ratingEditor:not([hidden])');
                    if (editor) {
                        closeRatingEditor();
                        document.getElementById('ratingEditBtn').focus();
                    } else closeActions[target.id]();
                } else if (target.id === 'imgViewerOverlay' && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
                    event.preventDefault();
                    changeImg(event.key === 'ArrowLeft' ? -1 : 1);
                } else if (event.key === 'Tab') {
                    const items = Array.from(target.querySelectorAll('button:enabled, a[href], input:enabled, textarea:enabled, summary, select:enabled, [tabindex="0"]'))
                        .filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
                    const first = items[0], last = items[items.length - 1];
                    if (!first) return;
                    if (!items.includes(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
                        event.preventDefault();
                        (event.shiftKey ? last : first).focus();
                    }
                }
            });
        })();
