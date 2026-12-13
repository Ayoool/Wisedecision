// ==================== IDLE LOGOUT PATCH v1 ====================
// Load LAST (after pos-laptop-patch.js). Replaces the idle-timeout logic that lives in script.js.
//
//  - Uses timestamps, so laptop sleep and background-tab throttling can no longer delay the logout.
//  - Logs out even if the warning modal is missing from the page.
//  - Activity listeners only store a number (no DOM work on every mouse move).
//  - Scroll inside panels counts as activity; the warning needs a real click on "Stay Logged In".
//  - An unsaved cart is saved to Held Carts before the logout.
//  - logout() also detaches the inventory and transactions (limitToLast 300) listeners,
//    and clears the password box so the next person never sees the last password.
//  - "Logout / Exit" on the Super Admin screen now really logs out.
//
// To change the time: edit IDLE_MINUTES / ROLE_MINUTES below.

(function () {
    'use strict';
    if (window.__wdIdlePatch) return;
    window.__wdIdlePatch = true;

    var IDLE_MINUTES = 30;                                  // default for Admin, Manager, Standard Worker, Super Admin
    var ROLE_MINUTES = { Accountant: 60, Cashier: 60 };     // these roles sit on a live queue screen
    var WARNING_SECONDS = 60;

    var lastActivity = Date.now();
    var warningOpen = false;
    var loggingOut = false;
    var ticker = null;

    function signedIn() {
        return typeof currentStoreId !== 'undefined' && !!currentStoreId;
    }
    function limitMs() {
        var role = (typeof currentUserRole !== 'undefined') ? currentUserRole : '';
        return (ROLE_MINUTES[role] || IDLE_MINUTES) * 60 * 1000;
    }

    // ---------- warning modal ----------
    function showWarning(secs) {
        var m = document.getElementById('idle-warning-modal');
        if (!m) return;                                     // missing modal never blocks the logout
        var c = document.getElementById('idle-countdown-seconds');
        if (c) c.textContent = secs;
        if (!warningOpen) { m.style.display = 'flex'; warningOpen = true; }
    }
    function hideWarning() {
        var m = document.getElementById('idle-warning-modal');
        if (m) m.style.display = 'none';
        warningOpen = false;
    }

    // ---------- activity ----------
    function onActivity() {
        if (!warningOpen) lastActivity = Date.now();        // during the warning only the button counts
    }

    // Remove the listeners script.js registered, then add our own light ones.
    var origReset = window.resetIdleTimer;
    if (typeof origReset === 'function') {
        ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'].forEach(function (evt) {
            try { window.removeEventListener(evt, origReset); } catch (e) {}
        });
    }
    try {
        if (typeof idleTimer !== 'undefined' && idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    } catch (e) {}
    try {
        if (typeof idleCountdownInterval !== 'undefined' && idleCountdownInterval) { clearInterval(idleCountdownInterval); idleCountdownInterval = null; }
    } catch (e) {}

    ['mousemove', 'mousedown', 'keydown', 'touchstart', 'click', 'wheel', 'pointerdown', 'scroll'].forEach(function (evt) {
        window.addEventListener(evt, onActivity, { passive: true, capture: true });
    });

    // Names the rest of the app already calls (login code, the warning's buttons)
    window.resetIdleTimer = function () { lastActivity = Date.now(); hideWarning(); startTicker(); };
    window.extendSession = window.resetIdleTimer;
    window.hideIdleWarningModal = hideWarning;
    window.showIdleWarningModal = function () {};

    // ---------- cart rescue ----------
    function autoHoldCart() {
        try {
            if (!signedIn() || typeof firebase === 'undefined' || !currentCart || currentCart.length === 0) return Promise.resolve(false);
            var roleEl = document.getElementById('user-role-label');
            var data = {
                items: currentCart,
                customerType: currentCustomerType,
                saleUnit: currentSaleUnit,
                customer: currentSelectedCustomer ? Object.assign({}, currentSelectedCustomer) : null,
                label: 'Auto-held (timed out)',
                heldBy: roleEl ? roleEl.textContent : currentUserRole,
                heldAt: new Date().toISOString(),
                branchId: currentBranch
            };
            var p = firebase.database().ref('stores/' + currentStoreId + '/heldCarts').push(data)
                .then(function () { return true; })
                .catch(function () { return false; });
            return Promise.race([p, new Promise(function (r) { setTimeout(function () { r(false); }, 3000); })]);
        } catch (e) {
            return Promise.resolve(false);
        }
    }

    // ---------- the timeout itself ----------
    function doTimeout() {
        if (loggingOut) return;
        loggingOut = true;
        hideWarning();
        var mins = Math.round(limitMs() / 60000);
        autoHoldCart().then(function (held) {
            try { window.logout(); } catch (e) { console.warn('idle logout error', e); }
            loggingOut = false;
            lastActivity = Date.now();
            setTimeout(function () {
                var el = document.getElementById('wdae-login-msg');
                if (el) {
                    el.style.display = 'block';
                    el.style.background = '#fee2e2';
                    el.style.color = '#991b1b';
                    el.textContent = 'You were signed out after ' + mins + ' minutes of inactivity.' +
                        (held ? ' Your cart was saved under Held Carts.' : '');
                }
            }, 150);
        });
    }

    function tick() {
        if (loggingOut) return;
        if (!signedIn()) { if (warningOpen) hideWarning(); return; }
        var idle = Date.now() - lastActivity;
        var limit = limitMs();
        if (idle >= limit) { doTimeout(); return; }
        if (idle >= limit - WARNING_SECONDS * 1000) showWarning(Math.max(1, Math.ceil((limit - idle) / 1000)));
        else if (warningOpen) hideWarning();
    }
    function startTicker() {
        if (!ticker) ticker = setInterval(tick, 1000);
    }

    // A hidden tab or a sleeping laptop slows timers: re-check the moment the person is back.
    document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
    window.addEventListener('focus', tick);

    // ---------- logout(): extra clean-up ----------
    var origLogout = window.logout;
    if (typeof origLogout === 'function' && !origLogout.__wdIdle) {
        var wrappedLogout = function () {
            try {
                if (signedIn() && typeof firebase !== 'undefined') {
                    var base = firebase.database().ref('stores/' + currentStoreId);
                    base.child('inventory').off();
                    base.child('transactions').limitToLast(300).off();
                }
            } catch (e) {}
            var result = origLogout.apply(this, arguments);
            try { var pw = document.getElementById('wdae-password'); if (pw) pw.value = ''; } catch (e) {}
            hideWarning();
            return result;
        };
        wrappedLogout.__wdIdle = true;
        window.logout = wrappedLogout;
    }

    // ---------- Super Admin "Logout / Exit" (and any other button that jumps to the login screen while signed in) ----------
    var origSwitch = window.switchView;
    if (typeof origSwitch === 'function' && !origSwitch.__wdIdle) {
        var wrappedSwitch = function (viewId) {
            if (viewId === 'login-view' && signedIn()) { window.logout(); return; }
            return origSwitch.apply(this, arguments);
        };
        wrappedSwitch.__wdIdle = true;
        window.switchView = wrappedSwitch;
    }

    startTicker();
    console.log('Wise Decision idle-logout-patch.js v1 loaded (' + IDLE_MINUTES + ' min default)');
})();
