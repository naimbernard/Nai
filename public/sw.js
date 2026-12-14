/* JFM service worker (V15.2): shows alerts when JFM is closed, and opens JFM when one is tapped.
   It also clears the old V13 caches that used to live at this address; V13 now lives at /v13/. Nothing is cached. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('jfm-')) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'JFM', { body: d.body || 'You have a new notification.', icon: 'favicon.ico', badge: 'favicon.ico', tag: d.tag || 'jfm', data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil((async () => {
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) if (c.url.startsWith(self.location.origin)) { await c.focus(); if ('navigate' in c) await c.navigate(url); return; }
    await self.clients.openWindow(url);
  })());
});
