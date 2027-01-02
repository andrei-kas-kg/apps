// Работа без интернета: все файлы приложения хранятся на устройстве. Список и версию подставляет scripts/build_web.py.
const CACHE = 'opotracker-0.16.0-11d755e123';
const FILES = ["./", "app/immutable/assets/2.G1cFNpOZ.css", "app/immutable/chunks/BY3XchDT.js", "app/immutable/chunks/Bjy-W4x2.js", "app/immutable/chunks/DkgsdLuY.js", "app/immutable/chunks/apLURzmW.js", "app/immutable/entry/app.Cp27xYqW.js", "app/immutable/entry/start.C2YW_VmM.js", "app/immutable/nodes/0.BfPIFLEQ.js", "app/immutable/nodes/1.ChXlAA4d.js", "app/immutable/nodes/2.DShtj-VD.js", "app/version.json", "favicon.png", "icon-180.png", "icon-192.png", "icon-512.png", "manifest.webmanifest"];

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
  for (const k of await caches.keys()) if (k.startsWith('opotracker-') && k !== CACHE) await caches.delete(k);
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
// Нажатие на напоминание открывает задачу.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const [c] = await self.clients.matchAll({ type: 'window' });
    if (!c) return self.clients.openWindow('./');
    await c.focus();
    c.postMessage({ openTask: e.notification.data });
  })());
});
