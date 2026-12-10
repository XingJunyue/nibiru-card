/* 尼比鲁 PWA：页面走网络优先（保证拿到最新版），带版本号的静态资源缓存优先；视频（分段请求）不缓存；v6q：脚步 / 跳跃音效（两个小文件）安装时预缓存 v6r：走路 / 跑步样本更清脆（音频 URL 参数换 v6r，避免缓存旧声）
   自动更新：每次部署只改 VERSION → sw.js 字节变化 → 浏览器装新 SW → skipWaiting + clients.claim → 页面收到 controllerchange 后自动刷新一次 */
const VERSION = 'v6u';
const CACHE = 'nibiru-' + VERSION;
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/', '/manifest.webmanifest', '/assets/sfx/steps.ogg?v6u', '/assets/sfx/steps.m4a?v6u'])).catch(() => {})); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || r.headers.has('range')) return;
  const u = new URL(r.url);
  if (u.origin !== location.origin || u.pathname.endsWith('.mp4') || u.pathname.endsWith('.webm')) return;
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).then(res => { const c = res.clone(); caches.open(CACHE).then(k => k.put('/', c)); return res; }).catch(() => caches.match('/')));
    return;
  }
  if (!u.search) {   /* 没带版本号的资源：网络优先，离线时用缓存 */
    e.respondWith(fetch(r).then(res => { if (res.ok && res.type === 'basic') { const c = res.clone(); caches.open(CACHE).then(k => k.put(r, c)); } return res; }).catch(() => caches.match(r)));
    return;
  }
  e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => {
    if (res.ok && res.type === 'basic') { const c = res.clone(); caches.open(CACHE).then(k => k.put(r, c)); }
    return res;
  })));
});
