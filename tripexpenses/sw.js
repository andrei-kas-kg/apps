// Работа без интернета: все файлы приложения хранятся на устройстве. Список и версию подставляет scripts/build_web.py.
const CACHE = 'tripexpenses-1.13.1-704dcfa7e2';
const FILES = ["./", "app.css", "app.js", "base.css", "config.js", "currencies.js", "db.js", "icon-180.png", "icon-192.png", "icon-512.png", "manifest.webmanifest", "md5.js", "model.js", "report.js", "shell.js", "sync.js", "ui.js", "vendor/pdf.min.js", "vendor/pdf.worker.min.js", "vendor/pdfmake.min.js", "vendor/vfs_roboto.js", "yandex.js", "zip.js"];

/** Один оборвавшийся файл не должен лишать приложение автономной работы — пробуем несколько раз. */
async function save(cache, file) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(new Request(file, { cache: 'reload' }));
      if (!r.ok || r.redirected) throw new Error(`${file}: ${r.status}`);
      return await cache.put(file, r);
    } catch (e) {
      if (i >= 4) throw e;
      await new Promise((ok) => setTimeout(ok, 500 * 2 ** i));
    }
  }
}

self.addEventListener('install', (e) => e.waitUntil(
  caches.open(CACHE).then((c) => Promise.all(FILES.map((f) => save(c, f)))),
));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('tripexpenses-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => {
  if (e.data === 'update') self.skipWaiting();
  // «Все ли файлы на месте?» Недостающие (браузер мог очистить хранилище) докачиваем.
  if (e.data === 'check') e.waitUntil((async () => {
    let error = null;
    try {
      const c = await caches.open(CACHE);
      await Promise.all(FILES.map(async (f) => { if (!(await c.match(f))) await save(c, f); }));
    } catch (x) { error = String(x.message || x); }
    e.ports[0].postMessage({ error });
  })());
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
