// ใช้ของใหม่จากเน็ตก่อน ถ้าออฟไลน์ค่อยใช้ของที่เก็บไว้
const CACHE = 'phasadu-v30';
const FILES = ['./', 'index.html', 'style.css', 'js/core.js', 'js/store.js', 'js/sync.js', 'js/app.js', 'icon.svg', 'icon-180.png', 'fonts/sarabun-thai-400-normal.woff2', 'fonts/sarabun-latin-400-normal.woff2', 'manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) return;
  // GitHub Pages ให้เบราว์เซอร์จำไฟล์ไว้ 10 นาที จึงถามของใหม่ทุกครั้ง
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
