// Shows notifications when Mesh is closed. It caches nothing, so updates always load fresh.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

async function show() {
  let notes = [];
  try {
    const sub = await self.registration.pushManager.getSubscription();
    const r = await fetch('/api/push/pull', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub && sub.endpoint }) });
    if (r.ok) notes = await r.json();
  } catch { /* offline or logged out: show the general message */ }
  if (!notes.length) notes = [{ id: 0, title: 'Mesh', body: 'Something needs your attention. Tap to open.', link: 'today' }];
  await Promise.all(notes.map(n => self.registration.showNotification(n.title, { body: n.body, tag: 'mesh-' + n.id, icon: '/icon-192.png', badge: '/icon-192.png', data: { link: n.link } })));
}
self.addEventListener('push', e => e.waitUntil(show()));

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = '/#' + ((e.notification.data && e.notification.data.link) || 'today');
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0];
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    try { await open.navigate(url); } catch { await self.clients.openWindow(url); }
  })());
});
