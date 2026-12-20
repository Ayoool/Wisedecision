// ==================== WISE DECISION OFFLINE LOGIN PATCH (v1) ====================
// Load AFTER offline-patch.js and email-auth-patch.js (both with `defer`).
//
// What it does:
//   * After every successful ONLINE sign-in, this device remembers a salted hash of the password
//     (PBKDF2, never the password itself) plus the person's store/role list.
//   * With no internet, the normal "Sign in" button checks that saved hash instead and opens the POS
//     from the data saved on the device. Works after closing the tab, restarting the phone/laptop, etc.
//   * When the internet returns, the app asks the person for their password ONCE to reconnect their cloud
//     session, then syncs all offline sales, re-checks their access and the subscription.
//   * Keeps the saved product/customer copies after logout (so the next offline login still has a product list).
//     On a shared device run  localStorage.setItem('wd_shared_device','1')  to wipe them at logout again.
//   * Asks the browser not to delete the saved sales/products when storage runs low.

console.log("Wise Decision offline-login-patch.js v1 loaded");

var WDOL_MAX_AGE_DAYS = 30;       // offline sign-in stops working if the device hasn't signed in online for this long
var WDOL_ITER = 150000;           // PBKDF2 iterations
var wdolFails = 0, wdolLockUntil = 0, wdolDismissedAt = 0, wdolFallbackAt = 0;

// ---------- helpers ----------
function wdolOffline() {
    try { if (navigator.onLine === false) return true; } catch (e) {}
    try { if (typeof wdIsOffline === 'function' && wdIsOffline()) return true; } catch (e) {}
    return false;
}
function wdolKey(email) { return 'wdol_' + String(email || '').trim().toLowerCase(); }
function wdolB64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
function wdolUnB64(str) { const s = atob(str); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
async function wdolHash(password, saltBytes, iter) {
    const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations: iter, hash: 'SHA-256' }, km, 256);
    return wdolB64(new Uint8Array(bits));
}
function wdolMsg(text, ok) {
    if (typeof wdaeSetLoginMessage === 'function') wdaeSetLoginMessage(text, ok);
}
function wdolReadRec(email) {
    try { return JSON.parse(localStorage.getItem(wdolKey(email)) || 'null'); } catch (e) { return null; }
}
function wdolSession() {
    try { return JSON.parse(sessionStorage.getItem('wdol_session') || 'null'); } catch (e) { return null; }
}

async function wdolSave(email, password, uid, memberships) {
    if (!(window.crypto && crypto.subtle)) return;
    const members = (memberships || []).filter(function (m) { return m && m.kind === 'member' && m.storeId; });
    if (!members.length) return;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await wdolHash(password, salt, WDOL_ITER);
    localStorage.setItem(wdolKey(email), JSON.stringify({
        v: 1, uid: uid, email: String(email).trim(), salt: wdolB64(salt), iter: WDOL_ITER,
        hash: hash, mem: members, savedAt: Date.now()
    }));
}

// ---------- remember the password hash after a good ONLINE sign-in ----------
function wdolCaptureFromForm(resolved) {
    try {
        const e = document.getElementById('wdae-email'), p = document.getElementById('wdae-password');
        if (!e || !p || !p.value) return;
        const email = (e.value || '').trim(), pw = p.value;
        const list = (typeof wdaeReadCache === 'function' && wdaeReadCache(resolved.uid)) || [resolved];
        p.value = '';                                   // don't leave the password sitting in the page
        wdolSave(email, pw, resolved.uid, list).catch(function (err) { console.warn('Offline login not saved:', err); });
    } catch (err) {}
}

// ---------- wrap wdaeCompleteLogin ----------
const wdolPrevComplete = window.wdaeCompleteLogin;
window.wdaeCompleteLogin = async function (resolved, opts) {
    const forced = window.__wdolForce && (Date.now() - window.__wdolForceAt < 120000);
    if (resolved && resolved.kind === 'member') {
        if (forced || wdolOffline()) {
            window.__wdolForce = false;
            return wdolResumeOffline(resolved);
        }
        wdolCaptureFromForm(resolved);
    }
    return wdolPrevComplete.apply(this, arguments);
};

function wdolResumeOffline(m) {
    try { localStorage.setItem('wdae_last_store_' + m.uid, JSON.stringify({ storeId: m.storeId, at: Date.now() })); } catch (e) {}
    try { sessionStorage.setItem('wdol_session', JSON.stringify({ uid: m.uid, email: m.email, storeId: m.storeId, at: Date.now() })); } catch (e) {}
    const p = document.getElementById('wdae-password'); if (p) p.value = '';
    if (typeof wdResumeSession !== 'function') { alert('Offline mode is not loaded. Reload the page and try again.'); return; }
    wdResumeSession({
        storeId: m.storeId,
        role: m.role,
        branchId: m.branchId || 'main',
        label: m.name ? (m.name + ' (' + m.role + ')') : m.role,
        title: m.storeName || m.storeId
    });
    try {
        if (typeof wdReadCache === 'function' && !wdReadCache(m.storeId, 'inv_' + (m.branchId || 'main'))) {
            alert("This device has no saved product list yet. Sign in once while online (and wait a few seconds) so the products are saved for offline use.");
        }
    } catch (e) {}
}

