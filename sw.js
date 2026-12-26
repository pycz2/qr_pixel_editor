// Keeps a copy of the page for work without the internet. Fresh files from the network always win.
const CACHE = 'qr-cells-1';
const FILES = [
  './', 'icon.svg', 'css/style.css', 'vendor/preact-htm.js', 'vendor/jsQR.js',
  'js/main.js', 'js/store.js', 'js/pack.js', 'js/lesson.js', 'js/image.js',
  'js/qr/tables.js', 'js/qr/gf.js', 'js/qr/layout.js', 'js/qr/encode.js', 'js/qr/decode.js',
  'js/ui/grid.js', 'js/ui/parts.js', 'js/ui/result.js', 'js/ui/side.js', 'js/ui/lesson.js',
  'js/i18n/index.js', ...['en', 'zh', 'hi', 'es', 'ar', 'fr', 'bn', 'pt', 'id', 'ur', 'ru'].map((l) => `js/i18n/${l}.js`),
];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error()));
});
