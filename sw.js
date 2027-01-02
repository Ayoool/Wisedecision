// Wise Decision service worker — lets the app open with no internet.
// Network first (you always get your latest deploy while online), saved copy when the network is down or slow (>4 s).
// v236: every file is saved separately (one missing file no longer breaks the whole install), the Firebase
//       scripts are saved, query strings (?v=, ?action=) are ignored when matching, and files from the script
//       CDNs are saved as they are used.

const CACHE = 'wd-shell-v303';

const PRECACHE = [
    './', './index.html', './app.html', './verify.html', './manifest.json', './login-bg.jpg',
    './style.css', './script.js', './perf-patch.js', './bugfix-patch.js', './offline-patch.js', './offline-login-patch.js',
    './features-patch.js', './superadmin-patch.js', './activation-patch.js', './superadmin-tools-patch.js',
    './pos-mode-patch.js', './storeplans-patch.js', './staff-sidebar-patch.js', './manager-role-patch.js',
    './extras-patch.js', './payments-patch.js', './banner-fix-patch.js', './auth-patch.js', './email-auth-patch.js',
     './store-orders-patch.js', './phone-vendor-patch.js', './phone-sale-patch.js',
    './materials-patch.js', './materials-polish-patch.js', './phone-extras-patch.js', './phone-dashboard-patch.js',
    './fashion-patch.js', './fashion-layaway-patch.js', './fashion-reserve-patch.js', './fashion-categories-patch.js',
    './fashion-barcode-patch.js', './store-logo-patch.js', './receipt-qr-patch.js', './superadmin-qr-toggle-patch.js',
    './login-analytics-patch.js', './auto-lock-patch.js', './payments-auto-patch.js', './demo-dashboard-patch.js',
    './vertical-first-patch.js', './cart-unit-toggle-patch.js', './logout-patch.js', './mobile-patch.js',
    './bulk-product-patch.js', './batch-expiry-patch.js', './nav-spinner-patch.js', './materials-dashboard-patch.js',
    './materials-simple-theme-patch.js', './materials-credit-patch.js', './materials-quote-patch.js',
    './materials-reorder-patch.js', './materials-modern-patch.js', './electronics-patch.js', './trial-lock-patch.js',
    './daily-summary-patch.js', './sidebar-colors-patch.js', './settings-save-patch.js', './staff-board-patch.js',
    './pharmacy-modern-patch.js', './modern-motion-patch.js', './more-menu-patch.js',
    './supermarket-patch.js', './supermarket-pro-patch.js', './supermarket-stage2-patch.js', './supermarket-stage3-patch.js',
    './modern-polish-patch.js', './barcode-patch.js', './payment-quick-patch.js', './white-label-patch.js',
    './white-label-admin-patch.js', './pos-laptop-patch.js', './idle-logout-patch.js', './receipt-columns-patch.js',
    './day-summary-fix-patch.js', './supplies-history-fix-patch.js', './open-registration-patch.js',
    './accountant-edit-patch.js', './plan-limit-patch.js', './dashboard-home-patch.js', './stock-alerts-patch.js',
    './settings-modern-patch.js', './business-health-payroll-patch.js', './directory-patch.js', './directory-admin-patch.js',
    './pos-staff-patch.js', './push-notify-patch.js', './google-signin-patch.js', './accountant-desk-patch.js', './business-extras-patch.js',
    './shop-screens-patch.js', './superadmin-look-patch.js', './plan-features-patch.js','./superadmin-hub-patch.js', './bluetooth-printer-patch.js', 
    './stock-hold-patch.js',
];

// Files from other sites (saved as "opaque" copies; the app needs these to start)
const EXTERNAL = [
    'https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js',
    'https://www.gstatic.com/firebasejs/9.23.0/firebase-database-compat.js',
    'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth-compat.js',
    'https://js.paystack.co/v3/inline.js',
    'https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js',
    'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js',
    'https://unpkg.com/qrcode-generator@1.4.4/qrcode.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js'
];

// Only these outside hosts are ever saved (never the Firebase database traffic itself)
const CDN_HOSTS = ['www.gstatic.com', 'js.paystack.co', 'cdn.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', function (event) {
    event.waitUntil((async function () {
        const cache = await caches.open(CACHE);
        await Promise.all(PRECACHE.map(function (u) {
            return cache.add(new Request(u, { cache: 'reload' })).catch(function () { console.warn('[sw] not saved:', u); });
        }));
        await Promise.all(EXTERNAL.map(function (u) {
            return fetch(new Request(u, { mode: 'no-cors' })).then(function (r) { return cache.put(u, r); }).catch(function () { console.warn('[sw] not saved:', u); });
        }));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', function (event) {
    event.waitUntil((async function () {
        const names = await caches.keys();
        await Promise.all(names.filter(function (n) { return n.indexOf('wd-shell-') === 0 && n !== CACHE; })
            .map(function (n) { return caches.delete(n); }));
        await self.clients.claim();
    })());
});

self.addEventListener('message', function (event) {
    if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

async function networkFirst(req) {
    const cache = await caches.open(CACHE);
    const net = fetch(req);
    // keep our copy fresh whenever the network answers (even if we already served the saved copy)
    net.then(function (res) {
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(function () {});
    }).catch(function () {});

    try {
        return await Promise.race([
            net,
            new Promise(function (_, rej) { setTimeout(function () { rej(new Error('slow')); }, 4000); })
        ]);
    } catch (e) {
        let hit = await cache.match(req, { ignoreSearch: true });
        if (!hit && req.mode === 'navigate') hit = await cache.match('./app.html', { ignoreSearch: true });
        if (hit) return hit;
        try { return await net; } catch (e2) { return Response.error(); }   // nothing saved: wait for the slow network
    }
}

self.addEventListener('fetch', function (event) {
    const req = event.request;
    if (req.method !== 'GET') return;
    let url;
    try { url = new URL(req.url); } catch (e) { return; }
    const same = url.origin === self.location.origin;
    if (!same && CDN_HOSTS.indexOf(url.hostname) === -1) return;
    event.respondWith(networkFirst(req));
});