// ---------- offline sign-in ----------
async function wdolOfflineSignIn() {
    const email = ((document.getElementById('wdae-email') || {}).value || '').trim();
    const password = (document.getElementById('wdae-password') || {}).value || '';
    if (!email || !password) { wdolMsg('Enter both your email and password.', false); return; }

    const now = Date.now();
    if (now < wdolLockUntil) { wdolMsg('Too many wrong attempts. Wait ' + Math.ceil((wdolLockUntil - now) / 1000) + ' seconds.', false); return; }

    const rec = wdolReadRec(email);
    if (!rec || !rec.hash) {
        wdolMsg("You're offline and this device hasn't signed in with this email before. Connect to the internet and sign in once; after that offline sign-in will work here.", false);
        return;
    }
    if (now - (rec.savedAt || 0) > WDOL_MAX_AGE_DAYS * 86400000) {
        wdolMsg("Offline sign-in has expired on this device (no online sign-in for " + WDOL_MAX_AGE_DAYS + " days). Connect to the internet and sign in.", false);
        return;
    }

    const btn = document.getElementById('wdae-signin-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Checking...'; }
    try {
        const hash = await wdolHash(password, wdolUnB64(rec.salt), rec.iter || WDOL_ITER);
        if (hash !== rec.hash) {
            wdolFails++;
            if (wdolFails >= 5) { wdolFails = 0; wdolLockUntil = Date.now() + 60000; }
            wdolMsg('Email or password is incorrect.', false);
            return;
        }
        wdolFails = 0;
        const mem = (rec.mem || []).filter(function (m) { return m && m.kind === 'member'; });
        if (!mem.length) { wdolMsg('No store is saved for this account on this device. Connect and sign in once.', false); return; }

        window.__wdolForce = true; window.__wdolForceAt = Date.now();
        wdolMsg('Offline sign-in OK. Opening your store...', true);
        if (mem.length === 1) await window.wdaeCompleteLogin(mem[0], {});
        else wdaeChooseStore(mem, false);
    } catch (e) {
        wdolMsg('Offline sign-in failed: ' + (e && e.message || 'unknown error'), false);
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Sign in'; }
    }
}

// Intercept the Sign in button / Enter key only when there is no internet.
document.addEventListener('click', function (e) {
    const b = e.target && e.target.closest && e.target.closest('#wdae-signin-btn');
    if (b && wdolOffline()) { e.stopImmediatePropagation(); e.preventDefault(); wdolOfflineSignIn(); }
}, true);
document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'wdae-password' && wdolOffline()) {
        e.stopImmediatePropagation(); e.preventDefault(); wdolOfflineSignIn();
    }
}, true);

// Safety net: the connection check can take a few seconds after the page opens. If the normal sign-in
// reports "No internet", try the offline sign-in with what was typed.
setInterval(function () {
    const m = document.getElementById('wdae-login-msg');
    if (!m || m.style.display === 'none') return;
    if ((m.textContent || '').indexOf('No internet.') !== 0) return;
    if (Date.now() - wdolFallbackAt < 4000) return;
    wdolFallbackAt = Date.now();
    wdolOfflineSignIn();
}, 1000);

// ---------- when the internet returns: reconnect the cloud session, then sync ----------
async function wdolNeedsReauth() {
    const s = wdolSession();
    if (!s || typeof firebase === 'undefined' || !firebase.auth) return false;
    const auth = firebase.auth();
    const user = await new Promise(function (resolve) {
        let done = false;
        const un = auth.onAuthStateChanged(function (u) { if (done) return; done = true; try { un(); } catch (e) {} resolve(u); });
        setTimeout(function () { if (!done) { done = true; resolve(auth.currentUser); } }, 3000);
    });
    return !user || String(user.email || '').toLowerCase() !== String(s.email || '').toLowerCase();
}

const wdolPrevSync = window.wdSyncOfflineQueues;
window.wdSyncOfflineQueues = async function () {
    try {
        if (!wdolOffline() && currentStoreId && await wdolNeedsReauth()) { wdolAskPassword(false); return; }
    } catch (e) {}
    return wdolPrevSync.apply(this, arguments);
};

// Tapping the orange "waiting to sync" banner re-opens the password box if it was dismissed.
document.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('#offline-status-banner') && wdolSession()) {
        wdolNeedsReauth().then(function (need) { if (need && !wdolOffline()) wdolAskPassword(true); });
    }
});

