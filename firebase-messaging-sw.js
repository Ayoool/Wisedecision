// Shows Wise Decision alerts. Separate from sw.js, upload to the same folder as app.html.
self.addEventListener('push', function (e) {
    var p = {};
    try { p = e.data.json(); } catch (x) {}
    var d = p.data || {};
    e.waitUntil(self.registration.showNotification(d.title || 'Wise Decision',
        { body: d.body || '', icon: 'logo.png', badge: 'logo.png', tag: d.tag }));
});
self.addEventListener('notificationclick', function (e) {
    e.notification.close();
    e.waitUntil(clients.openWindow('app.html'));
});
