// ==================== WISE DECISION SETTINGS: MODERN TABBED LOOK (v1) ====================
// Load LAST in app.html (after settings-save-patch.js).
// It does NOT rebuild your settings. It re-arranges the cards that already exist (so store-logo-patch,
// pos-mode-patch and settings-save-patch keep working) into tabs, restyles them, and adds:
//   - Profile tab : Business Profile card + Store Logo card + new "Contact, Location & Brand" card
//   - Business tab: payment mode and any other settings cards
//   - Theme tab   : Dark Mode / Use System Theme / Light-Dark preview
//   - Security tab: Change My PIN card
// The floating "Save all changes" button (settings-save-patch.js) stays on Profile / Business / Security.

console.log("Wise Decision settings-modern-patch.js — v1 loaded");

(function () {
    var LS_THEME = 'wdsm_theme';          // 'light' | 'dark' | 'system'
    var LS_DETAILS = 'wdsm_details_';     // + storeId
    var TABS = [
        { id: 'profile',  label: 'Profile',  icon: '👤' },
        { id: 'business', label: 'Business', icon: '🏪' },
        { id: 'theme',    label: 'Theme',    icon: '🎨' },
        { id: 'security', label: 'Security', icon: '🔑' }
    ];
    var activeTab = 'profile';

    function $(id) { return document.getElementById(id); }
    function ws() { return $('workspace-content'); }
    function storeId() { try { return (typeof currentStoreId !== 'undefined') ? currentStoreId : null; } catch (e) { return null; } }

    // ---------- THEME ----------
    function themeMode() { return localStorage.getItem(LS_THEME) || 'light'; }
    function isDark() {
        var m = themeMode();
        if (m === 'dark') return true;
        if (m === 'system') return !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
        return false;
    }
    function applyTheme() { document.body.classList.toggle('wdsm-dark', isDark()); }
    function setTheme(m) { localStorage.setItem(LS_THEME, m); applyTheme(); refreshThemeCard(); }
    applyTheme();
    if (window.matchMedia) {
        try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch (e) {}
    }

    // ---------- CSS ----------
    function injectCss() {
        if ($('wdsm-css')) return;
        var s = document.createElement('style');
        s.id = 'wdsm-css';
        var hide = TABS.map(function (t) {
            return '#workspace-content[data-wdsm-active="' + t.id + '"] [data-wdsm-tab]:not([data-wdsm-tab="' + t.id + '"]){display:none !important;}';
        }).join('\n');
        s.textContent = [
            ':root{--wdsm-brand:#0284c7;}',
            '#wdsm-tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:8px;margin:14px 0 18px;max-width:640px;}',
            '#wdsm-tabs button{display:flex;align-items:center;justify-content:center;gap:8px;padding:12px 10px;border:1px solid transparent;border-radius:12px;background:transparent;color:#64748b;font:700 15px system-ui,sans-serif;cursor:pointer;}',
            '#wdsm-tabs button.on{background:#f1f5f9;border-color:#cbd5e1;color:#0f172a;}',
            '#workspace-content [data-wdsm-tab]{border-radius:18px !important;max-width:640px !important;}',
            '#workspace-content [data-wdsm-tab] input[type=text],#workspace-content [data-wdsm-tab] input[type=password],#workspace-content [data-wdsm-tab] input[type=url],#workspace-content [data-wdsm-tab] textarea,#workspace-content [data-wdsm-tab] select{border-radius:12px !important;padding:12px 14px !important;box-sizing:border-box;}',
            '.wdsm-card-title{margin:0 0 4px;font:800 18px system-ui,sans-serif;color:#0f172a;display:flex;align-items:center;gap:8px;}',
            '.wdsm-card-sub{margin:0 0 16px;font:500 13px system-ui,sans-serif;color:#64748b;}',
            '.wdsm-label{display:block;margin:14px 0 6px;font:700 13px system-ui,sans-serif;color:#475569;}',
            '.wdsm-input{width:100%;box-sizing:border-box;padding:12px 14px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc;font:500 15px system-ui,sans-serif;color:#0f172a;}',
            '.wdsm-row{display:grid;grid-template-columns:1fr 1fr;gap:10px;}',
            '.wdsm-ok{color:#16a34a;font:700 12px system-ui,sans-serif;margin-top:6px;}',
            '.wdsm-bad{color:#dc2626;font:700 12px system-ui,sans-serif;margin-top:6px;}',
            '.wdsm-btn{width:100%;margin-top:16px;padding:13px;border:none;border-radius:12px;background:var(--wdsm-brand);color:#fff;font:800 15px system-ui,sans-serif;cursor:pointer;}',
            '.wdsm-colors{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;}',
            '.wdsm-color{display:flex;flex-direction:column;gap:6px;font:700 12px system-ui,sans-serif;color:#475569;}',
            '.wdsm-color input{width:100%;height:46px;border:1px solid #cbd5e1;border-radius:12px;padding:2px;background:#fff;}',
            '.wdsm-toggle-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 0;border-bottom:1px solid #e2e8f0;}',
            '.wdsm-toggle-row:last-of-type{border-bottom:none;}',
            '.wdsm-toggle-row b{display:block;font:800 16px system-ui,sans-serif;color:#0f172a;}',
            '.wdsm-toggle-row span{font:500 13px system-ui,sans-serif;color:#64748b;}',
            '.wdsm-sw{position:relative;flex:0 0 52px;height:30px;border-radius:99px;background:#cbd5e1;border:none;cursor:pointer;transition:background .2s;}',
            '.wdsm-sw::after{content:"";position:absolute;top:3px;left:3px;width:24px;height:24px;border-radius:50%;background:#fff;transition:left .2s;}',
            '.wdsm-sw.on{background:var(--wdsm-brand);}',
            '.wdsm-sw.on::after{left:25px;}',
            '.wdsm-prev{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:10px;}',
            '.wdsm-prev button{border:2px solid transparent;border-radius:14px;padding:10px;background:transparent;cursor:pointer;font:700 14px system-ui,sans-serif;color:#0f172a;}',
            '.wdsm-prev button.on{border-color:var(--wdsm-brand);}',
            '.wdsm-tile{height:64px;border-radius:12px;margin-bottom:8px;padding:12px;box-sizing:border-box;}',
            '.wdsm-tile i{display:block;height:8px;border-radius:6px;margin-bottom:8px;}',
            '.wdsm-tile.l{background:#fff;border:1px solid #e2e8f0;}.wdsm-tile.l i{background:#e2e8f0;}',
            '.wdsm-tile.d{background:#0f172a;border:1px solid #1e293b;}.wdsm-tile.d i{background:#334155;}',
            // theme tab hides the floating save bar (theme saves instantly)
            '#workspace-content[data-wdsm-active="theme"] #wdss-bar{display:none !important;}',
            hide,
            // ---- dark mode (settings area + workspace; best effort for the rest of the app) ----
            'body.wdsm-dark{background:#0b0b0c !important;color:#e5e7eb;}',
            'body.wdsm-dark .main-content-area,body.wdsm-dark #workspace-content{background:#0b0b0c !important;color:#e5e7eb !important;}',
            'body.wdsm-dark #workspace-content h2,body.wdsm-dark #workspace-content h3,body.wdsm-dark #workspace-content h4,body.wdsm-dark .wdsm-card-title,body.wdsm-dark .wdsm-toggle-row b,body.wdsm-dark .wdsm-prev button{color:#f1f5f9 !important;}',
            'body.wdsm-dark #workspace-content label,body.wdsm-dark #workspace-content p,body.wdsm-dark .wdsm-card-sub,body.wdsm-dark .wdsm-toggle-row span,body.wdsm-dark .wdsm-label{color:#94a3b8 !important;}',
            'body.wdsm-dark #workspace-content [style*="background: #ffffff"],body.wdsm-dark #workspace-content [style*="background:#ffffff"],body.wdsm-dark #workspace-content [style*="background: #fff;"],body.wdsm-dark #workspace-content [style*="background:#fff"],body.wdsm-dark #workspace-content .card,body.wdsm-dark #workspace-content .security-card{background:#161617 !important;border-color:#2a2a2d !important;color:#e5e7eb !important;}',
            'body.wdsm-dark #workspace-content [style*="background: #f8fafc"],body.wdsm-dark #workspace-content [style*="background: #f1f5f9"]{background:#1f1f22 !important;border-color:#2a2a2d !important;}',
            'body.wdsm-dark #workspace-content input,body.wdsm-dark #workspace-content textarea,body.wdsm-dark #workspace-content select,body.wdsm-dark .wdsm-input{background:#212123 !important;border-color:#33333a !important;color:#f1f5f9 !important;}',
            'body.wdsm-dark #workspace-content table{background:#161617 !important;}',
            'body.wdsm-dark #workspace-content th{background:#1f1f22 !important;color:#94a3b8 !important;}',
            'body.wdsm-dark #workspace-content td{color:#e5e7eb !important;border-color:#2a2a2d !important;}',
            'body.wdsm-dark #wdsm-tabs{background:#161617;border-color:#2a2a2d;}',
            'body.wdsm-dark #wdsm-tabs button{color:#94a3b8;}',
            'body.wdsm-dark #wdsm-tabs button.on{background:#212123;border-color:#3a3a40;color:#fff;}',
            'body.wdsm-dark .wdsm-toggle-row{border-color:#2a2a2d;}',
            'body.wdsm-dark .wdsm-color input{background:#212123;border-color:#33333a;}'
        ].join('\n');
        document.head.appendChild(s);
    }

    // ---------- PAGE DETECTION ----------
    function onSettingsPage() {
        var w = ws();
        if (!w) return false;
        var h = w.querySelector('h2');
        return !!(h && /business settings/i.test(h.textContent || '')) && !!w.querySelector('#settings-store-name');
    }

    function classify(card) {
        if (card.querySelector('#settings-current-pin') || card.id === 'settings-pin-change-section') return 'security';
        if (card.querySelector('#settings-store-name') || /store logo/i.test(card.textContent || '')) return 'profile';
        return 'business';
    }

    // ---------- DETAILS CARD (contact, location, brand) ----------
    function loadDetails() {
        var sid = storeId() || 'x';
        try { return JSON.parse(localStorage.getItem(LS_DETAILS + sid) || '{}'); } catch (e) { return {}; }
    }
    function fillDetails(d) {
        var map = { whatsapp: 'wdsm-wa', website: 'wdsm-web', email: 'wdsm-email', city: 'wdsm-city', state: 'wdsm-state', country: 'wdsm-country', tagline: 'wdsm-tagline', primary: 'wdsm-c1', secondary: 'wdsm-c2', accent: 'wdsm-c3' };
        Object.keys(map).forEach(function (k) { var el = $(map[k]); if (el && d[k] != null && d[k] !== '') el.value = d[k]; });
        if (d.primary) document.documentElement.style.setProperty('--wdsm-brand', d.primary);
    }
    function buildDetailsCard() {
        var c = document.createElement('div');
        c.id = 'wdsm-details-card';
        c.setAttribute('data-wdsm-tab', 'profile');
        c.style.cssText = 'margin:20px 0;padding:25px;background:#fff;border:1px solid #eef2f7;box-shadow:0 6px 18px rgba(15,23,42,.06);';
        c.innerHTML =
            '<h3 class="wdsm-card-title">✉️ Contact Information</h3><p class="wdsm-card-sub">How customers can reach you</p>' +
            '<label class="wdsm-label">Email</label><input class="wdsm-input" id="wdsm-email" type="text" placeholder="you@example.com" autocapitalize="none">' +
            '<label class="wdsm-label">WhatsApp</label><input class="wdsm-input" id="wdsm-wa" type="text" placeholder="08012345678">' +
            '<div id="wdsm-wa-msg"></div>' +
            '<label class="wdsm-label">Website</label><input class="wdsm-input" id="wdsm-web" type="text" placeholder="https://" autocapitalize="none">' +
            '<label class="wdsm-label">Tagline</label><input class="wdsm-input" id="wdsm-tagline" type="text" placeholder="e.g. Shop Smart, Shop Online">' +
            '<h3 class="wdsm-card-title" style="margin-top:26px;">📍 Location</h3><p class="wdsm-card-sub">Where your business is located</p>' +
            '<div class="wdsm-row"><div><label class="wdsm-label" style="margin-top:0">City</label><input class="wdsm-input" id="wdsm-city" type="text"></div>' +
            '<div><label class="wdsm-label" style="margin-top:0">State</label><input class="wdsm-input" id="wdsm-state" type="text"></div></div>' +
            '<label class="wdsm-label">Country</label><input class="wdsm-input" id="wdsm-country" type="text" value="Nigeria">' +
            '<h3 class="wdsm-card-title" style="margin-top:26px;">🎨 Brand Palette</h3><p class="wdsm-card-sub">Colours for your brand</p>' +
            '<div class="wdsm-colors">' +
            '<label class="wdsm-color">Primary<input type="color" id="wdsm-c1" value="#0284c7"></label>' +
            '<label class="wdsm-color">Secondary<input type="color" id="wdsm-c2" value="#f1f5f9"></label>' +
            '<label class="wdsm-color">Accent<input type="color" id="wdsm-c3" value="#c4b5fd"></label></div>' +
            '<button class="wdsm-btn" id="wdsm-save-details">Save contact, location & brand</button>' +
            '<div id="wdsm-details-msg" style="margin-top:8px;font:600 13px system-ui,sans-serif;"></div>';
        c.querySelector('#wdsm-wa').addEventListener('input', checkWhatsApp);
        c.querySelector('#wdsm-save-details').addEventListener('click', saveDetails);
        return c;
    }

    function validNgPhone(v) {
        v = String(v || '').replace(/[\s\-()]/g, '');
        return /^(0|\+?234)?[789][01]\d{8}$/.test(v);
    }
    function phoneHint(inputId, msgId) {
        var i = $(inputId), m = $(msgId);
        if (!i || !m) return;
        var v = (i.value || '').trim();
        if (!v) { m.innerHTML = ''; i.style.borderColor = ''; return; }
        if (validNgPhone(v)) { m.className = 'wdsm-ok'; m.textContent = '✔ Valid phone number'; i.style.borderColor = '#16a34a'; }
        else { m.className = 'wdsm-bad'; m.textContent = 'Check this number (e.g. 08012345678)'; i.style.borderColor = '#dc2626'; }
    }
    function checkWhatsApp() { phoneHint('wdsm-wa', 'wdsm-wa-msg'); }

    function saveDetails() {
        var d = {
            email: $('wdsm-email').value.trim(), whatsapp: $('wdsm-wa').value.trim(), website: $('wdsm-web').value.trim(),
            tagline: $('wdsm-tagline').value.trim(), city: $('wdsm-city').value.trim(), state: $('wdsm-state').value.trim(),
            country: $('wdsm-country').value.trim(), primary: $('wdsm-c1').value, secondary: $('wdsm-c2').value, accent: $('wdsm-c3').value
        };
        var msg = $('wdsm-details-msg'), sid = storeId();
        if (d.whatsapp && !validNgPhone(d.whatsapp)) { msg.style.color = '#dc2626'; msg.textContent = 'WhatsApp number looks wrong.'; return; }
        localStorage.setItem(LS_DETAILS + (sid || 'x'), JSON.stringify(d));
        document.documentElement.style.setProperty('--wdsm-brand', d.primary);
        msg.style.color = '#16a34a'; msg.textContent = '✅ Saved on this device';
        try {
            if (sid && window.firebase && firebase.database) {
                firebase.database().ref('stores/' + sid + '/profile').set(d).then(function () {
                    msg.textContent = '✅ Saved to cloud';
                }).catch(function () {
                    msg.style.color = '#b45309';
                    msg.textContent = '⚠ Saved on this device only (add "profile" to your Firebase rules to save to cloud)';
                });
            }
        } catch (e) { /* local save already done */ }
    }

    function loadDetailsFromCloud() {
        var sid = storeId();
        fillDetails(loadDetails());
        try {
            if (sid && window.firebase && firebase.database) {
                firebase.database().ref('stores/' + sid + '/profile').once('value').then(function (s) {
                    var v = s.val();
                    if (v) { localStorage.setItem(LS_DETAILS + sid, JSON.stringify(v)); fillDetails(v); }
                }).catch(function () {});
            }
        } catch (e) {}
    }

    // ---------- THEME CARD ----------
    function buildThemeCard() {
        var c = document.createElement('div');
        c.id = 'wdsm-theme-card';
        c.setAttribute('data-wdsm-tab', 'theme');
        c.style.cssText = 'margin:20px 0;padding:25px;background:#fff;border:1px solid #eef2f7;box-shadow:0 6px 18px rgba(15,23,42,.06);';
        c.innerHTML =
            '<h3 class="wdsm-card-title">🎨 Appearance</h3><p class="wdsm-card-sub">Customize how the app looks</p>' +
            '<div class="wdsm-toggle-row"><div><b>Dark Mode</b><span id="wdsm-dm-sub">Light theme is enabled</span></div><button class="wdsm-sw" id="wdsm-sw-dark" aria-label="Dark mode"></button></div>' +
            '<div class="wdsm-toggle-row"><div><b>Use System Theme</b><span>Automatically match your device settings</span></div><button class="wdsm-sw" id="wdsm-sw-sys" aria-label="Use system theme"></button></div>' +
            '<h3 class="wdsm-card-title" style="margin-top:22px;font-size:16px;">Preview</h3>' +
            '<div class="wdsm-prev"><button id="wdsm-pv-l"><div class="wdsm-tile l"><i style="width:60%"></i><i style="width:90%"></i></div>Light</button>' +
            '<button id="wdsm-pv-d"><div class="wdsm-tile d"><i style="width:60%"></i><i style="width:90%"></i></div>Dark</button></div>';
        c.querySelector('#wdsm-sw-dark').onclick = function () { setTheme(isDark() && themeMode() !== 'system' ? 'light' : 'dark'); };
        c.querySelector('#wdsm-sw-sys').onclick = function () { setTheme(themeMode() === 'system' ? (isDark() ? 'dark' : 'light') : 'system'); };
        c.querySelector('#wdsm-pv-l').onclick = function () { setTheme('light'); };
        c.querySelector('#wdsm-pv-d').onclick = function () { setTheme('dark'); };
        return c;
    }
    function refreshThemeCard() {
        var m = themeMode(), d = isDark();
        var a = $('wdsm-sw-dark'), b = $('wdsm-sw-sys'), sub = $('wdsm-dm-sub');
        if (a) a.classList.toggle('on', d);
        if (b) b.classList.toggle('on', m === 'system');
        if (sub) sub.textContent = d ? 'Dark theme is enabled' : 'Light theme is enabled';
        var l = $('wdsm-pv-l'), dk = $('wdsm-pv-d');
        if (l) l.classList.toggle('on', !d);
        if (dk) dk.classList.toggle('on', d);
    }

    // ---------- TABS ----------
    function buildTabs() {
        var bar = document.createElement('div');
        bar.id = 'wdsm-tabs';
        TABS.forEach(function (t) {
            var b = document.createElement('button');
            b.type = 'button';
            b.setAttribute('data-tab', t.id);
            b.textContent = t.icon + ' ' + t.label;
            b.onclick = function () { setTab(t.id); };
            bar.appendChild(b);
        });
        return bar;
    }
    function setTab(id) {
        activeTab = id;
        var w = ws();
        if (!w) return;
        w.setAttribute('data-wdsm-active', id);
        var bar = $('wdsm-tabs');
        if (bar) bar.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === id); });
        try { window.scrollTo(0, 0); } catch (e) {}
    }

    function arrange() {
        var w = ws();
        injectCss();

        if (!$('wdsm-tabs')) {
            var h = w.querySelector('h2');
            h.textContent = 'Settings';
            h.parentNode.insertBefore(buildTabs(), h.nextSibling);
        }
        if (!$('wdsm-details-card')) {
            var anchor = $('wdsm-tabs');
            var dc = buildDetailsCard();
            // place after the store logo card if present, else after the tabs
            w.appendChild(dc);
            loadDetailsFromCloud();
        }
        if (!$('wdsm-theme-card')) { w.appendChild(buildThemeCard()); refreshThemeCard(); }

        // tag every other card
        Array.prototype.forEach.call(w.children, function (el) {
            if (el.tagName === 'H2' || el.id === 'wdsm-tabs' || el.id === 'wdss-bar' || el.hasAttribute('data-wdsm-tab')) return;
            if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
            el.setAttribute('data-wdsm-tab', classify(el));
        });

        // phone validity hint under the main phone field
        var ph = $('settings-store-phone');
        if (ph && !ph.getAttribute('data-wdsm-hint')) {
            ph.setAttribute('data-wdsm-hint', '1');
            var m = document.createElement('div');
            m.id = 'wdsm-ph-msg';
            ph.parentNode.insertBefore(m, ph.nextSibling);
            ph.addEventListener('input', function () { phoneHint('settings-store-phone', 'wdsm-ph-msg'); });
            phoneHint('settings-store-phone', 'wdsm-ph-msg');
        }

        // keep the floating save bar last
        var bar = $('wdss-bar');
        if (bar && w.lastElementChild !== bar) w.appendChild(bar);

        if (w.getAttribute('data-wdsm-active') !== activeTab) setTab(activeTab);
    }

    function tick() {
        try {
            if (!onSettingsPage()) {
                var w = ws();
                if (w) w.removeAttribute('data-wdsm-active');
                return;
            }
            arrange();
        } catch (e) { console.warn('[settings-modern]', e); }
    }

    window.addEventListener('load', function () { applyTheme(); setTimeout(tick, 1200); });
    var busy = false;
    function startObs() {
        new MutationObserver(function () {
            if (busy) return; busy = true;
            setTimeout(function () { busy = false; tick(); }, 250);
        }).observe(document.body, { childList: true, subtree: true });
    }
    if (document.body) startObs(); else document.addEventListener('DOMContentLoaded', startObs);
    setInterval(tick, 2000);
})();