function wdolAskPassword(force) {
    if (document.getElementById('wdol-reauth')) return;
    if (!force && Date.now() - wdolDismissedAt < 180000) return;
    const s = wdolSession(); if (!s) return;

    const m = document.createElement('div');
    m.id = 'wdol-reauth';
    m.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.7); display:flex; justify-content:center; align-items:center; z-index:100000; padding:16px; box-sizing:border-box;';
    const field = 'width:100%; padding:10px; border:1px solid #cbd5e1; border-radius:8px; margin:4px 0 12px; box-sizing:border-box; font-size:14px;';
    m.innerHTML = '<div style="background:#fff; color:#0f172a; border-radius:12px; width:100%; max-width:380px; padding:20px; box-sizing:border-box;">' +
        '<h3 style="margin:0 0 6px; font-size:17px;">Internet is back</h3>' +
        '<p style="font-size:12px; color:#64748b; margin:0 0 12px;">Enter your password once to reconnect and send your offline sales to the cloud.</p>' +
        '<label style="font-size:12px; font-weight:bold;">Email</label>' +
        '<input type="text" id="wdol-re-email" readonly style="' + field + 'background:#f1f5f9;">' +
        '<label style="font-size:12px; font-weight:bold;">Password</label>' +
        '<input type="password" id="wdol-re-pass" autocomplete="current-password" style="' + field + '">' +
        '<div id="wdol-re-msg" style="display:none; padding:8px; border-radius:8px; font-size:12px; margin-bottom:10px;"></div>' +
        '<div style="display:flex; gap:8px;">' +
        '<button id="wdol-re-ok" class="menu-btn btn-action-primary" style="flex:1; justify-content:center; margin:0;">Sync now</button>' +
        '<button id="wdol-re-later" class="menu-btn" style="width:auto; margin:0; background:#f1f5f9; border:1px solid #cbd5e1;">Later</button>' +
        '</div></div>';
    document.body.appendChild(m);
    document.getElementById('wdol-re-email').value = s.email;
    const passEl = document.getElementById('wdol-re-pass');
    const msgEl = document.getElementById('wdol-re-msg');
    const say = function (t, ok) { msgEl.style.display = 'block'; msgEl.style.background = ok ? '#dcfce7' : '#fee2e2'; msgEl.style.color = ok ? '#166534' : '#991b1b'; msgEl.textContent = t; };
    setTimeout(function () { passEl.focus(); }, 50);

    document.getElementById('wdol-re-later').onclick = function () { wdolDismissedAt = Date.now(); m.remove(); };
    const submit = async function () {
        const pw = passEl.value || '';
        if (!pw) { say('Enter your password.', false); return; }
        const okBtn = document.getElementById('wdol-re-ok'); okBtn.disabled = true; okBtn.textContent = 'Connecting...';
        try {
            const cred = await firebase.auth().signInWithEmailAndPassword(s.email, pw);
            const uid = cred.user.uid;
            const rec = wdolReadRec(s.email);
            wdolSave(s.email, pw, uid, rec && rec.mem).catch(function () {});   // refresh the saved hash (password may have changed)
            m.remove();

            // 1) send the offline sales first so nothing is lost
            try { await window.wdSyncOfflineQueues(); } catch (e) { console.warn(e); }

            // 2) re-check access and subscription now that we are online
            try {
                const fresh = await wdaeResolveAllMemberships(uid, s.email);
                if (!fresh.readFailed && !fresh.some(function (x) { return x.kind === 'member' && x.storeId === s.storeId; })) {
                    try { localStorage.removeItem(wdolKey(s.email)); } catch (e) {}
                    wdaeKickOut('You no longer have access to this store.');
                    return;
                }
                if (!fresh.readFailed && rec) {
                    wdolSave(s.email, pw, uid, fresh).catch(function () {});
                }
            } catch (e) {}
            try {
                const g = await wdaeGate(s.storeId);
                if (g && g.blocked) { wdaeKickOut(g.message); return; }
            } catch (e) {}
            if (typeof wdWarmCaches === 'function') wdWarmCaches();
        } catch (e) {
            okBtn.disabled = false; okBtn.textContent = 'Sync now';
            const code = e && e.code || '';
            say(code === 'auth/network-request-failed' ? 'Still no stable internet. Try again in a moment.'
                : (code.indexOf('wrong-password') >= 0 || code.indexOf('invalid-credential') >= 0 || code.indexOf('invalid-login') >= 0)
                    ? 'Password is incorrect.' : 'Could not connect: ' + (code || e.message), false);
        }
    };
    document.getElementById('wdol-re-ok').onclick = submit;
    passEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
}

// ---------- keep the saved product/customer copies after logout (offline login needs them) ----------
const wdolPrevClear = window.wdClearCaches;
window.wdClearCaches = function (storeId) {
    try { if (localStorage.getItem('wd_shared_device') === '1' && wdolPrevClear) return wdolPrevClear.apply(this, arguments); } catch (e) {}
};

// ---------- ask the browser not to delete our saved data ----------
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
