const CACHE = 'workout-v4';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'figures.js', 'data.js', 'manifest.json', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // sheet calls go straight to the network
  // Network first so updates show up, cache when offline.
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(cc => cc.put(e.request, c)); return r; }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => cs.length ? cs[0].focus() : self.clients.openWindow('./')));
});

// Timers for rest and stretch alerts. The page sends the end times; this keeps running while Android
// pauses the page with the screen off (Chrome lets a service worker wait up to about 5 minutes).
const gen = {};
self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type !== 'alarms') return;
  const g = gen[d.key] = (gen[d.key] || 0) + 1;
  const waits = (d.list || []).filter(a => a.at - Date.now() < 295000).map(a => new Promise(r => setTimeout(r, Math.max(0, a.at - Date.now()))).then(async () => {
    if (gen[d.key] !== g) return; // cancelled or replaced
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (cs.some(c => c.visibilityState === 'visible')) return; // the open page vibrates by itself
    return self.registration.showNotification(a.title, { body: a.body, tag: 'workout-alert', renotify: true, vibrate: d.vibrate, icon: d.icon, badge: d.icon, silent: false });
  }));
  if (waits.length) e.waitUntil(Promise.all(waits));
});
