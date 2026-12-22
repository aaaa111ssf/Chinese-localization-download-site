const CACHE_VERSION = 'sfs-v28-20261222';
// 首次访问也能保留首页运行需要的文件。图片和可选内容只在访问后缓存。
const PRECACHE = [
  '/', '/style.min.css?v=20261222-4', '/app.min.js?v=20261222-4',
  '/data/data.json?v=20261215-1', '/android-chrome-192x192.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    await Promise.all(PRECACHE.map(url => cache.add(url).catch(() => null)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('sfs-v') && name !== CACHE_VERSION)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/waline-proxy/')) return;

  // 同一个首页按搜索词复用缓存。独立详情页和其他资源仍按各自地址区分。
  const home = url.pathname === '/' || url.pathname === '/index.html';
  const key = home ? '/' : request;
  const cacheFirst = /\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf)$/i.test(url.pathname);
  const cache = caches.open(CACHE_VERSION).catch(() => null);
  const read = () => cache.then(store => store && store.match(key)).catch(() => null);
  event.respondWith((async () => {
    if (cacheFirst) {
      const saved = await read();
      if (saved) return saved;
    }
    let result;
    try {
      result = await fetch(request);
    } catch (error) {
      return (await read()) || Response.error();
    }
    if (result.status >= 500) return (await read()) || result;
    if (result.ok && result.status !== 206) {
      const copy = result.clone();
      event.waitUntil(cache.then(store => store && store.put(key, copy)).catch(() => null));
    }
    return result;
  })());
});
