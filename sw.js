// Service worker: guarda los archivos de la app para que abra sin internet.
// Sube el número de VERSION cuando cambies archivos para forzar la actualización.
const VERSION = 'melodiza-v8';
const FILES = ['./', 'index.html', 'style.css', 'studio.css', 'main.js', 'home.js', 'app.js', 'state.js', 'engine.js', 'fx.js', 'clips.js', 'thumb.js', 'arranger.js', 'session.js', 'editor.js', 'tracksheet.js', 'help.js', 'audio.js', 'export.js', 'storage.js', 'perf.js', 'keys.js', 'midi.js', 'manifest.webmanifest', 'icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // plugins WAM y CDN: red normal
  e.respondWith(
    fetch(e.request, { cache: 'no-store' }).then((r) => {
      const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return r;
    }).catch(() => caches.match(e.request))
  );
});
