(function() {
            'use strict';
            // summary: 控制台打个版本号，出问题先看线上是不是最新版
            console.info('%c[sfs] 前端版本 20261126-wall1', 'color:#888');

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
            /* ---------- 分类分组：严格两类（涂装包 / 自定义部件） ----------
               说明：数据层仍保留 engine/function/entertain/skin 等细分 category，
               这里只做「大类 -> 细分」的映射，因此细分信息不会丢失，后续想重新暴露很方便。 */
            const CATEGORY_GROUPS = {
                all: {
                    key: 'all',
                    label: '全部',
                    eyebrow: 'ALL MODS',
                    title: '全部模组',
                    desc: '站内全部汉化模组，包含涂装包与自定义部件。',
                    icon: '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
                    match: function() { return true; }
                },
                skin: {
                    key: 'skin',
                    label: '涂装包',
                    eyebrow: 'TEXTURE PACKS',
                    title: '涂装包',
                    desc: '替换火箭与部件外观的涂装、国旗与标志贴图，放入 Textures Packs/ 目录使用。',
                    icon: '<path d="M12 3a9 9 0 1 0 0 18 2 2 0 0 0 2-2 2 2 0 0 1 2-2h1a4 4 0 0 0 4-4 9 9 0 0 0-9-10Z"/><circle cx="7.5" cy="11.5" r="1.1"/><circle cx="11" cy="7.5" r="1.1"/><circle cx="15.5" cy="9" r="1.1"/>',
                    match: function(c) { return c === 'skin'; }
                },
                parts: {
                    key: 'parts',
                    label: '自定义部件',
                    eyebrow: 'CUSTOM PARTS',
                    title: '自定义部件',
                    desc: '新增发动机、功能性部件与娱乐性部件，放入 Parts/ 目录使用。',
                    icon: '<path d="m21 8-9 5-9-5 9-5 9 5Z"/><path d="m3 8 9 5 9-5M12 13v9"/>',
                    match: function(c) { return c === 'engine' || c === 'function' || c === 'entertain'; }
                }
            };
            const CATEGORY_ORDER = ['all', 'skin', 'parts'];

            function getCategoryGroup(key) {
                return CATEGORY_GROUPS[key] || CATEGORY_GROUPS.all;
            }
            function fileMatchesCategory(file, key) {
                if (!file) return false;
                return getCategoryGroup(key).match(String(file.category || '').toLowerCase());
            }

            let currentCategory = 'all';
            let searchKeyword = '';
            let currentSort = 'default'; // default | date
            let viewerImages = [];
            let viewerIndex = 0;
            let activeRatingMod = '';
            let activeRating = { average: 0, count: 0, myScore: 0 };
            let pendingRating = 0;
            let ratingSubmitting = false;
            let ratingRequestId = 0;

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
                dlHistory = JSON.parse(localStorage.getItem(DL_HISTORY_KEY)) || [];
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
                'https://cdn.jsdmirror.cn/gh/aaaa111ssf/images@main',      // 国内jsDelivr镜像(主)
                'https://testingcf.jsdelivr.net/gh/aaaa111ssf/images@main', // jsDelivr国内节点
                'https://gh-proxy.com/https://raw.githubusercontent.com/aaaa111ssf/images/main',  // GitHub代理
                'https://ghfast.top/https://raw.githubusercontent.com/aaaa111ssf/images/main',    // GitHub代理
                'https://ghproxy.net/https://raw.githubusercontent.com/aaaa111ssf/images/main',   // GitHub代理
                'https://cdn.jsdelivr.net/gh/aaaa111ssf/images@main',       // jsDelivr全球
                'https://cloudflare-b2.a2107478976.workers.dev'             // B2兜底
            ];
            const IMG_TIMEOUT_MS = 3200;
            const MAX_IMG_MIRROR_ATTEMPTS = 3;

            /* ---------- 图片加载超时回退（慢则自动换源） ---------- */
            function armImgTimeout(img) {
                if (img._imgTimer) clearTimeout(img._imgTimer);
                img._imgTimer = setTimeout(function() {
                    img._imgTimer = null;
                    // 已成功加载则跳过
                    if (img.complete && img.naturalWidth > 0) return;
                    window.handleImgError(img);
                }, IMG_TIMEOUT_MS);
            }

            function armAllImgTimeouts() {
                document.querySelectorAll('.lazy-img').forEach(function(img) {
                    if (img.src && !img.complete) armImgTimeout(img);
                });
            }

            /* ---------- 图片加载失败/超时回退 ---------- */
            function showImgPlaceholder(img) {
                const wrap = img.parentElement;
                if (!wrap) return;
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
                img.onerror = null;

                // 尝试CDN镜像回退
                const currentSrc = img.src || '';
                let mirrorIdx = parseInt(img.dataset.mirrorIdx || '0', 10);

                // 根据当前src自动识别所在镜像，避免重复尝试同一镜像
                const found = CDN_MIRRORS.findIndex(function(m) { return currentSrc.indexOf(m) === 0; });
                if (found !== -1) mirrorIdx = found;

                // 仅尝试有限的备用镜像，避免移动网络下对多个代理反复发起请求。
                const attempts = parseInt(img.dataset.attempts || '0', 10);
                const nextMirrorIdx = mirrorIdx + 1;
                if (attempts >= MAX_IMG_MIRROR_ATTEMPTS || nextMirrorIdx >= CDN_MIRRORS.length) {
                    showImgPlaceholder(img);
                    return;
                }

                // 提取文件名（最后一个 / 之后的部分）
                const fileName = currentSrc.substring(currentSrc.lastIndexOf('/') + 1);
                if (!fileName) {
                    showImgPlaceholder(img);
                    return;
                }
                img.dataset.attempts = String(attempts + 1);
                img.dataset.mirrorIdx = String(nextMirrorIdx);
                img.src = CDN_MIRRORS[nextMirrorIdx] + '/' + fileName;
                img.onerror = function() { window.handleImgError(img); };
                armImgTimeout(img);
            };

            /* ---------- 图片加载完成移除骨架屏 ---------- */
            window.openQQGroup = function(uin) {
                var isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
                if (isMobile) {
                    window.location.href = 'mqqapi://card/show_pslcard?src_type=internal&version=1&uin=' + uin + '&card_type=group&source=qrcode';
                } else {
                    try {
                        navigator.clipboard.writeText(uin);
                    } catch(e) {}
                    alert('群号 ' + uin + ' 已复制到剪贴板，请在QQ中搜索添加');
                }
            };
            window.handleImgLoad = function(img) {
                if (img._imgTimer) { clearTimeout(img._imgTimer); img._imgTimer = null; }
                var wrap = img.closest('.card-image-wrap');
                if (wrap) {
                    wrap.style.setProperty('--shimmer-done', '1');
                    wrap.classList.add('img-loaded');
                }
            }

            /* ---------- 工具 ---------- */
            // summary: 弹窗全关掉后解除整页锁定
            function checkAndRemoveModalOpen() {
                const anyActive = document.querySelector(
                    '.modal-overlay.active, .img-viewer-overlay.active, .mod-detail-overlay.active, .sponsor-modal-overlay.active, .dl-history-overlay.active, .blueprint-dependency-overlay.active, .settings-panel.active, .settings-panel-overlay.active, .announce-panel.active, .announce-panel-overlay.active'
                );
                if (!anyActive) document.body.classList.remove('modal-open');
            }

            // summary: 兜底——锁定状态卡住时整页点不动，这里自动松开
            function clearStuckModalOpen() {
                if (!document.body.classList.contains('modal-open')) return;
                const active = document.querySelector(
                    '.modal-overlay.active, .img-viewer-overlay.active, .mod-detail-overlay.active, .sponsor-modal-overlay.active, .dl-history-overlay.active, .blueprint-dependency-overlay.active, .settings-panel.active, .announce-panel.active'
                );
                if (!active) document.body.classList.remove('modal-open');
            }
            document.addEventListener('visibilitychange', function () {
                if (!document.hidden) setTimeout(clearStuckModalOpen, 120);
            });
            window.addEventListener('pageshow', function () { setTimeout(clearStuckModalOpen, 120); });
            window.addEventListener('load', function () { setTimeout(clearStuckModalOpen, 1500); });

            /* ---------- 图片懒加载 ---------- */
            let imgObserver;
            if ('IntersectionObserver' in window) {
                imgObserver = new IntersectionObserver((entries, obs) => {
                    entries.forEach(entry => {
                        if (entry.isIntersecting) {
                            const img = entry.target;
                            const src = img.dataset.src;
                            if (src) {
                                img.decoding = 'async';
                                img.src = src;
                                armImgTimeout(img);
                                const markLoaded = function() {
                                    if (img.naturalWidth > 0) {
                                        img.classList.add('loaded');
                                        window.handleImgLoad(img);
                                    }
                                };
                                if (img.complete) markLoaded();
                                else img.addEventListener('load', markLoaded, { once: true });
                                img.removeAttribute('data-src');
                            }
                            obs.unobserve(img);
                        }
                    });
                }, { rootMargin: '240px 0px', threshold: 0.01 });
            } else {
                imgObserver = null;
            }

            function observeLazyImages() {
                if (!imgObserver) {
                    document.querySelectorAll('img[data-src]').forEach(img => {
                        img.src = img.dataset.src;
                        img.loading = 'lazy';
                        img.classList.add('loaded');
                        img.removeAttribute('data-src');
                    });
                    return;
                }
                document.querySelectorAll('img[data-src]').forEach(img => imgObserver.observe(img));
            }

            /* ---------- 下载方式与 Android 安装助手 ---------- */
            const SITE_SETTINGS_KEY = 'sfs_site_settings';
            const INSTALLER_SCHEME = 'sfsmodinstaller://install';
            // 2026-11-14 起取消直链域名白名单：数据里的直链换成 alist.nasyt.top，
            // 旧白名单（nasyt.dpdns.org / 两个 IP）全部判否，导致每条都退回蓝奏云。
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
                        navigator.clipboard.writeText(pwd);
                        return true;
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
                    + `<span class="pwd-badge-hint">蓝奏云下载需输入，点此可复制</span>`
                    + `</div>`;
            }
            window.copyPwdToClipboard = function(pwd) {
                const ok = copyLanzouPwd(pwd);
                toast(ok ? '提取码已复制，去蓝奏云页面粘贴即可' : '复制失败，请手动输入提取码');
                return false;
            };

            function getDownloadMode() {
                // 'auto'（自动安装）尚未完成、按钮已禁用，这里把历史遗留的 'auto' 也当作 'direct'。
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
            function isAllowedInstallerSource(parsed) {
                return parsed.protocol === 'http:' || parsed.protocol === 'https:';
            }

            function getAutoInstallPayload(file) {
                const installType = String(file && file.installType || '').toLowerCase();
                const installUrl = String(file && file.installUrl || '').trim();
                const sha256 = String(file && file.sha256 || '').trim();
                if (!file || !file.name || !installUrl || !['parts', 'textures'].includes(installType)) return null;
                try {
                    if (!isAllowedInstallerSource(new URL(installUrl))) return null;
                } catch (e) {
                    return null;
                }
                if (sha256 && !/^[a-f0-9]{64}$/i.test(sha256)) return null;
                return { installType, installUrl, sha256 };
            }

            function buildInstallerUrl(file, payload) {
                const params = new URLSearchParams({
                    name: String(file.name).slice(0, 120),
                    url: payload.installUrl,
                    type: payload.installType
                });
                if (payload.sha256) params.set('sha256', payload.sha256.toLowerCase());
                return INSTALLER_SCHEME + '?' + params.toString();
            }

            function isAndroidBrowser() {
                return /Android/i.test(navigator.userAgent || '');
            }

            function getDownloadLabel(file, fallbackLabel) {
                const mode = getDownloadMode();
                const hasDirectLink = Boolean(getAutoInstallPayload(file));
                // 'auto'（自动安装）已下线，getDownloadMode() 只可能返回 direct / lanzou。
                if (mode === 'direct') return hasDirectLink ? '直链下载' : '蓝奏云下载';
                return '蓝奏云下载';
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
                    desc: escapeHtml(blueprint.desc || '暂无蓝图说明'),
                    size: escapeHtml(blueprint.size || '未知'),
                    date: escapeHtml(blueprint.date || ''),
                    format: escapeHtml(blueprint.format || '蓝图 ZIP'),
                    tags: Array.isArray(blueprint.tags) ? blueprint.tags : []
                };
                const validImages = getValidImages(blueprint);
                const requirements = getBlueprintRequirements(blueprint);
                const tagsHtml = safe.tags.map(tag => `<span class="tag">${escapeHtml(tag)}</span>`).join('');
                const requirementHtml = requirements.length
                    ? requirements.map(requirement => `<span class="blueprint-requirement-chip">${svgIcon('box')}需要：${escapeHtml(requirement.name)}</span>`).join('')
                    : `<span class="blueprint-requirement-chip">${svgIcon('info')}无额外模组依赖</span>`;
                const imageHtml = validImages.length
                    ? `<div class="card-image-wrap blueprint-image-wrap"><img src="${escapeHtml(validImages[0])}" alt="${safe.name}预览图" class="lazy-img loaded" data-icon="archive" data-mirror-idx="0" loading="eager" decoding="async" onerror="handleImgError(this)" onload="handleImgLoad(this)"></div>`
                    : `<div class="card-image-wrap card-image-placeholder blueprint-image-wrap"><div class="card-image-fallback"><span class="fallback-icon">${svgIcon('archive')}</span><span class="fallback-text">暂无预览</span></div></div>`;

                return `
                    <article class="file-card blueprint-card">
                        ${imageHtml}
                        <div class="card-body">
                            <div class="card-title">${safe.name}</div>
                            <div class="card-subtitle"><span class="card-inline-meta">${svgIcon('tag')}类型：${safe.format}</span></div>
                            <div class="card-tags">${tagsHtml}</div>
                            <div class="card-desc">${safe.desc}</div>
                            <div class="blueprint-card-requirements">${requirementHtml}</div>
                            <div class="card-meta-boxes">
                                <div class="meta-box">${svgIcon('box')}<span>大小: ${safe.size}</span></div>
                                <div class="meta-box">${svgIcon('calendar')}<span>日期: ${safe.date}</span></div>
                            </div>
                            ${getPwdBadgeHtml(blueprint)}
                        </div>
                        <div class="card-actions">
                            <div class="card-actions-secondary"></div>
                            <div class="card-actions-primary">
                                <button type="button" class="btn btn-detail" onclick="openBlueprintDependency('${safe.id}', event)">${svgIcon('info')}<span>所需模组</span></button>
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
                armAllImgTimeouts();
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
                closeBlueprintDependency();
                if (openExternalDownload(url)) addDlHistory('蓝图 · ' + (blueprint.name || '未命名蓝图'));
            };

            window.openRequiredMod = function(name) {
                closeBlueprintDependency();
                const modsNav = document.querySelector('.nav-item[data-page="mods"]');
                if (modsNav) modsNav.click();
                const searchInput = document.getElementById('searchInput');
                if (searchInput) searchInput.value = name;
                searchKeyword = name;
                renderFiles();
                window.scrollTo({ top: 0, behavior: 'smooth' });
            };

            function updateDownloadLabels() {
                document.querySelectorAll('[data-download-label]').forEach(label => {
                    const index = Number(label.dataset.downloadLabel);
                    label.textContent = getDownloadLabel(files[index], label.dataset.manualLabel);
                });
            }

            window.addEventListener('sfs-download-mode-change', updateDownloadLabels);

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
                const payload = getAutoInstallPayload(file);
                // 走蓝奏云时先把提取码放进剪贴板：用户跳过去可直接粘贴，
                // 完全绕开「记住/手打 3 位小写字母」以及连错 3 次锁页 15 分钟的风险。
                // 必须在 openExternalDownload 之前调用。
                const pwd = getLanzouPwd(file);
                let pwdCopied = false;
                function goLanzou() {
                    logDownload(index);
                    if (pwd && !pwdCopied) {
                        pwdCopied = copyLanzouPwd(pwd);
                    }
                    openExternalDownload(file.link);
                }

                if (mode === 'lanzou') {
                    goLanzou();
                    return false;
                }

                if (mode === 'direct') {
                    if (payload) {
                        logDownload(index);
                        openExternalDownload(payload.installUrl);
                    } else {
                        toast('此资源未配置安全直链，已改用蓝奏云下载');
                        goLanzou();
                    }
                    return false;
                }

                if (!payload) {
                    toast('此资源未配置安全直链，已改用蓝奏云下载');
                    goLanzou();
                    return false;
                }

                // ↓↓↓ 以下为「自动安装」模式的实现。2026-10-04 该模式尚未完成、
                // 设置里的按钮已 disabled，getDownloadMode() 也不会再返回 'auto'，
                // 所以这段目前**不可达**，保留是为了将来启用时不必重写。
                // auto 模式：非 Android 浏览器无法处理安装助手协议，回落直链下载，保证文件可达。
                if (!isAndroidBrowser()) {
                    toast('当前浏览器不支持自动安装，已改用直链下载');
                    logDownload(index);
                    openExternalDownload(payload.installUrl);
                    return false;
                }

                let appOpened = false;
                const markOpened = () => { appOpened = true; };
                window.addEventListener('pagehide', markOpened, { once: true });
                document.addEventListener('visibilitychange', function onVisibilityChange() {
                    if (document.visibilityState === 'hidden') appOpened = true;
                    document.removeEventListener('visibilitychange', onVisibilityChange);
                });
                logDownload(index);
                // 用当前页跳转唤起自定义协议：未安装助手时浏览器会留在本页，
                // 不再像 window.open 那样弹出一个空白的无标题标签页。
                location.href = buildInstallerUrl(file, payload);
                window.setTimeout(() => {
                    if (!appOpened && document.visibilityState === 'visible') {
                        toast('未检测到安装助手，请先安装 SFS 汉化模组安装助手，已改用直链下载');
                        // 定时回调里 window.open 会被浏览器拦截，必须用当前页导航触发下载。
                        location.href = payload.installUrl;
                    }
                }, 1600);
                return false;
            };

            /* ---------- 渲染：主卡片（截图风格） ---------- */
            function createModCard(file, index) {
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
                const slug = toSlug(file.name || '');
                // 依赖提示：声明了前置模组且依赖功能开启时，卡片上展示依赖徽章
                const requirements = getDepsEnabled(file) ? getModRequirements(file) : [];
                const depsHtml = requirements.length
                    ? `<div class="blueprint-card-requirements">${requirements.map(r => `<span class="blueprint-requirement-chip">${svgIcon('box')}依赖：${escapeHtml(r.name)}</span>`).join('')}</div>`
                    : '';

                let imageHtml = '';
                if (validImages.length > 0) {
                    const enableThumbs = window.matchMedia('(min-width: 641px)').matches;
                    const thumbs = enableThumbs ? validImages.slice(1, 3) : [];
                    const moreCount = enableThumbs && validImages.length > 3 ? validImages.length - 3 : 0;
                    const thumbsHtml = thumbs.length ? `
                        <div class="card-image-gallery" onclick="event.stopPropagation()">
                            ${thumbs.map((img, i) => `<img data-src="${escapeHtml(img)}" decoding="async" onclick="openImgViewer(${index}, ${i+1})" alt="${escapeHtml(safe.name)}缩略图${i+1}" class="lazy-img" onerror="this.style.display='none'; this.onerror=null;">`).join('')}
                            ${moreCount ? `<span style="color:#fff;font-size:0.7rem;padding:4px 6px;background:rgba(0,0,0,0.4);border-radius:4px;white-space:nowrap;">+${moreCount}</span>` : ''}
                        </div>
                    ` : '';
                    const eagerCount = window.matchMedia('(max-width: 640px)').matches ? 1 : 3;
                    const isAboveFold = index < eagerCount;
                    const fetchPriority = index === 0 ? 'fetchpriority="high"' : '';
                    imageHtml = `
                        <div class="card-image-wrap" onclick="openModDetail(${index})">
                            <img ${isAboveFold ? 'src' : 'data-src'}="${escapeHtml(validImages[0])}" alt="${safe.name}预览图" class="lazy-img" data-icon="${icon}" data-mirror-idx="0" decoding="async" onerror="handleImgError(this)" onload="handleImgLoad(this)" ${isAboveFold ? `loading="eager" ${fetchPriority}` : 'loading="lazy"'}>
                            ${thumbsHtml}
                        </div>
                    `;
                } else {
                    imageHtml = `
                        <div class="card-image-wrap card-image-placeholder" onclick="openModDetail(${index})">
                            <div class="card-image-fallback">
                                <span class="fallback-icon">${svgIcon(icon)}</span>
                                <span class="fallback-text">暂无预览</span>
                            </div>
                        </div>
                    `;
                }

                return `
                    <div class="file-card" onclick="openModDetail(${index})" style="cursor:pointer;">
                        ${imageHtml}
                        <div class="card-body">
                            <div class="card-title">${safe.name}</div>
                            <div class="card-subtitle">
                                <span class="card-inline-meta">${svgIcon('user')}作者: ${safe.author}</span>
                                <span class="card-inline-meta">${svgIcon('tag')}版本: ${safe.version}</span>
                            </div>
                            <div class="card-tags">${tagsHtml}</div>
                            ${depsHtml}
                            <div class="card-desc">${safe.desc}</div>
                            <div class="card-meta-boxes">
                                <div class="meta-box">${svgIcon('box')}<span>大小: ${safe.size}</span></div>
                                <div class="meta-box">${svgIcon('calendar')}<span>日期: ${safe.date}</span></div>
                            </div>
                            ${getPwdBadgeHtml(file)}
                        </div>
                        <div class="card-actions">
                            <div class="card-actions-secondary">
                                <button class="btn btn-share" aria-label="分享 ${safe.name}" title="分享模组" onclick="event.stopPropagation(); shareModLink(${index})">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z"/></svg>
                                </button>
                            </div>
                            <div class="card-actions-primary">
                                <button class="btn btn-detail" onclick="event.stopPropagation(); openModDetail(${index})">${svgIcon('info')}<span>详情</span></button>
                                <button type="button" class="btn btn-download" onclick="return handleModDownload(${index}, event)">${svgIcon('download')}<span data-download-label="${index}" data-manual-label="蓝奏云下载">${getDownloadLabel(file, '蓝奏云下载')}</span></button>
                            </div>
                        </div>
                    </div>
                `;
            }

            /* ---------- 渲染：推荐卡片（无结果） ---------- */
            function createCompactCard(file, index) {
                const validImages = getValidImages(file);
                const safe = {
                    name: escapeHtml((file.name || '').replace(/<br>/gi, ' ')),
                    author: escapeHtml((file.author || 'UP').slice(0,6)),
                    version: escapeHtml(file.version || 'v1.0'),
                    compat: escapeHtml(file.compat || '1.5.x+'),
                    link: escapeHtml(file.link || '#'),
                    type: file.type || 'default'
                };
                const icon = typeIconNames[safe.type] || typeIconNames.default;
                const img = validImages.length > 0
                    ? `<div class="sug-img-wrap"><img data-src="${escapeHtml(validImages[0])}" data-icon="${icon}" class="lazy-img" alt="${safe.name}预览图" data-mirror-idx="0" onerror="handleImgError(this)" onload="handleImgLoad(this)"></div>`
                    : `<div class="sug-img-wrap card-image-placeholder"><div class="card-image-fallback"><span class="fallback-icon">${svgIcon(icon)}</span><span class="fallback-text">暂无预览</span></div></div>`;
                return `
                    <div class="suggestion-card">
                        ${img}
                        <div class="sug-body">
                            <div class="sug-name">${safe.name}</div>
                            <div class="sug-meta">
                                <span class="sug-badge">${safe.version}</span>
                                <span class="sug-badge">${safe.compat}</span>
                            </div>
                            <div class="sug-extra">
                                <span>作者: ${safe.author}</span>
                            </div>
                            ${getPwdBadgeHtml(file, { compact: true })}
                        </div>
                        <button type="button" class="sug-btn" onclick="return handleModDownload(${index}, event)"><span data-download-label="${index}" data-manual-label="蓝奏云下载">${getDownloadLabel(file, '蓝奏云下载')}</span></button>
                    </div>
                `;
            }

            // summary: 只给前 8 张卡片加入场动画，其余直接显示，少一点重绘
            function applyEnterAnim(container, offset) {
                const lite = document.documentElement.classList.contains('lite');
                container.querySelectorAll('.file-card').forEach(function (card, i) {
                    const idx = offset + i;
                    if (idx < 8 && !lite) {
                        card.style.setProperty('--card-enter-delay', (idx * 0.03) + 's');
                    } else {
                        card.style.setProperty('--card-enter-delay', '0s');
                        card.style.animation = 'none';
                        card.style.opacity = '1';
                    }
                });
            }

            // summary: 等下一帧再渲染下一批卡片，别让主线程一口气干到底
            const scheduleChunk = window.requestAnimationFrame
                ? function (fn) { window.requestAnimationFrame(fn); }
                : function (fn) { window.setTimeout(fn, 16); };

            /* ---------- 主渲染 ---------- */
            function renderFiles() {
                const grid = document.getElementById('fileGrid');
                const noResults = document.getElementById('noResults');
                const tutorialSection = document.getElementById('tutorialSection');
                const gridLoading = document.getElementById('gridLoading');
                gridLoading.classList.add('hidden');

                if (currentCategory === 'tutorial') {
                    grid.style.display = 'none';
                    noResults.classList.remove('show');
                    tutorialSection.style.display = 'block';
                    document.getElementById('totalCount').textContent = '教程';
                    return;
                } else {
                    tutorialSection.style.display = 'none';
                }

                noResults.classList.remove('show');
                const rawQuery = searchKeyword.trim();
                const lowerFilter = rawQuery.toLowerCase();
                let visibleCount = 0;

                /* 标签搜索：#开头则在tags中查找 */
                const isTagSearch = rawQuery.startsWith('#');
                const tagQuery = isTagSearch ? rawQuery.slice(1).toLowerCase() : '';

                /* 拼音首字母逐字符匹配（简化版） */
                function matchPinyinInitials(name, query) {
                    if (!query || !name) return false;
                    let qi = 0;
                    for (let ni = 0; ni < name.length && qi < query.length; ni++) {
                        if (name[ni].toLowerCase() === query[qi]) {
                            qi++;
                        }
                    }
                    return qi === query.length;
                }

                /* 使用 DocumentFragment 批量构建卡片，减少回流 */
                const cardsHtml = [];

                const sortedFiles = sortFiles(files);

                sortedFiles.forEach((file, sortedIndex) => {
                    const matchCategory = fileMatchesCategory(file, currentCategory);
                    let matchSearch = false;
                    if (isTagSearch) {
                        matchSearch = tagQuery && Array.isArray(file.tags) && file.tags.some(t => t.toLowerCase().includes(tagQuery));
                    } else if (lowerFilter) {
                        const searchText = fileSearchIndex.get(file) || '';
                        matchSearch = searchText.includes(lowerFilter) || matchPinyinInitials(file.name || '', lowerFilter);
                    } else {
                        matchSearch = true;
                    }
                    if (matchCategory && matchSearch) {
                        visibleCount++;
                        const index = fileIndexMap.get(file);
                        cardsHtml.push(createModCard(file, index));
                    }
                });

                /* 先渲染一屏，剩下的分帧补上，老手机不会一次性卡住 */
                renderSeq++;
                const mySeq = renderSeq;
                const isLite = document.documentElement.classList.contains('lite');
                const chunkSize = isLite ? 12 : 24;

                if (cardsHtml.length) {
                    grid.style.display = 'grid';
                    grid.innerHTML = cardsHtml.slice(0, chunkSize).join('');
                    armAllImgTimeouts();
                    applyEnterAnim(grid, 0);
                    observeLazyImages();

                    let cursor = chunkSize;
                    const appendChunk = function () {
                        if (mySeq !== renderSeq || cursor >= cardsHtml.length) return;
                        const next = cardsHtml.slice(cursor, cursor + chunkSize);
                        cursor += chunkSize;
                        grid.insertAdjacentHTML('beforeend', next.join(''));
                        armAllImgTimeouts();
                        applyEnterAnim(grid, cursor - next.length);
                        observeLazyImages();
                        scheduleChunk(appendChunk);
                    };
                    if (cursor < cardsHtml.length) scheduleChunk(appendChunk);
                } else {
                    grid.innerHTML = '';
                    grid.style.display = 'none';
                }

                document.getElementById('totalCount').textContent = visibleCount;

                if (visibleCount === 0) {
                    noResults.classList.add('show');
                    const suggestions = files.filter(f => fileMatchesCategory(f, currentCategory)).slice(0, 5);
                    noResults.innerHTML = `
                        <div style="text-align:center;margin-bottom:30px;">
                            <div class="no-results-icon">${svgIcon('search')}</div>
                            <div style="font-size:1.2rem;color:#111;font-weight:700;">没有找到匹配的文件</div>
                            <div style="color:#666;margin-top:8px;">请尝试其他关键词，或浏览以下热门推荐</div>
                        </div>
                        <div class="suggestion-grid">
                            ${suggestions.map(file => createCompactCard(file, files.indexOf(file))).join('')}
                        </div>
                    `;
                }

                observeLazyImages();
            }

            /* ---------- 事件绑定 ---------- */
            document.getElementById('searchInput').addEventListener('input', function(e) {
                searchKeyword = e.target.value;
                // 输入过程只在用户短暂停顿后重新构建卡片，避免移动端逐字符刷新整张列表。
                if (searchRenderTimer) clearTimeout(searchRenderTimer);
                searchRenderTimer = window.setTimeout(function() {
                    searchRenderTimer = 0;
                    renderFiles();
                }, 120);
            });

            /* ---------- 分类导航（涂装包 / 自定义部件） ---------- */
            const categoryNav = document.getElementById('categoryNav');
            const categoryTabs = categoryNav
                ? Array.prototype.slice.call(categoryNav.querySelectorAll('.category-tab'))
                : [];

            function updateCategoryHead(key) {
                const group = getCategoryGroup(key);
                const eyebrowEl = document.getElementById('categoryEyebrow');
                const titleEl = document.getElementById('categoryTitle');
                const descEl = document.getElementById('categoryDesc');
                const iconEl = document.getElementById('categoryHeadIcon');
                if (eyebrowEl) eyebrowEl.textContent = group.eyebrow;
                if (titleEl) titleEl.textContent = group.title;
                if (descEl) descEl.textContent = group.desc;
                if (iconEl) {
                    iconEl.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + group.icon + '</svg>';
                }
            }

            function isModsPageActive() {
                const nav = document.querySelector('.nav-item[data-page="mods"]');
                return !nav || nav.classList.contains('active');
            }

            /* 分类导航 / 分类页头 仅在「模组」页显示 */
            function syncCategoryChrome() {
                const onMods = isModsPageActive();
                const navEl = document.getElementById('categoryNav');
                const headEl = document.getElementById('categoryHead');
                if (navEl) navEl.style.display = onMods ? '' : 'none';
                if (headEl) headEl.style.display = onMods ? '' : 'none';
            }

            function ensureModsPage() {
                const modsNav = document.querySelector('.nav-item[data-page="mods"]');
                if (modsNav && !modsNav.classList.contains('active')) modsNav.click();
            }

            /* 分类同步到 URL hash，便于直接分享 / 直达某一分类页 */
            function updateCategoryHash(key) {
                try {
                    const next = (key === 'all') ? '' : '#' + key;
                    if (window.location.hash !== next) {
                        window.history.replaceState(null, '', window.location.pathname + window.location.search + next);
                    }
                } catch (e) { /* 忽略：部分环境不支持 history */ }
            }

            function applyCategory(key, options) {
                const opts = options || {};
                const group = getCategoryGroup(key);
                currentCategory = group.key;
                categoryTabs.forEach(function(tab) {
                    const on = tab.dataset.category === group.key;
                    tab.classList.toggle('active', on);
                    tab.setAttribute('aria-pressed', on ? 'true' : 'false');
                });
                updateCategoryHead(group.key);
                if (!opts.skipHash) updateCategoryHash(group.key);
                syncCategoryChrome();
                if (!opts.skipRender) renderFiles();
            }

            // 分类标签点击
            categoryTabs.forEach(function(tab) {
                tab.addEventListener('click', function(e) {
                    e.preventDefault();
                    const key = this.dataset.category;
                    ensureModsPage();
                    applyCategory(key);
                });
            });

            // 排序下拉菜单
            const sortDropdown = document.getElementById('sortDropdown');
            const sortToggle = document.getElementById('sortToggle');
            const sortToggleText = document.getElementById('sortToggleText');
            if (sortDropdown && sortToggle) {
                sortToggle.addEventListener('click', function(e) {
                    e.stopPropagation();
                    sortDropdown.classList.toggle('open');
                    this.setAttribute('aria-expanded', sortDropdown.classList.contains('open'));
                });
                document.querySelectorAll('.dropdown-item[data-sort]').forEach(item => {
                    item.addEventListener('click', function(e) {
                        e.preventDefault();
                        e.stopPropagation();
                        document.querySelectorAll('.dropdown-item[data-sort]').forEach(i => i.classList.remove('active'));
                        this.classList.add('active');
                        currentSort = this.dataset.sort;
                        sortToggleText.textContent = this.textContent;
                        sortDropdown.classList.remove('open');
                        sortToggle.setAttribute('aria-expanded', 'false');
                        renderFiles();
                    });
                });
            }

            // 点击空白处收起排序下拉
            document.addEventListener('click', function() {
                if (sortDropdown && sortDropdown.classList.contains('open')) {
                    sortDropdown.classList.remove('open');
                    if (sortToggle) sortToggle.setAttribute('aria-expanded', 'false');
                }
            });

            document.querySelectorAll('.tutorial-tab').forEach(tab => {
                tab.addEventListener('click', function() {
                    document.querySelectorAll('.tutorial-tab').forEach(t => t.classList.remove('active'));
                    this.classList.add('active');
                    document.querySelectorAll('.tutorial-content').forEach(c => c.classList.remove('active'));
                    document.getElementById('tutorial-' + this.dataset.tutorial).classList.add('active');
                });
            });

            // 顶部导航栏切换
            document.querySelectorAll('.nav-item').forEach(item => {
                item.addEventListener('click', function(e) {
                    e.preventDefault();
                    document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
                    this.classList.add('active');
                    const page = this.dataset.page;
                    const grid = document.getElementById('fileGrid');
                    const tutorialSection = document.getElementById('tutorialSection');
                    const aboutPage = document.getElementById('aboutPage');
                    const blueprintPage = document.getElementById('blueprintPage');
                    const toolbar = document.querySelector('.toolbar');
                    const footer = document.querySelector('.footer');
                    if (page === 'mods') {
                        grid.style.display = 'grid';
                        tutorialSection.style.display = 'none';
                        aboutPage.style.display = 'none';
                        blueprintPage.style.display = 'none';
                        if (toolbar) toolbar.style.display = 'flex';
                        if (footer) footer.style.display = 'grid';
                    } else if (page === 'blueprints') {
                        grid.style.display = 'none';
                        tutorialSection.style.display = 'none';
                        aboutPage.style.display = 'none';
                        blueprintPage.style.display = 'block';
                        if (toolbar) toolbar.style.display = 'none';
                        if (footer) footer.style.display = 'grid';
                        renderBlueprints();
                    } else if (page === 'tutorial') {
                        grid.style.display = 'none';
                        tutorialSection.style.display = 'block';
                        aboutPage.style.display = 'none';
                        blueprintPage.style.display = 'none';
                        if (toolbar) toolbar.style.display = 'flex';
                        if (footer) footer.style.display = 'grid';
                    } else if (page === 'about') {
                        grid.style.display = 'none';
                        tutorialSection.style.display = 'none';
                        aboutPage.style.display = 'block';
                        blueprintPage.style.display = 'none';
                        if (toolbar) toolbar.style.display = 'flex';
                        if (footer) footer.style.display = 'grid';
                    }
                    // 分类导航 / 分类页头 只在「模组」页出现
                    syncCategoryChrome();
                });
            });

            /* ---------- 标题作者链接：跳转至关于我们 ---------- */
            const titleAuthorLink = document.getElementById('titleAuthorLink');
            if (titleAuthorLink) {
                titleAuthorLink.addEventListener('click', function(e) {
                    e.preventDefault();
                    e.stopPropagation();
                    const aboutNav = document.querySelector('.nav-item[data-page="about"]');
                    if (aboutNav) aboutNav.click();
                });
            }

            /* ---------- 开屏弹窗（不再提示） ---------- */
            let entryModalShown = false;
            const ENTRY_SEEN_KEY = 'sfs_entry_modal_seen';
            function showModal() {
                if (entryModalShown || localStorage.getItem('hideEntryModal') === 'true' || sessionStorage.getItem(ENTRY_SEEN_KEY) === 'true') return;
                const modal = document.getElementById('entryModal');
                if (!modal) return;
                // 等弹窗真的要显示时才锁页面，避免这段空窗期整页点不动
                setTimeout(() => {
                    modal.classList.add('active');
                    document.body.classList.add('modal-open');
                }, 650);
                entryModalShown = true;
            }

            window.closeModal = function() {
                const checkbox = document.getElementById('dontShowAgain');
                if (checkbox && checkbox.checked) {
                    localStorage.setItem('hideEntryModal', 'true');
                }
                try { sessionStorage.setItem(ENTRY_SEEN_KEY, 'true'); } catch (e) {}
                document.getElementById('entryModal').classList.remove('active');
                checkAndRemoveModalOpen();
            };

            window.addEventListener('load', function() {
                showModal();
            });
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
                    `<div class="detail-section"><h4>预览图</h4><div class="mod-detail-gallery">${validImages.map((img,i)=>`<img data-src="${escapeHtml(img)}" alt="${escapeHtml(file.name||'模组')}预览图${i+1}" data-icon="${icon}" class="lazy-img" data-mirror-idx="0" loading="lazy" decoding="async" onclick="openImgViewer(${index},${i})" onerror="handleImgError(this)" onload="handleImgLoad(this)">`).join('')}</div></div>` : '';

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
                            <h2>${escapeHtml(modName)}</h2>
                            <div class="header-tags">${tags}</div>
                        </div>
                    </div>
                    <div class="mod-detail-body">
                        ${getPwdBadgeHtml(file)}
                        <div class="detail-section"><h4>简介</h3><p>${escapeHtml(file.desc || '暂无描述')}</p></div>
                        <div class="detail-section"><h4>信息</h3><div class="detail-info-grid">${detailInfoHtml}</div></div>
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
                    </div>
                    <div class="mod-detail-footer">
                        <button onclick="closeModDetail()" class="detail-btn detail-btn-secondary">${svgIcon('close')}<span>关闭</span></button>
                        <button onclick="shareModLink(${index})" class="detail-btn detail-btn-share">${svgIcon('share')}<span>分享</span></button>
                        <button type="button" class="detail-btn detail-btn-primary" onclick="return handleModDownload(${index}, event)">${svgIcon('download')}<span data-download-label="${index}" data-manual-label="蓝奏云下载">${getDownloadLabel(file, '蓝奏云下载')}</span></button>
                    </div>
                `;
                document.getElementById('modDetailOverlay').classList.add('active');
                document.body.classList.add('modal-open');
                observeLazyImages();
                // 加载只读评分摘要
                loadRating(modName);
            };

            window.closeModDetail = function() {
                ratingRequestId += 1;
                activeRatingMod = '';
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
                        ratingSubmitting = false;
                        renderRatingEditor();
                        const msgEl = document.getElementById('detailRatingMsg');
                        const reason = e && e.message && /[\u4e00-\u9fff]/.test(e.message) ? e.message : '评分提交失败，请稍后重试';
                        if (msgEl) msgEl.textContent = reason;
                    });
            };

            /* ---------- 轻提示 ---------- */
            function toast(msg) {
                let t = document.getElementById('sfsToast');
                if (!t) {
                    t = document.createElement('div');
                    t.id = 'sfsToast';
                    t.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,.8);color:#fff;padding:10px 18px;border-radius:20px;font-size:13px;z-index:99999;opacity:0;transition:opacity .3s;pointer-events:none;max-width:80vw;text-align:center';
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
                document.getElementById('imgViewerImg').src = viewerImages[viewerIndex];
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
            const NUDGE_KEY = 'sfs_nudge_state';
            const sponsorImageList = [
                "/sponsor-qr-v2.png"
            ];
            // 网络挂了也要能打开赞助窗口，用这份兜底内容
            const FALLBACK_SPONSOR = {
                headline: '如果这里帮到了你',
                intro: '站里的模组都是业余时间挑、翻、打包的，全部免费提供。觉得这里省了时间，可以扫码支持一下，金额随意。',
                tiers: [
                    { amount: 0.01, title: '一分钱' },
                    { amount: 0.5, title: '五毛' },
                    { amount: 1, title: '一块' },
                    { amount: 5, title: '五块' },
                    { amount: 7.8, title: '七块八' },
                    { amount: 10, title: '十块' }
                ],
                tierNote: '扫码后自己填金额，多少都是心意。',
                links: [],
                qrcodes: [{ label: '微信扫码 · 金额自填', img: sponsorImageList[0] }],
                wall: [],
                wallEmptyText: '还没有赞助者，你可以是第一个。',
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
                const tiers = Array.isArray(cfg.tiers) ? cfg.tiers : [];
                const links = (Array.isArray(cfg.links) ? cfg.links : []).filter(l => l && l.url);
                const qrs = Array.isArray(cfg.qrcodes) ? cfg.qrcodes : [];
                const wall = Array.isArray(cfg.wall) ? cfg.wall : [];

                // summary: 金额都很小的档位用六宫格排，别整成一长串卡片
                const compactTiers = tiers.length > 0 && tiers.every(t => Number(t.amount) <= 10);
                const tiersHtml = !tiers.length ? '' : (compactTiers
                    ? `<div class="sponsor-tiers chips">${tiers.map(t => `
                        <div class="sponsor-chip"><b>¥${escapeHtml(t.amount)}</b><span>${escapeHtml(t.title || '')}</span></div>`).join('')}</div>`
                    : `<div class="sponsor-tiers">${tiers.map(t => `
                        <div class="sponsor-tier">
                            <div class="sponsor-tier-amount">¥${escapeHtml(t.amount)}</div>
                            <div>
                                <div class="sponsor-tier-title">${escapeHtml(t.title)}</div>
                                <div class="sponsor-tier-desc">${escapeHtml(t.desc)}</div>
                            </div>
                        </div>`).join('')}</div>`);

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
                    ${tiersHtml}
                    ${cfg.tierNote ? `<p class="sponsor-tier-note">${escapeHtml(cfg.tierNote)}</p>` : ''}
                    ${links.length ? `<div class="sponsor-actions">${links.map(l => `
                        <a class="sponsor-btn ${l.primary ? 'primary' : ''}" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer" data-sponsor-link>${escapeHtml(l.label)}</a>`).join('')}</div>` : ''}
                    ${qrs.length ? `<div class="sponsor-qrs">${qrs.map(q => `
                        <div class="sponsor-qr">
                            <img src="${escapeHtml(q.img)}" alt="${escapeHtml(q.label || '赞助码')}" loading="lazy" decoding="async" data-qr="${escapeHtml(q.img)}">
                            <span>${escapeHtml(q.label || '')}</span>
                        </div>`).join('')}</div>` : ''}
                    <div class="sponsor-wall">
                        <div class="sponsor-wall-title">赞助者名单</div>
                        ${wall.length
                            ? `<div class="sponsor-wall-list">${wall.map(w => `<span class="sponsor-wall-item">${escapeHtml(w.name)}${w.amount ? ' · ¥' + escapeHtml(w.amount) : ''}</span>`).join('')}</div>`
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

            function loadSponsor() {
                fetch('data/sponsor.json?v=20261126-wall1', { cache: 'no-cache' })
                    .then(r => r.ok ? r.json() : null)
                    .then(data => {
                        if (!data) return;
                        // 赞助名单和赞助开关无关，先渲染
                        renderSponsorWall(data);
                        if (data.enabled === false) return;
                        sponsorData = data;
                        try { localStorage.setItem(SPONSOR_CACHE_KEY, JSON.stringify(data)); } catch (e) {}
                        // 窗口开着就顺手刷新一下内容
                        if (document.getElementById('sponsorModalOverlay').classList.contains('active')) renderSponsor();
                    })
                    .catch(function () {});
            }

            // 关于页面的赞助名单，数据取自 sponsor.json 的 wall
            function renderSponsorWall(cfg) {
                const box = document.getElementById('sponsorWallList');
                if (!box) return;
                const list = Array.isArray(cfg && cfg.wall) ? cfg.wall.filter(w => w && w.name) : [];
                if (!list.length) {
                    box.innerHTML = '<div class="sponsor-wall-empty">'
                        + escapeHtml((cfg && cfg.wallEmptyText) || '还没有赞助者，你可以是第一个。')
                        + '</div>';
                    return;
                }
                const card = function (name, meta, initial) {
                    return '<div class="sponsor-wall-card">'
                        + '<span class="sponsor-wall-avatar">' + escapeHtml(initial || String(name).slice(0, 1)) + '</span>'
                        + '<span class="sponsor-wall-main">'
                        + '<span class="sponsor-wall-name">' + escapeHtml(name) + '</span>'
                        + (meta ? '<span class="sponsor-wall-amount">' + escapeHtml(meta) + '</span>' : '')
                        + '</span></div>';
                };
                const named = list.filter(w => !w.anonymous);
                const anon = list.filter(w => w.anonymous);
                let html = named.map(function (w) {
                    const money = (w.amount === null || w.amount === undefined || w.amount === '') ? '' : '¥' + w.amount;
                    const meta = [money, w.date].filter(Boolean).join(' · ');
                    return card(w.name, meta);
                }).join('');
                // 匿名合并成一张，别让墙上全是「匿名」
                if (anon.length) html += card('匿名赞助者', anon.length > 1 ? '× ' + anon.length : '', '匿');
                box.innerHTML = html;
            }

            function openSponsorModal() {
                renderSponsor();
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

            // 下载过几次后，右下角轻提示一次，不做弹窗轰炸
            function showSponsorNudge() {
                if (document.getElementById('sponsorNudge')) return;
                const el = document.createElement('div');
                el.id = 'sponsorNudge';
                el.className = 'sponsor-nudge';
                el.innerHTML = '<div class="sponsor-nudge-text">下载还顺利吗？站里的模组全部免费，觉得有用可以扫码支持一下。</div>' +
                    '<button class="sponsor-nudge-btn" type="button">支持一下</button>' +
                    '<button class="sponsor-nudge-close" type="button" aria-label="关闭">&times;</button>';
                document.body.appendChild(el);
                el.querySelector('.sponsor-nudge-btn').addEventListener('click', function () {
                    el.remove();
                    openSponsorModal();
                });
                el.querySelector('.sponsor-nudge-close').addEventListener('click', function () {
                    document.getElementById('sponsorNudge').remove();
                });
                setTimeout(function () {
                    const cur = document.getElementById('sponsorNudge');
                    if (cur) cur.remove();
                }, 12000);
            }

            function maybeSponsorNudge() {
                let st = {};
                try { st = JSON.parse(localStorage.getItem(NUDGE_KEY) || '{}') || {}; } catch (e) {}
                if (st.off) return;
                st.count = (st.count || 0) + 1;
                // 每 8 次下载、且距上次提示超过 5 天才提示一次
                const due = st.count % 8 === 0 && Date.now() - (st.lastAt || 0) > 5 * 864e5;
                if (due) st.lastAt = Date.now();
                try { localStorage.setItem(NUDGE_KEY, JSON.stringify(st)); } catch (e) {}
                if (due) showSponsorNudge();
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
                fileIndexMap = new Map();
                fileSearchIndex = new WeakMap();
                dateSortedFiles = null;
                files.forEach(function(file, index) {
                    fileIndexMap.set(file, index);
                    fileSearchIndex.set(file, ((file.name || '') + ' ' + (file.desc || '') + ' ' + (Array.isArray(file.tags) ? file.tags.join(' ') : '')).toLowerCase());
                });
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

            /* ---------- 首屏：支持直接用 URL hash 进入某个分类页（#skin / #parts） ---------- */
            (function bootstrapCategoryFromHash() {
                const raw = String(window.location.hash || '').replace(/^#/, '').toLowerCase();
                if (!raw || !CATEGORY_GROUPS[raw] || raw === 'all') {
                    applyCategory('all', { skipHash: true, skipRender: true });
                    return;
                }
                applyCategory(raw, { skipHash: true, skipRender: true });
            })();

            // 优先从本地缓存读取并立即渲染
            let cacheLoaded = false;
            try {
                const cacheRaw = localStorage.getItem('sfs_data_cache');
                if (cacheRaw) {
                    setFiles(JSON.parse(cacheRaw));
                    renderFiles();
                    cacheLoaded = true;
                }
            } catch (e) {
                console.warn('缓存读取失败:', e);
            }

            fetch('data/data.json?v=20261108-cache1', { cache: 'no-cache' })
                .then(response => {
                    if (!response.ok) throw new Error('HTTP ' + response.status);
                    return response.json();
                })
                .then(data => {
                    const newVersion = JSON.stringify(data);
                    const oldVersion = localStorage.getItem('sfs_data_version');
                    if (newVersion !== oldVersion || !cacheLoaded) {
                        setFiles(data);
                        renderFiles();
                        try {
                            localStorage.setItem('sfs_data_cache', JSON.stringify(data));
                            localStorage.setItem('sfs_data_version', newVersion);
                        } catch (e) {
                            console.warn('缓存写入失败:', e);
                        }
                    }
                })
                .catch(err => {
                    console.error('数据加载失败:', err);
                    if (!cacheLoaded) {
                        handleDataError();
                    }
                });

            fetch('data/blueprints.json?v=20261108-cache1', { cache: 'no-cache' })
                .then(response => {
                    if (!response.ok) throw new Error('HTTP ' + response.status);
                    return response.json();
                })
                .then(data => {
                    setBlueprints(data);
                    renderBlueprints();
                })
                .catch(err => {
                    console.warn('蓝图数据加载失败:', err);
                    setBlueprints([]);
                    renderBlueprints();
                });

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
                // 下载完顺手判断要不要出一次赞助轻提示
                maybeSponsorNudge();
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
                backgroundStyle: 'image',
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
                const readIds = JSON.parse(localStorage.getItem(ANNOUNCE_KEY) || '[]');
                const hasUnread = announcements.length > readIds.length;
                const badge = document.getElementById('announceBadge');
                if (hasUnread) badge.classList.add('show');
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
                fetch('data/announce.json?v=20261101-perf1', { cache: 'no-cache' })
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

            // 先放一条默认公告，网络回来后再被真实数据覆盖
            renderAnnouncements([
                {
                    type: 'info',
                    title: '欢迎使用汉化模组站',
                    content: '本站提供 Spaceflight Simulator 汉化模组下载，所有模组仅供学习交流。如遇问题请加QQ群 923038827 反馈。',
                    date: '2026-07-11'
                }
            ]);
            loadAnnounce();

            function openAnnouncePanel() {
                document.getElementById('announcePanel').classList.add('active');
                document.getElementById('announcePanelOverlay').classList.add('active');
                document.body.classList.add('modal-open');
                const badge = document.getElementById('announceBadge');
                badge.classList.remove('show');
                const list = document.getElementById('announceList');
                const count = list.querySelectorAll('.announce-item').length;
                localStorage.setItem(ANNOUNCE_KEY, JSON.stringify(Array.from({length: count}, (_, i) => i)));
            }
            function closeAnnouncePanel() {
                document.getElementById('announcePanel').classList.remove('active');
                document.getElementById('announcePanelOverlay').classList.remove('active');
                // 检查是否还有其他弹窗/面板打开
                const anyOpen = document.querySelector('.modal-overlay.active, .mod-detail-overlay.active, .sponsor-modal-overlay.active, .img-viewer-overlay.active, .settings-panel.active, .settings-panel-overlay.active');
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
                // 目前仅黑夜模式仍锁定为高对比配色。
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
                    ? '黑夜模式下已锁定为高对比配色'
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
                    ? '黑夜模式下已锁定为高对比配色；切回浅色模式后可调整'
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
                    : '从本机选择 JPG、PNG 或 WebP 图片；文件大小不再限制';
                backgroundPreview.classList.toggle('has-image', imageReady);
                const previewUrl = usesDefaultBackground ? getDefaultBackgroundPreviewUrl() : imageUrl;
                backgroundPreview.style.backgroundImage = imageReady ? 'url("' + previewUrl.replace(/"/g, '%22') + '")' : '';
                backgroundPreview.style.backgroundSize = settings.backgroundFit;
                backgroundPreviewEmpty.hidden = imageReady;
                backgroundUploadStatus.textContent = usesDefaultBackground
                    ? '当前使用设备适配的默认壁纸；本地图片文件大小不再限制'
                    : imageReady
                        ? (settings.backgroundSource === 'url' ? '当前使用 HTTPS 图片链接，可随时移除或改为本地图片' : '当前图片仅保存在此浏览器，可随时移除或更换')
                        : '支持 JPG、PNG、WebP；文件大小不再限制';
                backgroundFitSelector.querySelectorAll('[data-background-fit]').forEach(btn => {
                    const active = btn.dataset.backgroundFit === settings.backgroundFit;
                    btn.classList.toggle('active', active);
                    btn.setAttribute('aria-checked', String(active));
                });
                backgroundOverlaySlider.value = settings.backgroundOverlay;
                backgroundOverlayValue.textContent = settings.backgroundOverlay + '%';
            }

            // 打开/关闭面板
            function openPanel() {
                panel.classList.add('active');
                overlay.classList.add('active');
                document.body.classList.add('modal-open');
            }
            function closePanel() {
                panel.classList.remove('active');
                overlay.classList.remove('active');
                const anyOpen = document.querySelector('.modal-overlay.active, .mod-detail-overlay.active, .sponsor-modal-overlay.active, .img-viewer-overlay.active, .announce-panel.active, .announce-panel-overlay.active');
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

                // 黑夜模式
                document.body.classList.toggle('dark-mode', settings.darkMode);
                darkModeToggle.checked = settings.darkMode;

                // 动画
                if (settings.animations) {
                    document.body.classList.remove('no-animations');
                } else {
                    document.body.classList.add('no-animations');
                }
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
                        grid.style.gridTemplateColumns = 'repeat(' + settings.columns + ', 1fr)';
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

                // 下载方式：直链已恢复（临时 IP 源），恢复三值校验。
                if (!['direct', 'lanzou'].includes(settings.downloadMode)) {
                    // 'auto'（自动安装）尚未完成，按钮已禁用；这里再兜一层，
                    // 防止旧 localStorage 里残留的 'auto' 让 UI 显示成选中一个灰按钮。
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
                            desc: '从固定 HTTPS 直链直接下载 ZIP 文件',
                            note: '直链下载会在浏览器中直接获取文件；未配置安全直链的资源将回退到蓝奏云。'
                        },
                        lanzou: {
                            desc: '打开原蓝奏云分享页后手动下载',
                            note: '也可以在设置中切换为直链下载。'
                        }
                    };
                    // 'auto' 已被禁用（按钮 disabled + 上面强制降级），
                    // 正常只会是 direct / lanzou；兜底防止 messages[...] 读到 undefined。
                    const msg = messages[settings.downloadMode] || messages.direct;
                    downloadModeDesc.textContent = msg.desc;
                    downloadModeNote.textContent = msg.note;
                    window.dispatchEvent(new Event('sfs-download-mode-change'));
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
                        ? '黑夜模式下主题颜色已锁定；切回浅色模式后可调整'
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
                    // 仅黑夜模式锁定配色；图片背景不再阻止切换主题预设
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
                window.scrollTo({ top: 0, behavior: 'smooth' });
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
