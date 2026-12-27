// Phone notifications for store Admins. Load after pos-staff-patch.js, with defer.
(function () {
    'use strict';
    // Firebase console > Project settings > Cloud Messaging > Web Push certificates
    var VAPID_KEY = 'BLrQEOyGOxy_nMkNzqRkOAv76jDhY_ipSnKoF54WWnSGDS4xrK2syuyoWWAnchDfrgi_dOttIoP3bk9JoHQuPo8';
    var PREFS = { sales: 'Sales', orders: 'Customer orders', customers: 'New customers' };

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

    // Sits in the Alerts tab of the settings page
    function addCard() {
        var w = document.getElementById('workspace-content');
        if (!w || currentUserRole !== 'Admin' || w.querySelector('#wdn-card')) return;
        var alerts = w.querySelector('#wdsm-alerts-card');
        if (!alerts || !firebase.auth || !firebase.auth().currentUser) return;
        var card = document.createElement('div');
        card.id = 'wdn-card';
        card.setAttribute('data-wdsm-tab', 'alerts');
        alerts.parentNode.insertBefore(card, alerts);
        card.textContent = 'Loading notifications...';
        draw(card);
    }

    setInterval(function () { try { addCard(); } catch (e) {} }, 1000);
})();
