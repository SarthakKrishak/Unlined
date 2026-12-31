// Lets the site open without a connection. Pages are not kept here, only the app itself.
// The site is asked first, so a new version is used from the next time the app is opened. If the answer takes
// long the saved copy opens instead, and the new version is fetched meanwhile and offered in the app.
const BUILD = '__BUILD__', FILES = ['__FILES__'], KEEP = 3;
const cacheName = `unlined-${BUILD}`;
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(cacheName).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: f.startsWith('/build/') ? 'default' : 'reload' })))));
});
self.addEventListener('activate', (e) => {
  // A tab may still run an older version and ask for its parts, so the last few are kept.
  e.waitUntil(caches.keys().then((l) => Promise.all(l.filter((k) => k.startsWith('unlined-')).sort().slice(0, -KEEP).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
const newest = async (key) => { const l = (await caches.keys()).filter((k) => k.startsWith('unlined-')).sort().reverse(); for (const k of l) { const r = await (await caches.open(k)).match(key); if (r) return r; } };
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname === '/version.json' || u.pathname === '/sw.js') return;
  if (e.request.mode === 'navigate') {
    if (u.pathname !== '/') return;
    e.respondWith((async () => {
      // Someone who reloads, or presses “Update now”, wants the newest version and gets more time for it.
      const again = e.request.isReloadNavigation || e.request.cache !== 'default';
      const saved = newest('/'), slow = new Promise((ok) => setTimeout(ok, again ? 6000 : 1000));
      const net = fetch(e.request).then((r) => (r.ok ? r : Promise.reject(new Error(String(r.status)))));
      net.catch(() => {});
      return (await Promise.race([net.catch(() => null), slow])) ?? (await saved) ?? net;
    })());
  } else if (u.pathname.startsWith('/build/') || u.pathname.startsWith('/icons/')) {
    // What is in /build/ never changes under its name. The icons can, so those of an older version only help out offline.
    const icon = u.pathname.startsWith('/icons/');
    e.respondWith((async () => {
      const hit = icon ? await (await caches.open(cacheName)).match(u.pathname) : await newest(u.pathname);
      if (hit) return hit;
      const r = await fetch(e.request).catch(async (err) => { const old = icon && (await newest(u.pathname)); if (old) return old; throw err; });
      if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(cacheName).then((c) => c.put(u.pathname, copy))); }
      return r;
    })());
  } else e.respondWith(fetch(e.request).catch(async () => (await newest(u.pathname)) ?? Response.error()));
});
