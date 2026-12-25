// ==================== WISE DECISION SETTINGS: NEW LOOK (v3) ====================
// Load LAST in app.html (after settings-save-patch.js).
//
// SAFE BY DESIGN: your existing settings cards (profile, store logo, payment mode, PIN, etc.) are NOT rebuilt.
// They are kept alive, moved into a new layout and restyled, so every save / upload / toggle keeps working
// exactly as before (store-logo-patch, pos-mode-patch, settings-save-patch, etc.).
//
// What you get:
//   - Hero header: logo, business name, Store ID, profile-completeness meter that updates as you type
//   - Tabs: Profile | Business | Appearance  (Change PIN card is hidden: login is email + password now)
//   - Search box: type "logo", "pin", "payment"... and the matching cards appear
//   - Appearance: Dark mode, "Use system theme", Light/Dark preview, 6 accent colours
//   - New card: Contact, Location & Brand (WhatsApp, website, city/state/country, colours)
//   - Receipts tab: footer message, paper size (58/80mm), show/hide address+phone, bank details printed on receipts
//   - Business tab: default low-stock level for NEW products
//   - Alerts tab: stock/expiry alerts switch (daily summary + pending payment flags are saved, see wdPref())
//   - Account tab: signed-in email, change password, reset link, subscription, log out
//   - v3: the Store Logo card (store-logo-patch.js) and the "How do you take payment?" card (pos-mode-patch.js)
//         are now built natively in this layout. They still use those patches' own functions
//         (wdLogoProcessFile, wdSaveStoreLogo, wdGetShowLogo, wdpSaveMode ...), so behaviour is identical.
//         The old cards stay in the page, hidden, so nothing in those patches breaks.
//   - "Save all changes" bar shows a "● Unsaved changes" flag when you edit something

console.log("Wise Decision settings-modern-patch.js — v3 loaded");

