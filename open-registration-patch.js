// ==================== OPEN REGISTRATION PATCH (v1.2) ====================
// Load LAST (after trial-lock-patch.js and every other patch), with defer.
//
//  1. OPEN SIGN-UP. Anyone can register a business online. No activation code. Every new store gets a 14-day free trial.
//     (Existing activation codes keep working in the Super Admin screen but are no longer asked for.)
//  2. FREE-TRIAL RECORD. The trial end is saved at trials/<storeId> (write-once, checked by the database rules) and the
//     trial lock screen now uses it. One free trial per phone number (trialPhones/<hash>) stops repeat sign-ups.
//  3. ONE LOGIN, SEVERAL BUSINESSES. Registering with an email that already has an account (and typing its password)
//     adds another store to that account. Owners also get "Add another business" and "Switch business" buttons in the
//     sidebar. Each store has its own type, stock, staff, subscription and 14-day trial.
//
// Needs the new rules (trials + trialPhones) from database.rules.json.
//
// v1.1: NO PIN. People sign in with email + password, so the PIN boxes are gone. A random internal PIN is saved so
//       anything that still expects stores/<id>/adminPin keeps working. The buttons are hidden in the demo store and
//       for the Super Admin's own account.
// v1.2: Sidebar buttons no longer shake. Switching remembers the chosen business and waits for the login to be restored.

console.log("Wise Decision open-registration-patch.js — v1.2 loaded");

