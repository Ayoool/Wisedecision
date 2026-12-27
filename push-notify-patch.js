// Phone notifications for store Admins. Load after pos-staff-patch.js, with defer.
(function () {
    'use strict';
    // Firebase console > Project settings > Cloud Messaging > Web Push certificates
    var VAPID_KEY = 'BLrQEOyGOxy_nMkNzqRkOAv76jDhY_ipSnKoF54WWnSGDS4xrK2syuyoWWAnchDfrgi_dOttIoP3bk9JoHQuPo8';
    var PREFS = { sales: 'Sales', orders: 'Customer orders', customers: 'New customers' };
    var onSettings = false;

    function load() {
        if (firebase.messaging) return Promise.resolve();
        return new Promise(function (ok, no) {
            var s = document.createElement('script');
            s.src = 'https://www.gstatic.com/firebasejs/9.23.0/firebase-messaging-compat.js';
            s.onload = ok; s.onerror = function () { no(new Error('No internet connection.')); };
            document.head.appendChild(s);
        });
    }
    function myRef() {
        var u = firebase.auth().currentUser;
        return u && firebase.database().ref('pushTokens/' + currentStoreId + '/' + u.uid);
    }

    function enable() {
        if (!('serviceWorker' in navigator) || !window.Notification || !window.PushManager) {
            alert('This phone cannot receive alerts here. On iPhone, add Wise Decision to the Home Screen and open it from that icon.');
            return Promise.resolve();
        }
        // ask first: iPhone only allows this straight after a tap
        return Notification.requestPermission().then(function (answer) {
            if (answer !== 'granted') throw new Error('Notifications are blocked. Allow them in your phone settings.');
            return load();
        }).then(function () {
            return navigator.serviceWorker.register('firebase-messaging-sw.js', { scope: './firebase-cloud-messaging-push-scope' });
        }).then(function (reg) {
            if (reg.active) return reg;
            return new Promise(function (ok) {
                var w = reg.installing || reg.waiting;
                w.addEventListener('statechange', function () { if (w.state === 'activated') ok(reg); });
            });
        }).then(function (reg) {
            return firebase.messaging().getToken({ vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
        }).then(function (token) {
            return myRef().update({ token: token, prefs: { sales: true, orders: true, customers: true } });
        });
    }

    function draw(card) {
        var ref = myRef();
        if (!ref) return;
        ref.once('value').then(function (snap) {
            var d = snap.val(), on = !!(d && d.token);
            card.innerHTML = '<h3 style="margin-top:0;">🔔 Push notifications</h3>' +
                '<p style="font-size:13px; color:#64748b;">Get alerts on this phone. They can take up to 5 minutes.</p>' +
                '<button type="button" class="menu-btn btn-action-primary" style="width:auto;">' + (on ? 'Turn off' : 'Turn on') + '</button>' +
                (on ? Object.keys(PREFS).map(function (k) {
                    return '<label style="display:flex; justify-content:space-between; padding:10px 0;"><span>' + PREFS[k] +
                        '</span><input type="checkbox" data-k="' + k + '"' + (d.prefs && d.prefs[k] ? ' checked' : '') + '></label>';
                }).join('') : '');
            card.querySelector('button').onclick = function () {
                (on ? ref.remove() : enable()).then(function () { draw(card); })
                    .catch(function (e) { alert('Could not change notifications: ' + e.message); });
            };
            card.querySelectorAll('input').forEach(function (i) {
                i.onchange = function () { ref.child('prefs/' + i.getAttribute('data-k')).set(i.checked); };
            });
        });
    }

    function addCard() {
        var w = document.getElementById('workspace-content');
        if (!onSettings || !w || currentUserRole !== 'Admin' || w.querySelector('#wdn-card')) return;
        var card = document.createElement('div');
        card.id = 'wdn-card';
        card.style.cssText = 'max-width:600px; margin:20px 0; padding:20px; background:#fff; color:#0f172a; border:1px solid #e2e8f0; border-radius:12px;';
        w.appendChild(card);
        draw(card);
    }

    window.addEventListener('load', function () {
        var prev = window.switchView;
        window.switchView = function (view) {
            onSettings = view === 'settings-view';
            var result = prev.apply(this, arguments);
            if (onSettings) setTimeout(addCard, 300);
            return result;
        };
        var w = document.getElementById('workspace-content');
        if (w) new MutationObserver(function () { if (onSettings) addCard(); }).observe(w, { childList: true });
    });
})();