(function () {
    var LS_THEME = 'wdsm_theme', LS_ACCENT = 'wdsm_accent', LS_DETAILS = 'wdsm_details_';
    var TABS = [
            var TABS = [
        { id: 'profile',  label: 'Profile',    icon: '👤' },
        { id: 'business', label: 'Business',   icon: '🏪' },
        { id: 'receipt',  label: 'Receipts',   icon: '🧾' },
        { id: 'alerts',   label: 'Alerts',     icon: '🔔' },
        { id: 'directory', label: 'Online Visibility', icon: '🌍' },
        { id: 'theme',    label: 'Appearance', icon: '🎨' },
        { id: 'account',  label: 'Account',    icon: '🔐' }
    ];
    var ACCENTS = ['#0284c7', '#14b8a6', '#7c3aed', '#16a34a', '#e11d48', '#d97706'];
    var activeTab = 'profile';

    function $(id) { return document.getElementById(id); }
    function ws() { return $('workspace-content'); }
    function storeId() { try { return (typeof currentStoreId !== 'undefined') ? currentStoreId : null; } catch (e) { return null; } }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

    // ---------- THEME + ACCENT ----------
    function themeMode() { return localStorage.getItem(LS_THEME) || 'light'; }
    function isDark() {
        var m = themeMode();
        if (m === 'dark') return true;
        if (m === 'system') return !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
        return false;
    }
    function applyTheme() { document.body.classList.toggle('wdsm-dark', isDark()); }
    function applyAccent(c) { if (c) document.documentElement.style.setProperty('--wdsm-brand', c); }
    function setTheme(m) { localStorage.setItem(LS_THEME, m); applyTheme(); refreshThemeCard(); }
    applyTheme();
    applyAccent(localStorage.getItem(LS_ACCENT));
    if (window.matchMedia) { try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch (e) {} }

    // ---------- CSS ----------
    function injectCss() {
        if ($('wdsm-css')) return;
        var s = document.createElement('style');
        s.id = 'wdsm-css';
        var hideRules = TABS.map(function (t) {
            return '#workspace-content[data-wdsm-active="' + t.id + '"]:not([data-wdsm-searching]) [data-wdsm-tab]:not([data-wdsm-tab="' + t.id + '"]){display:none !important;}';
        }).join('\n');
        s.textContent = [
            ':root{--wdsm-brand:#0284c7;}',
            '#workspace-content > h2.wdsm-h2{display:none;}',
            // hero
            '#wdsm-hero{max-width:640px;border-radius:22px;padding:20px;margin:6px 0 14px;color:#fff;background:linear-gradient(135deg,var(--wdsm-brand) 0%,#0f172a 130%);box-shadow:0 14px 34px rgba(15,23,42,.22);position:relative;overflow:hidden;}',
            '#wdsm-hero::after{content:"";position:absolute;right:-40px;top:-40px;width:150px;height:150px;border-radius:50%;background:rgba(255,255,255,.12);}',
            '#wdsm-hero .hr{display:flex;align-items:center;gap:14px;position:relative;z-index:1;}',
            '#wdsm-av{flex:0 0 68px;width:68px;height:68px;border-radius:18px;background:#fff;color:var(--wdsm-brand);display:flex;align-items:center;justify-content:center;font:900 30px system-ui,sans-serif;overflow:hidden;box-shadow:0 6px 16px rgba(0,0,0,.25);}',
            '#wdsm-av img{width:100%;height:100%;object-fit:contain;}',
            '#wdsm-hname{font:900 20px/1.2 system-ui,sans-serif;word-break:break-word;}',
            '#wdsm-hchips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;}',
            '#wdsm-hchips span{background:rgba(255,255,255,.18);border-radius:99px;padding:4px 10px;font:700 11px system-ui,sans-serif;}',
            '#wdsm-meter{margin-top:16px;position:relative;z-index:1;}',
            '#wdsm-meter .top{display:flex;justify-content:space-between;font:700 12px system-ui,sans-serif;opacity:.95;margin-bottom:6px;}',
            '#wdsm-meter .bar{height:8px;border-radius:99px;background:rgba(255,255,255,.25);overflow:hidden;}',
            '#wdsm-meter .bar i{display:block;height:100%;width:0;background:#fff;border-radius:99px;transition:width .4s;}',
            '#wdsm-meter .hint{margin-top:6px;font:600 11px system-ui,sans-serif;opacity:.85;}',
            // search + tabs
            '#wdsm-search{max-width:640px;margin:0 0 10px;}',
            '#wdsm-search input{width:100%;box-sizing:border-box;padding:13px 16px;border:1px solid #cbd5e1;border-radius:14px;background:#fff;font:500 15px system-ui,sans-serif;color:#0f172a;}',
            '#wdsm-tabs{display:flex;gap:8px;overflow-x:auto;padding:4px 2px 10px;margin:0 0 6px;max-width:640px;-webkit-overflow-scrolling:touch;scrollbar-width:none;}',
            '#wdsm-tabs::-webkit-scrollbar{display:none;}',
            '#wdsm-tabs button{flex:0 0 auto;display:flex;align-items:center;gap:6px;padding:11px 16px;border:1px solid #e2e8f0;border-radius:99px;background:#fff;color:#475569;font:700 14px system-ui,sans-serif;cursor:pointer;white-space:nowrap;}',
            '#wdsm-tabs button.on{background:var(--wdsm-brand);border-color:var(--wdsm-brand);color:#fff;box-shadow:0 6px 16px rgba(2,132,199,.28);}',
            // cards
            '#workspace-content [data-wdsm-tab]{border-radius:20px !important;max-width:640px !important;}',
            '#workspace-content [data-wdsm-tab] input[type=text],#workspace-content [data-wdsm-tab] input[type=password],#workspace-content [data-wdsm-tab] input[type=url],#workspace-content [data-wdsm-tab] textarea,#workspace-content [data-wdsm-tab] select{border-radius:12px !important;padding:12px 14px !important;box-sizing:border-box;}',
            '#workspace-content [data-wdsm-tab] .btn-action-primary{background:var(--wdsm-brand);}',
            '.wdsm-title{margin:0 0 4px;font:800 18px system-ui,sans-serif;color:#0f172a;display:flex;align-items:center;gap:8px;}',
            '.wdsm-sub{margin:0 0 16px;font:500 13px system-ui,sans-serif;color:#64748b;}',
            '.wdsm-label{display:block;margin:14px 0 6px;font:700 13px system-ui,sans-serif;color:#475569;}',
            '.wdsm-input{width:100%;box-sizing:border-box;padding:12px 14px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc;font:500 15px system-ui,sans-serif;color:#0f172a;}',
            '.wdsm-row{display:grid;grid-template-columns:1fr 1fr;gap:10px;}',
            '.wdsm-ok{color:#16a34a;font:700 12px system-ui,sans-serif;margin-top:6px;}',
            '.wdsm-bad{color:#dc2626;font:700 12px system-ui,sans-serif;margin-top:6px;}',
            '.wdsm-btn{width:100%;margin-top:16px;padding:13px;border:none;border-radius:12px;background:var(--wdsm-brand);color:#fff;font:800 15px system-ui,sans-serif;cursor:pointer;}',
            '.wdsm-colors{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;}',
            '.wdsm-color{display:flex;flex-direction:column;gap:6px;font:700 12px system-ui,sans-serif;color:#475569;}',
            '.wdsm-color input{width:100%;height:46px;border:1px solid #cbd5e1;border-radius:12px;padding:2px;background:#fff;}',
            // toggles / preview / swatches
            '.wdsm-toggle-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 0;border-bottom:1px solid #e2e8f0;}',
            '.wdsm-toggle-row b{display:block;font:800 16px system-ui,sans-serif;color:#0f172a;}',
            '.wdsm-toggle-row span{font:500 13px system-ui,sans-serif;color:#64748b;}',
            '.wdsm-sw{position:relative;flex:0 0 52px;height:30px;border-radius:99px;background:#cbd5e1;border:none;cursor:pointer;transition:background .2s;}',
            '.wdsm-sw::after{content:"";position:absolute;top:3px;left:3px;width:24px;height:24px;border-radius:50%;background:#fff;transition:left .2s;}',
            '.wdsm-sw.on{background:var(--wdsm-brand);}.wdsm-sw.on::after{left:25px;}',
            '.wdsm-prev{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:10px;}',
            '.wdsm-prev button{border:2px solid transparent;border-radius:14px;padding:10px;background:transparent;cursor:pointer;font:700 14px system-ui,sans-serif;color:#0f172a;}',
            '.wdsm-prev button.on{border-color:var(--wdsm-brand);}',
            '.wdsm-tile{height:64px;border-radius:12px;margin-bottom:8px;padding:12px;box-sizing:border-box;}',
            '.wdsm-tile i{display:block;height:8px;border-radius:6px;margin-bottom:8px;}',
            '.wdsm-tile.l{background:#fff;border:1px solid #e2e8f0;}.wdsm-tile.l i{background:#e2e8f0;}',
            '.wdsm-tile.d{background:#0f172a;border:1px solid #1e293b;}.wdsm-tile.d i{background:#334155;}',
            '.wdsm-sws{display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;}',
            '.wdsm-sws button{width:44px;height:44px;border-radius:50%;border:3px solid transparent;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.2);}',
            '.wdsm-sws button.on{border-color:#fff;outline:3px solid var(--wdsm-brand);}',
            '.wdsm-btn.sec{background:#f1f5f9;color:#0f172a;border:1px solid #cbd5e1;}',
            '.wdsm-btn.red{background:#dc2626;}',
            '.wdsm-logo-prev{display:flex;align-items:center;justify-content:center;min-height:120px;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:16px;padding:16px;margin-bottom:10px;color:#94a3b8;font:600 13px system-ui,sans-serif;}',
            '.wdsm-logo-prev img{width:160px;height:160px;max-width:100%;object-fit:contain;background:#fff;border-radius:14px;border:1px solid #e2e8f0;padding:6px;}',
            '.wdsm-hint{margin:0 0 14px;font:500 12px system-ui,sans-serif;color:#64748b;}',
            '.wdsm-btnrow{display:flex;gap:10px;margin-bottom:6px;}',
            '.wdsm-opt{display:block;border:2px solid #e2e8f0;border-radius:16px;padding:14px 16px;margin-bottom:10px;cursor:pointer;}',
            '.wdsm-opt b{display:block;font:800 15px system-ui,sans-serif;color:#0f172a;margin-bottom:4px;}',
            '.wdsm-opt span{font:500 13px system-ui,sans-serif;color:#64748b;}',
            '.wdsm-opt.on{border-color:var(--wdsm-brand);background:#f1f5f9;}',
            'body.wdsm-dark .wdsm-logo-prev{background:#1f1f22;border-color:#33333a;}',
            'body.wdsm-dark .wdsm-opt{border-color:#2a2a2d;}',
            'body.wdsm-dark .wdsm-opt b{color:#f1f5f9;}',
            'body.wdsm-dark .wdsm-opt span,body.wdsm-dark .wdsm-hint{color:#94a3b8;}',
            'body.wdsm-dark .wdsm-opt.on{background:#212123;border-color:var(--wdsm-brand);}',
            'textarea.wdsm-input{resize:vertical;font-family:inherit;}',
            '.wdsm-acc{display:flex;align-items:center;gap:10px;background:#f1f5f9;border:1px solid #e2e8f0;border-radius:14px;padding:12px 14px;margin-bottom:6px;font:700 14px system-ui,sans-serif;color:#0f172a;word-break:break-all;}',
            'body.wdsm-no-stock #wdsa-badge,body.wdsm-no-stock #workspace-content .alert-card-box{display:none !important;}',
            'body.wdsm-dark .wdsm-btn.sec{background:#212123;border-color:#33333a;color:#f1f5f9;}',
            'body.wdsm-dark .wdsm-acc{background:#212123;border-color:#33333a;color:#f1f5f9;}',
            // search mode + theme tab + save bar
            '#workspace-content[data-wdsm-searching] [data-wdsm-tab]:not(.wdsm-miss){display:block !important;}',
            '#workspace-content[data-wdsm-searching] [data-wdsm-tab].wdsm-miss{display:none !important;}',
            ['directory', 'receipt', 'alerts', 'theme', 'account']  .map(function (t) { return '#workspace-content[data-wdsm-active="' + t + '"]:not([data-wdsm-searching]) #wdss-bar'; }).join(',') + '{display:none !important;}',
            '#wdss-bar #wdss-save{background:linear-gradient(135deg,var(--wdsm-brand) 0%,#0f172a 160%) !important;box-shadow:0 10px 24px rgba(2,132,199,.35) !important;}',
            '#wdss-bar[data-dirty="1"]::before{content:"● Unsaved changes";display:block;text-align:center;margin:0 auto 6px;width:max-content;background:#fef3c7;color:#92400e;border-radius:99px;padding:4px 12px;font:800 12px system-ui,sans-serif;}',
            hideRules,
            // ---- full takeover: old cards hidden/normalised so the whole page has ONE look ----
            '#workspace-content [data-wdsm-legacy]{display:none !important;}',
            '#workspace-content > [data-wdsm-tab]{background:#fff !important;border:1px solid #e5e7eb !important;border-radius:22px !important;padding:22px !important;margin:0 0 16px !important;box-shadow:none !important;max-width:640px !important;}',
            '#workspace-content > [data-wdsm-tab] h3:not(.wdsm-title){margin:0 0 8px !important;padding:0 !important;border:none !important;font-size:18px !important;font-weight:800 !important;color:#0f172a;}',
            '#workspace-content #wdsm-tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;overflow:visible;background:#fff;border:1px solid #e5e7eb;border-radius:22px;padding:8px;margin:0 0 16px;max-width:640px;}',
            '#workspace-content #wdsm-tabs button{justify-content:center;padding:13px 8px;border:1px solid transparent;border-radius:14px;background:transparent;color:#64748b;font:700 15px system-ui,sans-serif;box-shadow:none;}',
            '#workspace-content #wdsm-tabs button.on{background:#f1f5f9;border-color:var(--wdsm-brand);color:var(--wdsm-brand);box-shadow:none;}',
            '#wdsm-search input{border-radius:16px;}',
            'body.wdsm-dark #workspace-content > [data-wdsm-tab]{background:#161617 !important;border-color:#2a2a2d !important;}',
            'body.wdsm-dark #workspace-content > [data-wdsm-tab] h3:not(.wdsm-title){color:#f1f5f9 !important;}',
            'body.wdsm-dark #workspace-content #wdsm-tabs{background:#161617;border-color:#2a2a2d;}',
            'body.wdsm-dark #workspace-content #wdsm-tabs button:not(.on){background:transparent;border-color:transparent;color:#94a3b8;}',
            'body.wdsm-dark #workspace-content #wdsm-tabs button.on{background:#212123;}',
            // PIN login is no longer used (email + password now): hide the Change PIN card everywhere
            '#workspace-content [data-wdsm-tab="security"],#workspace-content #settings-pin-change-section{display:none !important;}',
            // dark
            'body.wdsm-dark{background:#0b0b0c !important;color:#e5e7eb;}',
            'body.wdsm-dark .main-content-area,body.wdsm-dark #workspace-content{background:#0b0b0c !important;color:#e5e7eb !important;}',
            'body.wdsm-dark #workspace-content h2,body.wdsm-dark #workspace-content h3,body.wdsm-dark #workspace-content h4,body.wdsm-dark .wdsm-title,body.wdsm-dark .wdsm-toggle-row b,body.wdsm-dark .wdsm-prev button{color:#f1f5f9 !important;}',
            'body.wdsm-dark #workspace-content label,body.wdsm-dark #workspace-content p,body.wdsm-dark .wdsm-sub,body.wdsm-dark .wdsm-toggle-row span,body.wdsm-dark .wdsm-label{color:#94a3b8 !important;}',
            'body.wdsm-dark #workspace-content [style*="background: #ffffff"],body.wdsm-dark #workspace-content [style*="background:#ffffff"],body.wdsm-dark #workspace-content [style*="background: #fff;"],body.wdsm-dark #workspace-content [style*="background:#fff"],body.wdsm-dark #workspace-content .card,body.wdsm-dark #workspace-content .security-card{background:#161617 !important;border-color:#2a2a2d !important;color:#e5e7eb !important;}',
            'body.wdsm-dark #workspace-content [style*="background: #f8fafc"],body.wdsm-dark #workspace-content [style*="background: #f1f5f9"]{background:#1f1f22 !important;border-color:#2a2a2d !important;}',
            'body.wdsm-dark #workspace-content input,body.wdsm-dark #workspace-content textarea,body.wdsm-dark #workspace-content select,body.wdsm-dark .wdsm-input,body.wdsm-dark #wdsm-search input{background:#212123 !important;border-color:#33333a !important;color:#f1f5f9 !important;}',
            'body.wdsm-dark #workspace-content table{background:#161617 !important;}',
            'body.wdsm-dark #workspace-content th{background:#1f1f22 !important;color:#94a3b8 !important;}',
            'body.wdsm-dark #workspace-content td{color:#e5e7eb !important;border-color:#2a2a2d !important;}',
            'body.wdsm-dark #wdsm-tabs button:not(.on){background:#161617;border-color:#2a2a2d;color:#94a3b8;}',
            'body.wdsm-dark .wdsm-toggle-row{border-color:#2a2a2d;}',
            'body.wdsm-dark .wdsm-color input{background:#212123;border-color:#33333a;}'
        ].join('\n');
        document.head.appendChild(s);
    }

    // ---------- PAGE DETECTION / CLASSIFY ----------
    function onSettingsPage() {
        var w = ws();
        if (!w) return false;
        if (w.querySelector('#wdsm-hero') && w.querySelector('#settings-store-name')) return true;
        var h = w.querySelector('h2');
        return !!(h && /business settings|^settings$/i.test((h.textContent || '').trim())) && !!w.querySelector('#settings-store-name');
    }
    function classify(card) {
        if (card.id === 'settings-pin-change-section' || card.querySelector('#settings-current-pin')) return 'security';
        if (card.querySelector('#settings-store-name') || /store logo/i.test(card.textContent || '')) return 'profile';
        return 'business';
    }

    // ---------- HERO ----------
    function buildHero() {
        var h = document.createElement('div');
        h.id = 'wdsm-hero';
        h.innerHTML =
            '<div class="hr"><div id="wdsm-av">W</div><div><div id="wdsm-hname">Your Business</div><div id="wdsm-hchips"></div></div></div>' +
            '<div id="wdsm-meter"><div class="top"><span>Profile completeness</span><span id="wdsm-pct">0%</span></div><div class="bar"><i id="wdsm-fill"></i></div><div class="hint" id="wdsm-hint"></div></div>';
        return h;
    }
    function findLogoSrc() {
        var cards = ws().querySelectorAll('[data-wdsm-tab="profile"]');
        for (var i = 0; i < cards.length; i++) {
            if (/store logo/i.test(cards[i].textContent || '')) {
                var im = cards[i].querySelector('img');
                if (im && im.getAttribute('src')) return im.getAttribute('src');
            }
        }
        return null;
    }
    function val(id) { var e = $(id); return e ? (e.value || '').trim() : ''; }
    function updateHero() {
        if (!$('wdsm-hero')) return;
        var name = val('settings-store-name'), phone = val('settings-store-phone'), sid = storeId();
        $('wdsm-hname').textContent = name || 'Your Business';
        var chips = [];
        if (sid) chips.push('🆔 ' + esc(sid));
        if (phone) chips.push('📞 ' + esc(phone));
        if (val('wdsm-city')) chips.push('📍 ' + esc(val('wdsm-city')));
        var ch = chips.map(function (c) { return '<span>' + c + '</span>'; }).join('');
        if ($('wdsm-hchips').getAttribute('data-k') !== ch) { $('wdsm-hchips').innerHTML = ch; $('wdsm-hchips').setAttribute('data-k', ch); }

        var src = findLogoSrc(), av = $('wdsm-av'), key = src || ('i:' + (name || 'W').charAt(0));
        if (av.getAttribute('data-k') !== key) {
            av.setAttribute('data-k', key);
            if (src) { av.innerHTML = '<img alt="">'; av.firstChild.src = src; }
            else av.textContent = (name || 'W').charAt(0).toUpperCase();
        }

        var checks = [
            ['Business name', !!name], ['Phone', !!phone], ['Address', !!val('settings-store-address')],
            ['Logo', !!src], ['WhatsApp', !!val('wdsm-wa')], ['City', !!val('wdsm-city')]
        ];
        var done = checks.filter(function (c) { return c[1]; }).length;
        var pct = Math.round(done / checks.length * 100);
        $('wdsm-pct').textContent = pct + '%';
        $('wdsm-fill').style.width = pct + '%';
        var missing = checks.filter(function (c) { return !c[1]; }).map(function (c) { return c[0]; });
        $('wdsm-hint').textContent = missing.length ? 'Still to add: ' + missing.slice(0, 3).join(', ') + (missing.length > 3 ? '…' : '') : '🎉 Your profile is complete';
    }

    // ---------- DETAILS CARD ----------
    function loadDetails() { try { return JSON.parse(localStorage.getItem(LS_DETAILS + (storeId() || 'x')) || '{}'); } catch (e) { return {}; } }
    function fillDetails(d) {
        var map = { whatsapp: 'wdsm-wa', website: 'wdsm-web', email: 'wdsm-email', city: 'wdsm-city', state: 'wdsm-state', country: 'wdsm-country', tagline: 'wdsm-tagline', primary: 'wdsm-c1', secondary: 'wdsm-c2', accent: 'wdsm-c3' };
        Object.keys(map).forEach(function (k) { var el = $(map[k]); if (el && d[k]) el.value = d[k]; });
        if (d.primary && !localStorage.getItem(LS_ACCENT)) applyAccent(d.primary);
        refreshSwatches();
    }
    function buildDetailsCard() {
        var c = document.createElement('div');
        c.id = 'wdsm-details-card';
        c.setAttribute('data-wdsm-tab', 'profile');
        c.style.cssText = 'margin:20px 0;padding:25px;background:#fff;border:1px solid #eef2f7;box-shadow:0 6px 18px rgba(15,23,42,.06);';
        c.innerHTML =
            '<h3 class="wdsm-title">✉️ Contact Information</h3><p class="wdsm-sub">How customers can reach you</p>' +
            '<label class="wdsm-label" style="margin-top:0">Email</label><input class="wdsm-input" id="wdsm-email" type="text" placeholder="you@example.com" autocapitalize="none">' +
            '<label class="wdsm-label">WhatsApp</label><input class="wdsm-input" id="wdsm-wa" type="text" placeholder="08012345678"><div id="wdsm-wa-msg"></div>' +
            '<label class="wdsm-label">Website</label><input class="wdsm-input" id="wdsm-web" type="text" placeholder="https://" autocapitalize="none">' +
            '<label class="wdsm-label">Tagline</label><input class="wdsm-input" id="wdsm-tagline" type="text" placeholder="e.g. Shop Smart, Shop Online">' +
            '<h3 class="wdsm-title" style="margin-top:26px;">📍 Location</h3><p class="wdsm-sub">Where your business is located</p>' +
            '<div class="wdsm-row"><div><label class="wdsm-label" style="margin-top:0">City</label><input class="wdsm-input" id="wdsm-city" type="text"></div>' +
            '<div><label class="wdsm-label" style="margin-top:0">State</label><input class="wdsm-input" id="wdsm-state" type="text"></div></div>' +
            '<label class="wdsm-label">Country</label><input class="wdsm-input" id="wdsm-country" type="text" value="Nigeria">' +
            '<h3 class="wdsm-title" style="margin-top:26px;">🎨 Brand Palette</h3><p class="wdsm-sub">Colours for your brand</p>' +
            '<div class="wdsm-colors"><label class="wdsm-color">Primary<input type="color" id="wdsm-c1" value="#0284c7"></label>' +
            '<label class="wdsm-color">Secondary<input type="color" id="wdsm-c2" value="#f1f5f9"></label>' +
            '<label class="wdsm-color">Accent<input type="color" id="wdsm-c3" value="#c4b5fd"></label></div>' +
            '<button class="wdsm-btn" id="wdsm-save-details" type="button">Save contact, location & brand</button>' +
            '<div id="wdsm-details-msg" style="margin-top:8px;font:600 13px system-ui,sans-serif;"></div>';
        c.querySelector('#wdsm-wa').addEventListener('input', function () { phoneHint('wdsm-wa', 'wdsm-wa-msg'); });
        c.querySelector('#wdsm-c1').addEventListener('input', function () { localStorage.setItem(LS_ACCENT, this.value); applyAccent(this.value); refreshSwatches(); });
        c.querySelector('#wdsm-save-details').addEventListener('click', saveDetails);
        return c;
    }
    function validNgPhone(v) { v = String(v || '').replace(/[\s\-()]/g, ''); return /^(0|\+?234)?[789][01]\d{8}$/.test(v); }
    function phoneHint(inputId, msgId) {
        var i = $(inputId), m = $(msgId);
        if (!i || !m) return;
        var v = (i.value || '').trim();
        if (!v) { m.className = ''; m.textContent = ''; i.style.borderColor = ''; return; }
        if (validNgPhone(v)) { m.className = 'wdsm-ok'; m.textContent = '✔ Valid phone number'; i.style.borderColor = '#16a34a'; }
        else { m.className = 'wdsm-bad'; m.textContent = 'Check this number (e.g. 08012345678)'; i.style.borderColor = '#dc2626'; }
    }
    function saveDetails() {
        var d = {
            email: val('wdsm-email'), whatsapp: val('wdsm-wa'), website: val('wdsm-web'), tagline: val('wdsm-tagline'),
            city: val('wdsm-city'), state: val('wdsm-state'), country: val('wdsm-country'),
            primary: $('wdsm-c1').value, secondary: $('wdsm-c2').value, accent: $('wdsm-c3').value
        };
        var msg = $('wdsm-details-msg'), sid = storeId();
        if (d.whatsapp && !validNgPhone(d.whatsapp)) { msg.style.color = '#dc2626'; msg.textContent = 'WhatsApp number looks wrong.'; return; }
        localStorage.setItem(LS_DETAILS + (sid || 'x'), JSON.stringify(d));
        msg.style.color = '#16a34a'; msg.textContent = '✅ Saved on this device';
        try {
            if (sid && window.firebase && firebase.database) {
                firebase.database().ref('stores/' + sid + '/profile').set(d).then(function () { msg.textContent = '✅ Saved to cloud'; })
                .catch(function () { msg.style.color = '#b45309'; msg.textContent = '⚠ Saved on this device only (cloud rules need to allow "profile")'; });
            }
        } catch (e) {}
    }
    function loadDetailsFromCloud() {
        var sid = storeId();
        fillDetails(loadDetails());
        try {
            if (sid && window.firebase && firebase.database) {
                firebase.database().ref('stores/' + sid + '/profile').once('value').then(function (s) {
                    var v = s.val();
                    if (v) { localStorage.setItem(LS_DETAILS + sid, JSON.stringify(v)); fillDetails(v); updateHero(); }
                }).catch(function () {});
            }
        } catch (e) {}
    }

    // ---------- APPEARANCE CARD ----------
    function buildThemeCard() {
        var c = document.createElement('div');
        c.id = 'wdsm-theme-card';
        c.setAttribute('data-wdsm-tab', 'theme');
        c.style.cssText = 'margin:20px 0;padding:25px;background:#fff;border:1px solid #eef2f7;box-shadow:0 6px 18px rgba(15,23,42,.06);';
        c.innerHTML =
            '<h3 class="wdsm-title">🎨 Appearance</h3><p class="wdsm-sub">Customize how the app looks</p>' +
            '<div class="wdsm-toggle-row"><div><b>Dark Mode</b><span id="wdsm-dm-sub">Light theme is enabled</span></div><button type="button" class="wdsm-sw" id="wdsm-sw-dark" aria-label="Dark mode"></button></div>' +
            '<div class="wdsm-toggle-row"><div><b>Use System Theme</b><span>Automatically match your device settings</span></div><button type="button" class="wdsm-sw" id="wdsm-sw-sys" aria-label="Use system theme"></button></div>' +
            '<h3 class="wdsm-title" style="margin-top:22px;font-size:16px;">Accent colour</h3><div class="wdsm-sws" id="wdsm-sws"></div>' +
            '<h3 class="wdsm-title" style="margin-top:22px;font-size:16px;">Preview</h3>' +
            '<div class="wdsm-prev"><button type="button" id="wdsm-pv-l"><div class="wdsm-tile l"><i style="width:60%"></i><i style="width:90%"></i></div>Light</button>' +
            '<button type="button" id="wdsm-pv-d"><div class="wdsm-tile d"><i style="width:60%"></i><i style="width:90%"></i></div>Dark</button></div>';
        c.querySelector('#wdsm-sw-dark').onclick = function () { setTheme(isDark() ? 'light' : 'dark'); };
        c.querySelector('#wdsm-sw-sys').onclick = function () { setTheme(themeMode() === 'system' ? (isDark() ? 'dark' : 'light') : 'system'); };
        c.querySelector('#wdsm-pv-l').onclick = function () { setTheme('light'); };
        c.querySelector('#wdsm-pv-d').onclick = function () { setTheme('dark'); };
        var sw = c.querySelector('#wdsm-sws');
        ACCENTS.forEach(function (col) {
            var b = document.createElement('button');
            b.type = 'button'; b.setAttribute('data-c', col); b.style.background = col;
            b.onclick = function () { localStorage.setItem(LS_ACCENT, col); applyAccent(col); var p = $('wdsm-c1'); if (p) p.value = col; refreshSwatches(); };
            sw.appendChild(b);
        });
        return c;
    }
    function refreshSwatches() {
        var cur = (getComputedStyle(document.documentElement).getPropertyValue('--wdsm-brand') || '').trim().toLowerCase();
        var sw = $('wdsm-sws');
        if (!sw) return;
        sw.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-c') === cur); });
    }
    function refreshThemeCard() {
        var m = themeMode(), d = isDark();
        if ($('wdsm-sw-dark')) $('wdsm-sw-dark').classList.toggle('on', d);
        if ($('wdsm-sw-sys')) $('wdsm-sw-sys').classList.toggle('on', m === 'system');
        if ($('wdsm-dm-sub')) $('wdsm-dm-sub').textContent = d ? 'Dark theme is enabled' : 'Light theme is enabled';
        if ($('wdsm-pv-l')) $('wdsm-pv-l').classList.toggle('on', !d);
        if ($('wdsm-pv-d')) $('wdsm-pv-d').classList.toggle('on', d);
        refreshSwatches();
    }

    // ---------- PREFERENCES: receipts, bank details, low stock, alerts ----------
    var LS_PREFS = 'wdsm_prefs_';
    var DEFP = {
        footer: 'Thank you for your patronage!', paper: '80', showAddr: true, showPhone: true,
        bankOn: true, bankName: '', acctName: '', acctNo: '',
        lowStock: 5,
        alertStock: true, alertDaily: true, alertPending: true
    };
    var CARD_CSS = 'margin:20px 0;padding:25px;background:#fff;border:1px solid #eef2f7;box-shadow:0 6px 18px rgba(15,23,42,.06);';
    var P = null, Psid = null;

    function prefs() {
        var sid = storeId() || 'x';
        if (Psid !== sid) {
            Psid = sid;
            var saved = {};
            try { saved = JSON.parse(localStorage.getItem(LS_PREFS + sid) || '{}'); } catch (e) {}
            P = Object.assign({}, DEFP, saved);
            if (sid !== 'x') pullPrefs(sid);
        }
        return P;
    }
    function pullPrefs(sid) {
        try {
            if (window.firebase && firebase.database) {
                firebase.database().ref('stores/' + sid + '/profile/prefs').once('value').then(function (s) {
                    var v = s.val();
                    if (v && Psid === sid) {
                        Object.assign(P, v);
                        localStorage.setItem(LS_PREFS + sid, JSON.stringify(P));
                        fillPrefsUI(); applyGlobal();
                    }
                }).catch(function () {});
            }
        } catch (e) {}
    }
    // other patches can read a preference with:  wdPref('alertDaily')  /  wdPref('alertPending')
    window.wdPref = function (k) { return prefs()[k]; };

    function savePrefs(msgId) {
        prefs();
        var sid = storeId() || 'x', msg = msgId ? $(msgId) : null;
        localStorage.setItem(LS_PREFS + sid, JSON.stringify(P));
        applyGlobal();
        if (msg) { msg.style.color = '#16a34a'; msg.textContent = '✅ Saved on this device'; }
        try {
            if (sid !== 'x' && window.firebase && firebase.database) {
                firebase.database().ref('stores/' + sid + '/profile/prefs').set(P).then(function () {
                    if (msg) { msg.style.color = '#16a34a'; msg.textContent = '✅ Saved'; }
                }).catch(function () {
                    if (msg) { msg.style.color = '#b45309'; msg.textContent = '⚠ Saved on this device only (cloud rules need to allow "profile")'; }
                });
            }
        } catch (e) {}
    }

    function mkCard(id, tab, html) {
        var c = document.createElement('div');
        c.id = id; c.setAttribute('data-wdsm-tab', tab); c.style.cssText = CARD_CSS; c.innerHTML = html;
        return c;
    }
    function trow(id, title, sub) {
        return '<div class="wdsm-toggle-row"><div><b>' + title + '</b><span>' + sub + '</span></div><button type="button" class="wdsm-sw" id="' + id + '" aria-label="' + title + '"></button></div>';
    }
    function bindToggle(id, key, msgId) {
        var b = $(id);
        if (!b) return;
        b.onclick = function () { prefs(); P[key] = !P[key]; b.classList.toggle('on', !!P[key]); savePrefs(msgId); };
    }

    function buildPrefCards(w) {
        // --- Receipts ---
        w.appendChild(mkCard('wdsm-receipt-card', 'receipt',
            '<h3 class="wdsm-title">🧾 Receipt Settings</h3><p class="wdsm-sub">What customers see on printed receipts</p>' +
            '<label class="wdsm-label" style="margin-top:0">Footer message</label>' +
            '<textarea class="wdsm-input" id="wdsm-p-footer" rows="2" placeholder="e.g. Thank you, come again!"></textarea>' +
            '<label class="wdsm-label">Paper size</label>' +
            '<select class="wdsm-input" id="wdsm-p-paper"><option value="80">80mm (standard)</option><option value="58">58mm (small)</option></select>' +
            trow('wdsm-t-addr', 'Show address', 'Print your business address on receipts') +
            trow('wdsm-t-phone', 'Show phone number', 'Print your business phone on receipts') +
            '<button class="wdsm-btn" id="wdsm-save-receipt" type="button">Save receipt settings</button>' +
            '<div id="wdsm-m-receipt" style="margin-top:8px;font:600 13px system-ui,sans-serif;"></div>'));
        // --- Bank details ---
        w.appendChild(mkCard('wdsm-bank-card', 'receipt',
            '<h3 class="wdsm-title">🏦 Bank & Payment Details</h3><p class="wdsm-sub">Shown on receipts so customers know where to pay or transfer</p>' +
            '<label class="wdsm-label" style="margin-top:0">Bank name</label><input class="wdsm-input" id="wdsm-p-bank" type="text" placeholder="e.g. GTBank">' +
            '<label class="wdsm-label">Account name</label><input class="wdsm-input" id="wdsm-p-acctname" type="text" placeholder="Account name">' +
            '<label class="wdsm-label">Account number</label><input class="wdsm-input" id="wdsm-p-acctno" type="text" inputmode="numeric" maxlength="10" placeholder="10-digit account number"><div id="wdsm-acct-msg"></div>' +
            trow('wdsm-t-bank', 'Print on receipts', 'Add these bank details at the bottom of receipts') +
            '<button class="wdsm-btn" id="wdsm-save-bank" type="button">Save bank details</button>' +
            '<div id="wdsm-m-bank" style="margin-top:8px;font:600 13px system-ui,sans-serif;"></div>'));
        // --- Low stock default (Business tab) ---
        w.appendChild(mkCard('wdsm-low-card', 'business',
            '<h3 class="wdsm-title">📉 Low Stock Alert Level</h3><p class="wdsm-sub">The default number used when you add a new product. You can still change it on each product.</p>' +
            '<label class="wdsm-label" style="margin-top:0">Alert me when stock is at or below</label>' +
            '<input class="wdsm-input" id="wdsm-p-low" type="number" min="0" step="1" placeholder="5">' +
            '<button class="wdsm-btn" id="wdsm-save-low" type="button">Save alert level</button>' +
            '<div id="wdsm-m-low" style="margin-top:8px;font:600 13px system-ui,sans-serif;"></div>'));
        // --- Alerts ---
        w.appendChild(mkCard('wdsm-alerts-card', 'alerts',
            '<h3 class="wdsm-title">🔔 Notifications</h3><p class="wdsm-sub">Choose which alerts you want to see</p>' +
            trow('wdsm-t-stock', 'Stock & expiry alerts', 'Stock Alerts badge and the Inventory Health card on the dashboard') +
            trow('wdsm-t-daily', 'Daily sales summary', 'End-of-day summary of sales') +
            trow('wdsm-t-pending', 'Pending payment alerts', 'Tell the accountant when a new order is waiting') +
            '<div id="wdsm-m-alerts" style="margin-top:8px;font:600 13px system-ui,sans-serif;"></div>'));
        // --- Account ---
        w.appendChild(mkCard('wdsm-account-card', 'account',
            '<h3 class="wdsm-title">🔐 My Account</h3><p class="wdsm-sub">You sign in with this email and your password</p>' +
            '<div class="wdsm-acc"><span>✉️</span><span id="wdsm-acc-email">—</span></div>' +
            '<button class="wdsm-btn sec" id="wdsm-acc-sub" type="button">💳 Subscription & plan</button>' +
            '<h3 class="wdsm-title" style="margin-top:26px;font-size:16px;">Change password</h3>' +
            '<label class="wdsm-label" style="margin-top:8px">Current password</label><input class="wdsm-input" id="wdsm-pw-cur" type="password" autocomplete="current-password">' +
            '<label class="wdsm-label">New password (at least 6 characters)</label><input class="wdsm-input" id="wdsm-pw-new" type="password" autocomplete="new-password">' +
            '<label class="wdsm-label">Confirm new password</label><input class="wdsm-input" id="wdsm-pw-cnf" type="password" autocomplete="new-password">' +
            '<button class="wdsm-btn" id="wdsm-pw-save" type="button">Update password</button>' +
            '<div id="wdsm-m-pw" style="margin-top:8px;font:600 13px system-ui,sans-serif;"></div>' +
            '<button class="wdsm-btn sec" id="wdsm-pw-reset" type="button">Forgot it? Email me a reset link</button>' +
            '<button class="wdsm-btn red" id="wdsm-acc-out" type="button">🚪 Log out</button>'));

        // wiring
        $('wdsm-save-receipt').onclick = function () {
            prefs(); P.footer = $('wdsm-p-footer').value.trim(); P.paper = $('wdsm-p-paper').value; savePrefs('wdsm-m-receipt');
        };
        $('wdsm-save-bank').onclick = function () {
            prefs();
            var no = $('wdsm-p-acctno').value.replace(/\s/g, '');
            var m = $('wdsm-m-bank');
            if (no && !/^\d{10}$/.test(no)) { m.style.color = '#dc2626'; m.textContent = 'Account number should be 10 digits.'; return; }
            P.bankName = $('wdsm-p-bank').value.trim(); P.acctName = $('wdsm-p-acctname').value.trim(); P.acctNo = no;
            savePrefs('wdsm-m-bank');
        };
        $('wdsm-p-acctno').addEventListener('input', function () {
            var m = $('wdsm-acct-msg'), v = this.value.replace(/\s/g, '');
            if (!v) { m.className = ''; m.textContent = ''; return; }
            if (/^\d{10}$/.test(v)) { m.className = 'wdsm-ok'; m.textContent = '✔ 10 digits'; } else { m.className = 'wdsm-bad'; m.textContent = v.length + ' of 10 digits'; }
        });
        $('wdsm-save-low').onclick = function () {
            prefs();
            var v = parseFloat($('wdsm-p-low').value), m = $('wdsm-m-low');
            if (isNaN(v) || v < 0) { m.style.color = '#dc2626'; m.textContent = 'Enter a number (0 or more).'; return; }
            P.lowStock = v; savePrefs('wdsm-m-low');
        };
        bindToggle('wdsm-t-addr', 'showAddr', 'wdsm-m-receipt');
        bindToggle('wdsm-t-phone', 'showPhone', 'wdsm-m-receipt');
        bindToggle('wdsm-t-bank', 'bankOn', 'wdsm-m-bank');
        bindToggle('wdsm-t-stock', 'alertStock', 'wdsm-m-alerts');
        bindToggle('wdsm-t-daily', 'alertDaily', 'wdsm-m-alerts');
        bindToggle('wdsm-t-pending', 'alertPending', 'wdsm-m-alerts');

        $('wdsm-acc-sub').onclick = function () {
            if (typeof wdpOpenRenew === 'function') wdpOpenRenew(storeId());
            else alert('Subscription page is not available right now.');
        };
        $('wdsm-acc-out').onclick = function () { if (typeof logout === 'function') logout(); };
        $('wdsm-pw-save').onclick = changePassword;
        $('wdsm-pw-reset').onclick = sendReset;
    }

    function fillPrefsUI() {
        var p = prefs();
        function set(id, v) { var e = $(id); if (e) e.value = v; }
        set('wdsm-p-footer', p.footer); set('wdsm-p-paper', p.paper);
        set('wdsm-p-bank', p.bankName); set('wdsm-p-acctname', p.acctName); set('wdsm-p-acctno', p.acctNo);
        set('wdsm-p-low', p.lowStock);
        [['wdsm-t-addr', 'showAddr'], ['wdsm-t-phone', 'showPhone'], ['wdsm-t-bank', 'bankOn'],
         ['wdsm-t-stock', 'alertStock'], ['wdsm-t-daily', 'alertDaily'], ['wdsm-t-pending', 'alertPending']].forEach(function (x) {
            var b = $(x[0]); if (b) b.classList.toggle('on', !!p[x[1]]);
        });
    }

    // ---------- ACCOUNT (email + password login) ----------
    function accUser() { try { return firebase.auth().currentUser; } catch (e) { return null; } }
    function refreshAccount() {
        var e = $('wdsm-acc-email');
        if (!e) return;
        var u = accUser();
        var t = u && u.email ? u.email : 'Not signed in';
        if (e.textContent !== t) e.textContent = t;
    }
    function pwMsg(color, text) { var m = $('wdsm-m-pw'); if (m) { m.style.color = color; m.textContent = text; } }
    function authErr(err) {
        var c = (err && err.code) || '';
        if (/wrong-password|invalid-credential|invalid-login/.test(c)) return 'Current password is incorrect.';
        if (/weak-password/.test(c)) return 'New password is too weak. Use at least 6 characters.';
        if (/too-many-requests/.test(c)) return 'Too many attempts. Please wait a few minutes and try again.';
        if (/requires-recent-login/.test(c)) return 'Please log out, log in again, then retry.';
        if (/network/.test(c)) return 'No internet connection.';
        return (err && err.message) || 'Something went wrong.';
    }
    function changePassword() {
        var u = accUser();
        var cur = $('wdsm-pw-cur').value, nw = $('wdsm-pw-new').value, cf = $('wdsm-pw-cnf').value;
        if (!u || !u.email) { pwMsg('#dc2626', 'You are not signed in with an email account.'); return; }
        if (!cur) { pwMsg('#dc2626', 'Enter your current password.'); return; }
        if (nw.length < 6) { pwMsg('#dc2626', 'New password must be at least 6 characters.'); return; }
        if (nw !== cf) { pwMsg('#dc2626', 'New passwords do not match.'); return; }
        if (nw === cur) { pwMsg('#dc2626', 'New password must be different from the current one.'); return; }
        var btn = $('wdsm-pw-save'); btn.disabled = true; btn.textContent = 'Updating…';
        var cred = firebase.auth.EmailAuthProvider.credential(u.email, cur);
        u.reauthenticateWithCredential(cred)
            .then(function () { return u.updatePassword(nw); })
            .then(function () {
                pwMsg('#16a34a', '✅ Password updated');
                $('wdsm-pw-cur').value = ''; $('wdsm-pw-new').value = ''; $('wdsm-pw-cnf').value = '';
            })
            .catch(function (err) { pwMsg('#dc2626', authErr(err)); })
            .then(function () { btn.disabled = false; btn.textContent = 'Update password'; });
    }
    function sendReset() {
        var u = accUser();
        if (!u || !u.email) { pwMsg('#dc2626', 'You are not signed in with an email account.'); return; }
        firebase.auth().sendPasswordResetEmail(u.email)
            .then(function () { pwMsg('#16a34a', '✅ Reset link sent to ' + u.email); })
            .catch(function (err) { pwMsg('#dc2626', authErr(err)); });
    }

    // ---------- APPLY PREFERENCES ACROSS THE APP ----------
    function applyReceipts(p) {
        var boxes = document.querySelectorAll('#printable-receipt-box,#printable-debt-receipt-box,#printable-refund-receipt-box');
        Array.prototype.forEach.call(boxes, function (box) {
            var isRefund = box.id === 'printable-refund-receipt-box';
            var mw = p.paper === '58' ? '230px' : (isRefund || box.id === 'printable-debt-receipt-box' ? '320px' : '320px');
            if (box.style.maxWidth !== mw) box.style.maxWidth = mw;
            Array.prototype.forEach.call(box.querySelectorAll('[id$="store-address"]'), function (e) { var d = p.showAddr ? '' : 'none'; if (e.style.display !== d) e.style.display = d; });
            Array.prototype.forEach.call(box.querySelectorAll('[id$="store-phone"]'), function (e) { var d = p.showPhone ? '' : 'none'; if (e.style.display !== d) e.style.display = d; });

            var foot = box.querySelector('.wdsm-r-foot');
            if (p.footer) {
                if (!foot) { foot = document.createElement('div'); foot.className = 'wdsm-r-foot'; foot.style.cssText = 'text-align:center;font-size:11px;font-weight:bold;margin-top:10px;padding-top:8px;border-top:1px dashed #ccc;white-space:pre-line;color:#000;'; box.appendChild(foot); }
                if (foot.textContent !== p.footer) foot.textContent = p.footer;
            } else if (foot) foot.remove();

            var bank = box.querySelector('.wdsm-r-bank');
            var want = !isRefund && p.bankOn && (p.bankName || p.acctNo);
            if (want) {
                var txt = 'PAY TO\n' + [p.bankName, p.acctName, p.acctNo].filter(Boolean).join('\n');
                if (!bank) { bank = document.createElement('div'); bank.className = 'wdsm-r-bank'; bank.style.cssText = 'text-align:center;font-size:11px;margin-top:8px;padding-top:8px;border-top:1px dashed #ccc;white-space:pre-line;color:#000;'; box.appendChild(bank); }
                if (bank.textContent !== txt) bank.textContent = txt;
            } else if (bank) bank.remove();
        });
    }
    function applyLowStockDefault(p) {
        var m = $('product-form-modal'), th = $('inv-low-stock-threshold');
        if (!m || !th) return;
        var open = getComputedStyle(m).display !== 'none';
        if (!open) { m.removeAttribute('data-wdsm-ls'); return; }
        if (m.getAttribute('data-wdsm-ls')) return;
        m.setAttribute('data-wdsm-ls', '1');
        setTimeout(function () {
            var editing = ($('edit-product-id') || {}).value;
            if (!editing && th.value === '' && Number(p.lowStock) !== 5) th.value = p.lowStock;
        }, 200);
    }
    function applyGlobal() {
        var p = prefs();
        document.body.classList.toggle('wdsm-no-stock', !p.alertStock);
        applyReceipts(p);
    }

    // ---------- NATIVE PROFILE CARD (replaces the old "Business Profile Settings" card) ----------
    // The old card stays in the page (hidden) because the app's save code reads its fields.
    // These new fields copy what you type into the old ones, and copy the saved values back.
    var PROFILE_MAP = [['settings-store-name', 'wdsm-bn'], ['settings-store-phone', 'wdsm-bp'], ['settings-store-address', 'wdsm-ba']];
    function buildNativeProfile() {
        var c = mkCard('wdsm-basic-card', 'profile',
            '<h3 class="wdsm-title">🏢 Basic Information</h3><p class="wdsm-sub">Your business identity</p>' +
            '<label class="wdsm-label" style="margin-top:0">Business Name *</label><input class="wdsm-input" id="wdsm-bn" type="text" placeholder="Enter business name">' +
            '<label class="wdsm-label">Phone Number</label><input class="wdsm-input" id="wdsm-bp" type="text" inputmode="tel" placeholder="Enter phone number"><div id="wdsm-bp-msg"></div>' +
            '<label class="wdsm-label">Business Address</label><textarea class="wdsm-input" id="wdsm-ba" rows="3" placeholder="Enter full address"></textarea>');
        PROFILE_MAP.forEach(function (m) {
            c.querySelector('#' + m[1]).addEventListener('input', function () {
                var o = $(m[0]);
                if (!o) return;
                o.value = this.value;
                this.setAttribute('data-lo', o.value);
                o.dispatchEvent(new Event('input', { bubbles: true }));
                if (m[1] === 'wdsm-bp') phoneHint('wdsm-bp', 'wdsm-bp-msg');
                updateHero();
            });
        });
        return c;
    }
    function syncProfile() {
        PROFILE_MAP.forEach(function (m) {
            var o = $(m[0]), n = $(m[1]);
            if (!o || !n) return;
            if (o.value !== n.getAttribute('data-lo')) {
                if (document.activeElement !== n) n.value = o.value;
                n.setAttribute('data-lo', o.value);
            }
        });
        phoneHint('wdsm-bp', 'wdsm-bp-msg');
    }

    // ---------- NATIVE STORE LOGO CARD (uses store-logo-patch.js functions) ----------
    var lastLogoKey = null;
    function logoCanEdit() { try { return typeof wdlCanEdit === 'function' ? wdlCanEdit() : true; } catch (e) { return true; } }
    function logoStatus(text, color) { var m = $('wdsm-logo-status'); if (m) { m.style.color = color || '#64748b'; m.textContent = text || ''; } }
    function logoReady() { return typeof window.wdSaveStoreLogo === 'function' && typeof window.wdGetStoreLogo === 'function' && typeof wdLogoProcessFile === 'function'; }
    function buildLogoCard() {
        var can = logoCanEdit();
        var c = mkCard('wdsm-logo-card', 'profile',
            '<h3 class="wdsm-title">🏪 Store Logo</h3><p class="wdsm-sub">Shown at the top of your printed receipts</p>' +
            '<div id="wdsm-logo-prev" class="wdsm-logo-prev"><span>No logo uploaded yet</span></div>' +
            '<p class="wdsm-hint">Recommended: square image (512 × 512 px) in PNG or JPG. Any other shape is fitted into a 512 × 512 square automatically.</p>' +
            (can
                ? '<input type="file" id="wdsm-logo-file" accept="image/*" style="display:none">' +
                  '<div class="wdsm-btnrow"><button class="wdsm-btn" id="wdsm-logo-up" type="button" style="flex:1;margin-top:0;">📤 Upload Logo</button>' +
                  '<button class="wdsm-btn red" id="wdsm-logo-rm" type="button" style="width:auto;margin-top:0;display:none;">🗑 Remove</button></div>' +
                  trow('wdsm-t-showlogo', 'Show logo on printed receipts', "If turned off, the logo stays saved here but won't appear on receipts.")
                : '<p class="wdsm-sub">Only Admin or Manager can change the logo.</p>') +
            '<div id="wdsm-logo-status" style="margin-top:8px;font:600 13px system-ui,sans-serif;"></div>');
        if (can) {
            c.querySelector('#wdsm-logo-up').onclick = function () { $('wdsm-logo-file').click(); };
            c.querySelector('#wdsm-logo-file').onchange = function () {
                var inp = this, f = inp.files && inp.files[0];
                if (!f) return;
                if (!logoReady()) { logoStatus('Logo tools are not loaded.', '#dc2626'); return; }
                logoStatus('Processing image…');
                wdLogoProcessFile(f).then(function (d) { logoStatus('Saving…'); return window.wdSaveStoreLogo(d); })
                    .then(function () { return window.wdSaveShowLogo(true); })
                    .then(function () { logoStatus('✅ Logo saved (512 × 512).', '#16a34a'); lastLogoKey = null; refreshLogoCard(); inp.value = ''; setTimeout(function () { logoStatus(''); }, 2500); })
                    .catch(function (e) { logoStatus('✕ ' + ((e && e.message) || 'Upload failed.'), '#dc2626'); });
            };
            c.querySelector('#wdsm-logo-rm').onclick = function () {
                if (!logoReady()) return;
                if (!confirm('Remove the store logo? It will be removed from all future receipts (past receipts already printed are not affected).')) return;
                logoStatus('Removing…');
                window.wdRemoveStoreLogo().then(function () { logoStatus('✅ Logo removed.', '#16a34a'); lastLogoKey = null; refreshLogoCard(); setTimeout(function () { logoStatus(''); }, 2500); })
                    .catch(function (e) { logoStatus('✕ ' + ((e && e.message) || 'Remove failed.'), '#dc2626'); });
            };
            c.querySelector('#wdsm-t-showlogo').onclick = function () {
                var b = this, want = !b.classList.contains('on');
                if (typeof window.wdSaveShowLogo !== 'function') return;
                window.wdSaveShowLogo(want).then(function () {
                    b.classList.toggle('on', want);
                    logoStatus(want ? '✅ Logo will show on receipts.' : '✅ Logo hidden from receipts.', '#16a34a');
                    setTimeout(function () { logoStatus(''); }, 2500);
                }).catch(function (e) { logoStatus('✕ ' + ((e && e.message) || 'Save failed.'), '#dc2626'); });
            };
        }
        return c;
    }
    function refreshLogoCard() {
        var prev = $('wdsm-logo-prev');
        if (!prev || !logoReady() || !storeId()) return;
        Promise.all([window.wdGetStoreLogo(storeId()), window.wdGetShowLogo(storeId())]).then(function (r) {
            var data = r[0], show = r[1];
            var key = (data ? data.length + ':' + data.slice(-40) : 'none') + '|' + show;
            if (key === lastLogoKey || !$('wdsm-logo-prev')) return;
            lastLogoKey = key;
            var box = $('wdsm-logo-prev');
            if (data) { box.innerHTML = '<img alt="Logo">'; box.firstChild.src = data; }
            else box.innerHTML = '<span>No logo uploaded yet</span>';
            var rm = $('wdsm-logo-rm'); if (rm) rm.style.display = data ? 'inline-block' : 'none';
            var t = $('wdsm-t-showlogo'); if (t) t.classList.toggle('on', !!show);
        }).catch(function () {});
    }

    // ---------- NATIVE PAYMENT-MODE CARD (uses pos-mode-patch.js: wdpSaveMode) ----------
    // The old card's two radio buttons stay in the page (hidden). Choosing an option here ticks the matching
    // radio, and Save runs the original wdpSaveMode() so the saving, messages and Firebase path are unchanged.
    function legacyRadios() { return document.querySelectorAll('#wdp-settings-card input[name="wdp-mode"]'); }
    function buildPayCard() {
        var c = mkCard('wdsm-pay-card', 'business',
            '<h3 class="wdsm-title">💳 How do you take payment?</h3><p class="wdsm-sub">Choose how sales are paid at this store</p>' +
            '<div class="wdsm-opt" data-v="accountant"><b>With an Accountant</b><span>Cashiers send each order to the Accountant, who takes the payment and prints the receipt.</span></div>' +
            '<div class="wdsm-opt" data-v="direct"><b>At the till (no accountant)</b><span>Staff take the payment and print the receipt themselves, right from the POS.</span></div>' +
            '<button class="wdsm-btn" id="wdsm-pay-save" type="button">Save</button>');
        Array.prototype.forEach.call(c.querySelectorAll('.wdsm-opt'), function (o) {
            o.onclick = function () {
                var v = o.getAttribute('data-v');
                Array.prototype.forEach.call(legacyRadios(), function (r) { r.checked = (r.value === v); });
                refreshPayCard();
                var bar = $('wdss-bar'); if (bar) bar.setAttribute('data-dirty', '1');
            };
        });
        c.querySelector('#wdsm-pay-save').onclick = function () {
            if (typeof wdpSaveMode === 'function') { wdpSaveMode(); var bar = $('wdss-bar'); if (bar) bar.removeAttribute('data-dirty'); }
            else alert('Payment mode is not available right now.');
        };
        return c;
    }
    function refreshPayCard() {
        var c = $('wdsm-pay-card');
        if (!c) return;
        var checked = null;
        Array.prototype.forEach.call(legacyRadios(), function (r) { if (r.checked) checked = r.value; });
        Array.prototype.forEach.call(c.querySelectorAll('.wdsm-opt'), function (o) { o.classList.toggle('on', o.getAttribute('data-v') === checked); });
    }

    // ---------- TABS + SEARCH ----------
    function buildTabs() {
        var bar = document.createElement('div');
        bar.id = 'wdsm-tabs';
        TABS.forEach(function (t) {
            var b = document.createElement('button');
            b.type = 'button'; b.setAttribute('data-tab', t.id); b.textContent = t.icon + ' ' + t.label;
            b.onclick = function () { var s = $('wdsm-q'); if (s) s.value = ''; runSearch(); setTab(t.id); };
            bar.appendChild(b);
        });
        return bar;
    }
    function buildSearch() {
        var d = document.createElement('div');
        d.id = 'wdsm-search';
        d.innerHTML = '<input id="wdsm-q" type="search" placeholder="🔍 Search settings (logo, pin, payment…)" autocomplete="off">';
        d.querySelector('input').addEventListener('input', runSearch);
        return d;
    }
    function runSearch() {
        var w = ws(), q = ($('wdsm-q') ? $('wdsm-q').value : '').trim().toLowerCase();
        if (!w) return;
        if (!q) {
            w.removeAttribute('data-wdsm-searching');
            w.querySelectorAll('[data-wdsm-tab]').forEach(function (c) { c.classList.remove('wdsm-miss'); });
            return;
        }
        w.setAttribute('data-wdsm-searching', '1');
        w.querySelectorAll('[data-wdsm-tab]').forEach(function (c) {
            var hidden = c.style.display === 'none' || c.getAttribute('data-wdsm-tab') === 'security';          // keep cards the app hides for this user hidden (e.g. PIN for staff)
            var hit = !hidden && (c.textContent || '').toLowerCase().indexOf(q) !== -1;
            c.classList.toggle('wdsm-miss', !hit);
        });
    }
    function setTab(id) {
        activeTab = id;
        var w = ws();
        if (!w) return;
        w.setAttribute('data-wdsm-active', id);
        if ($('wdsm-tabs')) $('wdsm-tabs').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === id); });
        refreshThemeCard();
    }

    // ---------- DIRTY FLAG ----------
    function hookDirty(w) {
        if (w.getAttribute('data-wdsm-hooked')) return;
        w.setAttribute('data-wdsm-hooked', '1');
        w.addEventListener('input', function (e) {
            updateHero();
            var t = e.target;
            if (!t || t.id === 'wdsm-q' || (t.id || '').indexOf('wdsm-') === 0) return;
            var bar = $('wdss-bar');
            if (bar) bar.setAttribute('data-dirty', '1');
        });
        w.addEventListener('click', function (e) {
            if (e.target && e.target.id === 'wdss-save') {
                setTimeout(function () { var b = $('wdss-bar'); if (b) b.removeAttribute('data-dirty'); }, 4500);
            }
        });
    }

    // ---------- ARRANGE ----------
    function arrange() {
        var w = ws();
        injectCss();

        var h2 = w.querySelector('h2');
        if (h2 && !h2.classList.contains('wdsm-h2')) h2.classList.add('wdsm-h2');

        if (!$('wdsm-hero')) {
            var first = w.firstChild;
            w.insertBefore(buildHero(), first);
            var hero = $('wdsm-hero');
            hero.after(buildSearch());
            $('wdsm-search').after(buildTabs());
        }
        if (!$('wdsm-details-card')) { w.appendChild(buildDetailsCard()); loadDetailsFromCloud(); }
        if (!$('wdsm-theme-card')) { w.appendChild(buildThemeCard()); refreshThemeCard(); }
        if (!$('wdsm-receipt-card')) { buildPrefCards(w); fillPrefsUI(); }

        // hide the old profile card (kept in the page so the app can still save it) and show the new one in its place
        var oldName = w.querySelector('#settings-store-name');
        var oldCard = oldName;
        while (oldCard && oldCard.parentElement !== w) oldCard = oldCard.parentElement;
        if (oldCard && !/store logo/i.test(oldCard.textContent || '')) {
            if (!oldCard.hasAttribute('data-wdsm-legacy')) { oldCard.setAttribute('data-wdsm-legacy', '1'); oldCard.removeAttribute('data-wdsm-tab'); }
            if (!$('wdsm-basic-card')) { w.insertBefore(buildNativeProfile(), oldCard); }
        }

        // the store-logo and payment-mode cards (from store-logo-patch.js and pos-mode-patch.js): hide the old card, show the new one
        [['wd-logo-card', buildLogoCard, 'wdsm-logo-card'], ['wdp-settings-card', buildPayCard, 'wdsm-pay-card']].forEach(function (x) {
            var el = w.querySelector('#' + x[0]);
            while (el && el.parentElement !== w) el = el.parentElement;
            if (!el) return;
            if (!el.hasAttribute('data-wdsm-legacy')) { el.setAttribute('data-wdsm-legacy', '1'); el.removeAttribute('data-wdsm-tab'); }
            if (!$(x[2])) {
                var before = (x[2] === 'wdsm-pay-card' && $('wdsm-low-card')) || el;
                w.insertBefore(x[1](), before);
            }
        });
        refreshLogoCard();
        refreshPayCard();

        Array.prototype.forEach.call(w.children, function (el) {
            if (el.tagName === 'H2' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
            if (el.id === 'wdsm-hero' || el.id === 'wdsm-search' || el.id === 'wdsm-tabs' || el.id === 'wdss-bar') return;
            if (el.hasAttribute('data-wdsm-tab') || el.hasAttribute('data-wdsm-legacy')) return;
            el.setAttribute('data-wdsm-tab', classify(el));
        });

        var nb = $('wdsm-basic-card'), dcard = $('wdsm-details-card');
        if (nb && dcard && nb.nextElementSibling !== dcard) nb.after(dcard);
        syncProfile();

        var ph = $('settings-store-phone');
        if (ph && !ph.getAttribute('data-wdsm-hint')) {
            ph.setAttribute('data-wdsm-hint', '1');
            var m = document.createElement('div');
            m.id = 'wdsm-ph-msg';
            ph.parentNode.insertBefore(m, ph.nextSibling);
            ph.addEventListener('input', function () { phoneHint('settings-store-phone', 'wdsm-ph-msg'); });
        }
        phoneHint('settings-store-phone', 'wdsm-ph-msg');

        var bar = $('wdss-bar');
        if (bar && w.lastElementChild !== bar) w.appendChild(bar);

        hookDirty(w);
        if (w.getAttribute('data-wdsm-active') !== activeTab) setTab(activeTab);
        if ($('wdsm-q') && $('wdsm-q').value) runSearch();
        refreshAccount();
        updateHero();
    }

    function tick() {
        try {
            var w = ws();
            if (!w) return;
            if (!onSettingsPage()) { w.removeAttribute('data-wdsm-active'); w.removeAttribute('data-wdsm-searching'); return; }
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
    setInterval(function () { try { applyGlobal(); } catch (e) {} }, 1500);
    setInterval(function () { try { applyLowStockDefault(prefs()); } catch (e) {} }, 500);
})();