(function () {
    var TRIAL_DAYS = 14, DAY_MS = 86400000;

    function $(id) { return document.getElementById(id); }
    function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
    function pad(n) { return String(n).padStart(2, '0'); }
    function dayStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function pretty(ms) { return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); }
    function busy(m) { try { if (typeof wdShowLoader === 'function') wdShowLoader(m); } catch (e) { } }
    function idle() { try { if (typeof wdHideLoader === 'function') wdHideLoader(); } catch (e) { } }
    function role() { return (typeof currentUserRole !== 'undefined' && currentUserRole) ? String(currentUserRole).toLowerCase().replace(/\s+/g, '') : ''; }
    function sid() { return (typeof currentStoreId !== 'undefined') ? currentStoreId : null; }

    async function sha(s) {
        var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)));
        return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    }
    // 0801 234 5678, +234 801 234 5678 and 2348012345678 all become 8012345678. '' if it is not a usable number.
    function phoneKey(p) {
        var d = String(p || '').replace(/\D/g, '');
        if (d.indexOf('234') === 0 && d.length >= 13) d = d.slice(3);
        else if (d.charAt(0) === '0') d = d.slice(1);
        return d.length >= 10 ? d.slice(-10) : '';
    }
    // Email + password is the login now. A random PIN is stored only because older code expects the field to exist.
    function randomPin() {
        var a = new Uint32Array(1);
        crypto.getRandomValues(a);
        return String(10000000 + (a[0] % 90000000));
    }
    async function serverNow() {
        try {
            var s = await firebase.database().ref('.info/serverTimeOffset').once('value');
            return Date.now() + (Number(s.val()) || 0);
        } catch (e) { return Date.now(); }
    }
    function typeOptions() {
        var sel = $('reg-store-type'), out = [];
        if (sel) {
            Array.prototype.forEach.call(sel.options, function (o) {
                if (o.disabled || o.value === 'other') return;
                if (o.value === '' && /select|choose/i.test(o.textContent)) return;
                out.push([o.value, o.textContent.trim()]);
            });
        }
        if (!out.length) out = [['', 'Pharmacy / General store'], ['phone_vendor', 'Phone vendor'], ['hardware', 'Building materials'], ['fashion', 'Fashion'], ['electronics', 'Electronics']];
        return out;
    }
    function clearMemberCache(uid) { try { localStorage.removeItem('wdae_mem_' + uid); } catch (e) { } }

    // =====================================================================
    // CREATE A STORE (shared by the sign-up form and "Add another business")
    // =====================================================================
    async function createStore(user, d) {
        var db = firebase.database();
        if (!d.pin) d.pin = randomPin();
        var taken = await db.ref('stores/' + d.storeId + '/businessName').once('value');
        if (taken.exists()) { var err = new Error('Store ID taken'); err.code = 'wdo/store-taken'; throw err; }

        var now = await serverNow();
        var endsAt = now + TRIAL_DAYS * DAY_MS;
        var nowIso = new Date(now).toISOString();
        var pk = await sha('wd-trial-phone|' + phoneKey(d.phone));

        var ids = [];
        try {
            var ui = (await db.ref('userIndex/' + user.uid).once('value')).val();
            var raw = ui && ui.storeIds;
            ids = Array.isArray(raw) ? raw.slice() : (raw && typeof raw === 'object' ? Object.keys(raw).map(function (k) { return raw[k]; }) : []);
        } catch (e) { }
        if (ids.indexOf(d.storeId) < 0) ids.push(d.storeId);

        var p = 'stores/' + d.storeId + '/', u = {};
        u[p + 'businessName'] = d.businessName;
        u[p + 'phone'] = d.phone;
        u[p + 'address'] = d.address;
        u[p + 'adminPin'] = d.pin;
        u[p + 'status'] = 'active';
        u[p + 'storeType'] = d.storeType || null;
        u[p + 'ownerUid'] = user.uid;
        u[p + 'ownerEmail'] = user.email || '';
        u[p + 'createdAt'] = nowIso;
        u[p + 'branches/main'] = { name: 'Main', phone: d.phone, address: d.address, isMain: true, createdAt: nowIso };
        u[p + 'members/' + user.uid] = { role: 'Admin', who: 'admin', name: d.businessName + ' (Owner)', at: nowIso };
        u['userIndex/' + user.uid] = { storeIds: ids };
        u['trials/' + d.storeId] = { ownerUid: user.uid, startedAt: now, endsAt: endsAt, days: TRIAL_DAYS };
        u['trialPhones/' + pk] = { uid: user.uid, storeId: d.storeId, at: nowIso };

        await db.ref().update(u);
        clearMemberCache(user.uid);
        memCount.at = 0;
        return endsAt;
    }

    function checkCommon(d) {
        if (!d.storeId || !d.businessName) return 'Store ID and Business Name are required.';
        if (!/^[a-z0-9_-]+$/.test(d.storeId)) return 'Store ID can only contain lowercase letters, numbers, dash and underscore (no spaces).';
        if (d.storeId === 'superadmin' || d.storeId === '__demo__') return 'That Store ID is reserved. Please choose another.';
        if (!phoneKey(d.phone)) return 'Please enter a valid business phone number. Each phone number can start one free trial.';
        return '';
    }
    function permissionMessage() {
        return 'Registration was refused. This phone number has probably already used a free trial under another account.\n\nUse your own business phone number, or contact Wise Decision support.';
    }

    // =====================================================================
    // 1. THE SIGN-UP FORM (replaces the activation-code version)
    // =====================================================================
    window.registerBusinessAccount = async function () {
        var d = {
            storeId: ($('reg-store-id').value || '').trim().toLowerCase(),
            businessName: ($('reg-store-name').value || '').trim(),
            phone: ($('reg-store-phone').value || '').trim(),
            address: ($('reg-store-address').value || '').trim(),
            pin: ($('reg-admin-pin') ? ($('reg-admin-pin').value || '').trim() : '')
        };
        var email = ($('reg-admin-email').value || '').trim();
        var password = $('reg-admin-password').value || '';

        var typeSel = $('reg-store-type'), typeOther = $('reg-store-type-other');
        var st = typeSel ? String(typeSel.value || '').trim() : '';
        if (st === 'other' && typeOther && typeOther.value.trim()) st = 'other:' + typeOther.value.trim();
        d.storeType = st;

        if (!email || !password) { alert('Email and Password are required.'); return; }
        var bad = checkCommon(d);
        if (bad) { alert(bad); return; }
        if (password.length < 6) { alert('Password must be at least 6 characters.'); return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { alert('Please enter a valid email address.'); return; }

        busy('Creating your business...');
        var auth = firebase.auth(), user = null, created = false, existing = false;
        try {
            try {
                var cred = await auth.createUserWithEmailAndPassword(email, password);
                user = cred.user; created = true;
                cred.user.sendEmailVerification().catch(function () { });
            } catch (e) {
                if (e.code === 'auth/email-already-in-use') {
                    try { user = (await auth.signInWithEmailAndPassword(email, password)).user; existing = true; }
                    catch (e2) {
                        idle();
                        alert('This email already has a Wise Decision account.\n\nTo add another business under it, type that account\'s password. Otherwise use a different email.');
                        return;
                    }
                } else { throw e; }
            }

            var endsAt = await createStore(user, d);
            idle();
            alert('🎉 ' + (existing ? 'Your new business is ready!' : 'Registration complete!') + '\n\n' +
                (existing ? 'Sign in with your email and password, then choose "' + d.businessName + '".'
                          : 'Check your email inbox (and Spam folder) for a verification link, then sign in with your Email and Password.') +
                '\n\nYour 14-day free trial runs until ' + pretty(endsAt) + '.');
            switchView('login-view');
        } catch (e) {
            console.error('Registration error:', e);
            if (created && auth.currentUser) { try { await auth.currentUser.delete(); } catch (_) { } }
            idle();
            if (e.code === 'wdo/store-taken') alert('Store ID already exists. Please choose another.');
            else if (e.code === 'PERMISSION_DENIED' || /permission_denied/i.test(String(e.message))) alert(permissionMessage());
            else if (e.code === 'auth/weak-password') alert('Password is too weak. Please use at least 6 characters.');
            else if (e.code === 'auth/invalid-email') alert('Invalid email format. Please check the email address.');
            else if (e.code === 'auth/network-request-failed') alert('No internet. Check your connection and try again.');
            else alert('Registration failed: ' + (e.message || e.code));
        }
    };

    // Friendly note at the top of the registration screen
    function decorateRegister() {
        var card = document.querySelector('#register-view .auth-card');
        var pinEl = $('reg-admin-pin');
        if (pinEl) { var g = pinEl.closest ? pinEl.closest('.form-group') : null; if (g) g.style.display = 'none'; }
        if (!card || $('wdo-trial-note')) return;
        var d = document.createElement('div');
        d.id = 'wdo-trial-note';
        d.style.cssText = 'background:#f0fdf4; border:1px solid #bbf7d0; color:#166534; border-radius:10px; padding:10px 12px; font-size:12px; margin:8px 0 12px; line-height:1.5;';
        d.innerHTML = '🎉 <strong>14-day free trial.</strong> No activation code needed.<br>Already have an account? Use the same email and its password to add another business.';
        var sub = card.querySelector('.subtitle');
        if (sub && sub.parentNode) sub.parentNode.insertBefore(d, sub.nextSibling); else card.insertBefore(d, card.firstChild);
    }

    // =====================================================================
    // 2. TRIAL LOCK: use trials/<storeId> when the store has no billing date yet
    // =====================================================================
    (function wrapTrialEvaluate() {
        var orig = window.wdtEvaluate;
        window.wdtEvaluate = async function (store) {
            if (typeof wdtRead !== 'function' || typeof wdtIsDay !== 'function') return orig ? orig(store) : { lock: false };
            try {
                var due = await wdtRead('billing/' + store + '/dueDate');
                if (wdtIsDay(due)) return { lock: false };                     // a paid/billed store: auto-lock-patch.js handles it
            } catch (e) { return { lock: false }; }
            try {
                var tr = await wdtRead('trials/' + store);
                var end = tr ? Number(tr.endsAt) : 0;
                if (end > 0) {
                    var endDay = dayStr(new Date(end));
                    var over = typeof wdtDaysPast === 'function' ? wdtDaysPast(endDay) : 0;
                    return { lock: Date.now() >= end, endDate: endDay, overBy: Math.max(0, over) };
                }
            } catch (e) { /* fall through to the older activation-code rule */ }
            return orig ? orig(store) : { lock: false };
        };
    })();

    // =====================================================================
    // 3. SEVERAL BUSINESSES ON ONE ACCOUNT
    // =====================================================================
    var memCount = { uid: null, n: 0, at: 0, isSuper: false };
    function isDemo() {
        var l = $('user-role-label'), t = $('dashboard-store-title');
        return /demo/i.test((l && l.textContent) || '') || /^\s*demo\b/i.test((t && t.textContent) || '');
    }
    function blocked() { return isDemo() || memCount.isSuper; }
    async function refreshMemCount() {
        var u = firebase.auth && firebase.auth().currentUser;
        if (!u) { memCount.n = 0; return; }
        if (memCount.uid === u.uid && Date.now() - memCount.at < 60000) return;
        memCount.uid = u.uid; memCount.at = Date.now();
        try {
            var v = (await firebase.database().ref('userIndex/' + u.uid).once('value')).val();
            var raw = v && v.storeIds;
            memCount.n = Array.isArray(raw) ? raw.length : (raw && typeof raw === 'object' ? Object.keys(raw).length : 0);
        } catch (e) { }
        try { memCount.isSuper = (await firebase.database().ref('admins/' + u.uid).once('value')).val() === true; } catch (e) { }
    }

    function modal(html) {
        var m = $('wdo-modal');
        if (!m) {
            m = document.createElement('div');
            m.id = 'wdo-modal';
            m.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,.65); z-index:1900; display:flex; justify-content:center; align-items:center; padding:16px; box-sizing:border-box;';
            document.body.appendChild(m);
        }
        m.style.display = 'flex';
        m.innerHTML = '<div style="background:#fff; color:#0f172a; border-radius:14px; width:100%; max-width:440px; max-height:92vh; overflow-y:auto; padding:18px; box-sizing:border-box;">' + html + '</div>';
    }
    window.wdoClose = function () { var m = $('wdo-modal'); if (m) m.style.display = 'none'; };
    var FIELD = 'width:100%; padding:10px; border:1px solid #cbd5e1; border-radius:8px; margin:4px 0 10px; box-sizing:border-box; font-size:15px; background:#fff;';
    var LABEL = 'font-size:12px; font-weight:bold; color:#334155;';

    // ---- Add another business ----
    window.wdoOpenAddBusiness = function () {
        if (role() !== 'admin' || !sid() || sid() === 'SUPER_ADMIN') return;
        if (blocked()) { alert('Adding a business is not available in the demo or from the Super Admin account. Use a real owner account.'); return; }
        if (!firebase.auth().currentUser) { alert('Please sign out and sign in again with your email, then try again.'); return; }
        var opts = typeOptions().map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('');
        modal(
            '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;"><h3 style="margin:0; font-size:17px;">➕ Add another business</h3>' +
            '<button onclick="wdoClose()" style="border:none; background:#e2e8f0; border-radius:99px; width:34px; height:34px; font-size:16px; cursor:pointer;">✕</button></div>' +
            '<div style="font-size:12px; color:#64748b; margin-bottom:12px;">It is linked to your current login and starts a 14-day free trial of its own.</div>' +
            '<label style="' + LABEL + '">Business type</label><select id="wdo-b-type" style="' + FIELD + '">' + opts + '</select>' +
            '<label style="' + LABEL + '">Store ID (no spaces, lowercase)</label><input id="wdo-b-id" type="text" autocapitalize="none" placeholder="e.g. medstar-hardware" style="' + FIELD + '">' +
            '<label style="' + LABEL + '">Business name</label><input id="wdo-b-name" type="text" placeholder="e.g. Medstar Hardware" style="' + FIELD + '">' +
            '<label style="' + LABEL + '">Business phone number</label><input id="wdo-b-phone" type="tel" placeholder="e.g. 08012345678" style="' + FIELD + '">' +
            '<label style="' + LABEL + '">Business address</label><input id="wdo-b-addr" type="text" style="' + FIELD + '">' +
            '<button id="wdo-b-ok" onclick="wdoSubmitAddBusiness()" style="width:100%; margin-top:4px; padding:14px; border:none; border-radius:12px; font-size:15px; font-weight:800; color:#fff; background:linear-gradient(135deg,#14b8a6 0%,#0284c7 100%); cursor:pointer;">Create business</button>'
        );
    };

    window.wdoSubmitAddBusiness = async function () {
        var user = firebase.auth().currentUser;
        if (!user) { alert('Please sign out and sign in again, then try again.'); return; }
        var d = {
            storeId: ($('wdo-b-id').value || '').trim().toLowerCase(),
            businessName: ($('wdo-b-name').value || '').trim(),
            phone: ($('wdo-b-phone').value || '').trim(),
            address: ($('wdo-b-addr').value || '').trim(),
            pin: '',
            storeType: ($('wdo-b-type').value || '').trim()
        };
        var bad = checkCommon(d);
        if (bad) { alert(bad); return; }
        var btn = $('wdo-b-ok'); if (btn) { btn.disabled = true; btn.textContent = 'Creating...'; }
        try {
            var endsAt = await createStore(user, d);
            wdoClose();
            if (confirm('"' + d.businessName + '" is ready. Its 14-day free trial runs until ' + pretty(endsAt) + '.\n\nOpen it now?')) wdoSwitchTo(d.storeId);
        } catch (e) {
            console.error(e);
            if (e.code === 'wdo/store-taken') alert('Store ID already exists. Please choose another.');
            else if (e.code === 'PERMISSION_DENIED' || /permission_denied/i.test(String(e.message))) alert(permissionMessage());
            else alert('Could not create the business: ' + (e.message || e.code));
            if (btn) { btn.disabled = false; btn.textContent = 'Create business'; }
        }
    };

    // ---- Switch business ----
    window.wdoOpenSwitch = async function () {
        var u = firebase.auth().currentUser;
        if (!u) { alert('Please sign out and sign in again, then try again.'); return; }
        modal('<div style="text-align:center; color:#64748b; padding:20px;">Loading your businesses...</div>');
        try {
            var db = firebase.database();
            var v = (await db.ref('userIndex/' + u.uid).once('value')).val();
            var raw = v && v.storeIds;
            var ids = Array.isArray(raw) ? raw : (raw && typeof raw === 'object' ? Object.keys(raw).map(function (k) { return raw[k]; }) : []);
            var rows = await Promise.all(ids.map(async function (id) {
                var r = await Promise.all([
                    db.ref('stores/' + id + '/members/' + u.uid).once('value').catch(function () { return null; }),
                    db.ref('stores/' + id + '/businessName').once('value').catch(function () { return null; })
                ]);
                var m = r[0] && r[0].val();
                return m ? { id: id, role: m.role || 'Admin', name: (r[1] && r[1].val()) || id } : null;
            }));
            rows = rows.filter(Boolean);
            var list = rows.map(function (r) {
                var here = r.id === sid();
                return '<button ' + (here ? 'disabled ' : '') + 'data-id="' + esc(r.id) + '" onclick="wdoSwitchTo(this.dataset.id)" style="width:100%; text-align:left; margin:0 0 8px; padding:12px; border-radius:10px; border:1px solid ' + (here ? '#86efac' : '#e2e8f0') + '; background:' + (here ? '#f0fdf4' : '#f8fafc') + '; cursor:' + (here ? 'default' : 'pointer') + ';">' +
                    '<span style="display:block; font-weight:bold; font-size:14px; color:#0f172a;">' + esc(r.name) + (here ? ' · current' : '') + '</span>' +
                    '<span style="display:block; font-size:11px; color:#64748b;">' + esc(r.role) + ' · ' + esc(r.id) + '</span></button>';
            }).join('');
            modal('<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;"><h3 style="margin:0; font-size:17px;">🔁 Switch business</h3>' +
                '<button onclick="wdoClose()" style="border:none; background:#e2e8f0; border-radius:99px; width:34px; height:34px; font-size:16px; cursor:pointer;">✕</button></div>' + (list || '<div style="color:#64748b;">No other businesses found.</div>'));
        } catch (e) {
            modal('<div style="color:#b91c1c; padding:12px;">Could not load: ' + esc(e.message) + '</div>');
        }
    };

    // Switching reloads the page (clean state) and signs straight in to the chosen business, no password needed again.
    window.wdoSwitchTo = function (storeId) {
        var u = firebase.auth().currentUser;
        if (!u || !storeId) return;
        try { localStorage.setItem('wdo_switch', JSON.stringify({ uid: u.uid, storeId: storeId, at: Date.now() })); } catch (e) { }
        try { localStorage.setItem('wdae_last_store_' + u.uid, JSON.stringify({ storeId: storeId, at: Date.now() })); } catch (e) { }
        location.reload();
    };

    function resumeSwitch() {
        var raw = null;
        try { raw = JSON.parse(localStorage.getItem('wdo_switch') || 'null'); } catch (e) { }
        try { localStorage.removeItem('wdo_switch'); } catch (e) { }
        if (!raw || !raw.storeId || Date.now() - raw.at > 60000) return;

        var tries = 0;
        var timer = setInterval(async function () {
            var user = window.firebase && firebase.auth && firebase.auth().currentUser;
            if (!user || typeof wdaeCompleteLogin !== 'function') {
                if (++tries >= 30) {
                    clearInterval(timer);
                    alert('Could not switch automatically. Sign in and your chosen business will open.');
                }
                return;
            }
            clearInterval(timer);
            if (user.uid !== raw.uid) return;
            try {
                var db = firebase.database();
                var r = await Promise.all([
                    db.ref('stores/' + raw.storeId + '/members/' + user.uid).once('value'),
                    db.ref('stores/' + raw.storeId + '/businessName').once('value')
                ]);
                var m = r[0].val();
                if (!m) { alert('You do not have access to that business.'); return; }
                await wdaeCompleteLogin({
                    kind: 'member', uid: user.uid, email: user.email, storeId: raw.storeId,
                    storeName: r[1].val() || raw.storeId, role: m.role || 'Admin',
                    branchId: m.branchId || 'main', name: m.name || ''
                }, { fromCache: false });
            } catch (e) { alert('Could not switch: ' + (e.message || e.code)); }
        }, 500);
    }

    // ---- sidebar buttons (just above Business Settings; above Logout if Settings is not there) ----
    if (typeof WDX_PHONE_KEEP !== 'undefined' && Array.isArray(WDX_PHONE_KEEP)) {
        ['switch business', 'add another business'].forEach(function (k) { if (WDX_PHONE_KEEP.indexOf(k) === -1) WDX_PHONE_KEEP.push(k); });
    }
    function findAnchor(wrap) {
        var btns = wrap.querySelectorAll('.sidebar button'), settings = null, logout = null;
        for (var i = 0; i < btns.length; i++) {
            var b = btns[i], t = (b.textContent || '').trim(), oc = b.getAttribute('onclick') || '';
            if (!settings && (oc.indexOf('settings-view') !== -1 || /business settings$/i.test(t))) settings = b;
            if (!logout && /logout$/i.test(t)) logout = b;
        }
        return settings || logout;
    }
    function ensureBtn(id, label, handler, show, logout) {
        var b = $(id);
        if (!show) { if (b) b.remove(); return; }
        if (!b) {
            b = document.createElement('button');
            b.id = id; b.className = 'menu-btn'; b.textContent = label; b.onclick = handler;
            b.style.cssText = 'background:#f0fdf4; color:#15803d; border:1px solid #bbf7d0; border-left:4px solid #22c55e; border-radius:12px; font-weight:700; transform:none; transition:none; animation:none;';
        }
        if (b.parentNode !== logout.parentNode) logout.parentNode.insertBefore(b, logout);
    }
    function tick() {
        try {
            decorateRegister();
            var wrap = $('dashboard-main-wrapper');
            var on = wrap && wrap.classList.contains('active') && sid() && sid() !== 'SUPER_ADMIN';
            var logout = on ? findAnchor(wrap) : null;
            if (!logout) { ensureBtn('wdo-switch-btn', '', null, false); ensureBtn('wdo-add-btn', '', null, false); return; }
            refreshMemCount();
            ensureBtn('wdo-switch-btn', '🔁 Switch business', wdoOpenSwitch, memCount.n > 1 && !blocked(), logout);
            ensureBtn('wdo-add-btn', '➕ Add another business', wdoOpenAddBusiness, role() === 'admin' && !blocked(), logout);
        } catch (e) { console.warn('[open-registration]', e); }
    }

    function start() { resumeSwitch(); tick(); setInterval(tick, 2500); }
    if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})();
