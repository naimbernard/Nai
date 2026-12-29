/* JFM service worker (V20.5): the one worker for the whole site.
   Until V20.4 two workers took turns at the same address (Angular's for updates and offline start, this one for alerts),
   each replacing the other, which could leave an older version showing. Now this file loads Angular's worker and adds
   the alerts, so there is only ever one. It also clears the old V13 caches; V13 lives at /v13/. */
importScripts('./ngsw-worker.js');
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('jfm-')) await caches.delete(k);
})()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'JFM', { body: d.body || 'You have a new notification.', icon: '/icon-192.png', badge: '/badge-96.png',
    tag: d.tag || 'jfm', renotify: true, silent: false, vibrate: d.urgent ? [200, 100, 200, 100, 400] : [200, 100, 200], requireInteraction: !!d.urgent, timestamp: Date.now(), data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil((async () => {
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) if (c.url.startsWith(self.location.origin)) { await c.focus(); if ('navigate' in c) await c.navigate(url); return; }
    await self.clients.openWindow(url);
  })());
});
