// ==================== STOCK ALERTS PATCH v1 ====================
// Load LAST (before or after dashboard-home-patch.js), with defer.
//
// Adds a "Stock Alerts" option to the sidebar (right under Inventory). Inside it:
//   - a "Low stock" tab and an "Expiry" tab, each with its own list
//   - search + category filter
//   - a Restock button on every low-stock item (opens the normal restock window)
//   - a Refresh button
// The sidebar button shows a small red number when something needs attention.
//
// The button is added automatically. If you prefer it to be in app.html itself (recommended, so the phone menu
// and every other patch see it), paste this line right after the Inventory button:
//   <button class="menu-btn btn-inv" id="wdsa-sidebar-btn" onclick="switchView('stock-alerts-view')">⚠️ Stock Alerts <span id="wdsa-badge" style="display:none;"></span></button>
//
// Rules (same as the old dashboard list): LOW = stock at or below the product's alert level (default 5);
// EXPIRY = expired, or expiring within 30 days.

(function () {
    'use strict';
    if (window.__wdStockAlerts) return;
    window.__wdStockAlerts = true;

    var EXPIRY_DAYS = 30;
    var LOW_DEFAULT = 5;
    var RESTOCK_ROLES = ['Admin', 'Manager'];

    var tab = 'low';
    var pendingTab = null;
    var data = { low: [], expiry: [] };
    var busy = false;
    var restockFromHere = false;
    var loaded = false;

    // ---------- helpers ----------
    function el(id) { return document.getElementById(id); }
    function esc(s) {
        if (typeof escapeHtml === 'function') return escapeHtml(s);
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function timeStr(d) { return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
    function withTimeout(p, ms) {
        return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]);
    }
    function canRestock() {
        return typeof currentUserRole !== 'undefined' && RESTOCK_ROLES.indexOf(currentUserRole) !== -1;
    }
    function inRoot() { return document.querySelector('#workspace-content #wdsa-root'); }
    function stockText(item, stock) {
        try { if (typeof formatStockLabel === 'function') return formatStockLabel(item); } catch (e) {}
        return String(stock);
    }

    function ensureStyle() {
        if (el('wdsa-style')) return;
        var st = document.createElement('style');
        st.id = 'wdsa-style';
        st.textContent =
            '.wdsa-card{background:#fff;border:1px solid #eef2f7;border-radius:14px;box-shadow:0 6px 18px rgba(15,23,42,0.06);}' +
            '.wdsa-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;margin:0;padding:8px 14px;font-size:13px;font-weight:700;' +
                'color:#0f172a;background:#fff;border:1px solid #e2e8f0;border-radius:10px;cursor:pointer;width:auto;}' +
            '.wdsa-btn:hover{background:#f8fafc;}' +
            '.wdsa-btn:disabled{opacity:0.6;cursor:default;}' +
            '.wdsa-tab{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;margin:0;padding:11px 10px;font-size:14px;font-weight:700;' +
                'color:#475569;background:#e2e8f0;border:none;border-radius:12px;cursor:pointer;width:auto;}' +
            '.wdsa-tab.active{color:#fff;background:linear-gradient(135deg,#14b8a6 0%,#0284c7 100%);}' +
            '.wdsa-count{display:inline-block;min-width:20px;padding:1px 7px;border-radius:999px;font-size:12px;font-weight:800;background:rgba(255,255,255,0.9);color:#0f172a;}' +
            '.wdsa-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 14px;border-top:1px solid #eef2f7;}' +
            '.wdsa-row:first-child{border-top:none;}' +
            '.wdsa-pill{display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:800;white-space:nowrap;}' +
            '.wdsa-chip{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:6px;font-size:11px;font-weight:700;background:#f1f5f9;color:#334155;}' +
            '@keyframes wdsa-spin{to{transform:rotate(360deg);}}' +
            '.wdsa-spin{display:inline-block;animation:wdsa-spin 0.9s linear infinite;}' +
            '#wdsa-badge{margin-left:6px;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:800;background:#dc2626;color:#fff;}';
        document.head.appendChild(st);
    }

    // ---------- the screen (registered as a template, like the app's other screens) ----------
    var SHELL =
        '<div id="wdsa-root">' +
            '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:12px;">' +
                '<div>' +
                    '<h2 style="margin:0;">⚠️ Stock Alerts</h2>' +
                    '<div id="wdsa-branch" style="font-size:12px;color:var(--text-muted,#64748b);margin-top:4px;"></div>' +
                '</div>' +
                '<div style="text-align:right;">' +
                    '<button type="button" id="wdsa-refresh" class="wdsa-btn">🔄 Refresh</button>' +
                    '<div id="wdsa-updated" style="font-size:11px;color:var(--text-muted,#64748b);margin-top:4px;"></div>' +
                '</div>' +
            '</div>' +

            '<div style="display:flex;gap:8px;margin-bottom:12px;">' +
                '<button type="button" id="wdsa-tab-low" class="wdsa-tab active">📉 Low stock <span class="wdsa-count" id="wdsa-n-low">0</span></button>' +
                '<button type="button" id="wdsa-tab-expiry" class="wdsa-tab">⏳ Expiry <span class="wdsa-count" id="wdsa-n-expiry">0</span></button>' +
            '</div>' +

            '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">' +
                '<input type="text" id="wdsa-search" placeholder="🔍 Search product..." style="flex:2;min-width:150px;padding:9px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px;box-sizing:border-box;">' +
                '<select id="wdsa-cat" style="flex:1;min-width:130px;padding:9px 10px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px;"><option value="all">All Categories</option></select>' +
            '</div>' +
            '<div id="wdsa-hint" style="font-size:12px;color:var(--text-muted,#64748b);margin-bottom:10px;"></div>' +

            '<div class="wdsa-card" id="wdsa-list"><div style="padding:18px;font-size:13px;color:var(--text-muted,#64748b);">Loading…</div></div>' +
        '</div>';

    function registerTemplate() {
        if (el('stock-alerts-view-template')) return;
        var t = document.createElement('div');
        t.id = 'stock-alerts-view-template';
        t.style.display = 'none';
        t.innerHTML = SHELL;
        document.body.appendChild(t);
    }

    // ---------- sidebar button + badge ----------
    function ensureSidebarButton() {
        var existing = el('wdsa-sidebar-btn');
        if (existing) {
            if (!existing.getAttribute('onclick')) existing.setAttribute('onclick', "switchView('stock-alerts-view')");
            return;
        }
        var sidebar = document.querySelector('.sidebar');
        if (!sidebar) return;
        var b = document.createElement('button');
        b.id = 'wdsa-sidebar-btn';
        b.className = 'menu-btn btn-inv';
        b.setAttribute('onclick', "switchView('stock-alerts-view')");
        b.innerHTML = '⚠️ Stock Alerts <span id="wdsa-badge" style="display:none;"></span>';
        var inv = sidebar.querySelector('button[onclick*="inventory-view"]');
        if (inv) inv.insertAdjacentElement('afterend', b);
        else {
            var logoutBtn = sidebar.querySelector('button[onclick*="logout"]');
            if (logoutBtn) sidebar.insertBefore(b, logoutBtn); else sidebar.appendChild(b);
        }
    }
    function setBadge(n) {
        var b = el('wdsa-badge');
        if (!b) return;
        if (n > 0) { b.textContent = n > 99 ? '99+' : String(n); b.style.display = 'inline-block'; }
        else b.style.display = 'none';
    }

    // ---------- load + sort the alerts ----------
    function loadAlerts() {
        if (typeof currentStoreId === 'undefined' || !currentStoreId || typeof firebase === 'undefined') return Promise.resolve();
        if (busy) return Promise.resolve();
        var storeId = currentStoreId, branch = currentBranch;
        busy = true;
        setRefreshBusy(true);

        return withTimeout(firebase.database().ref('stores/' + storeId + '/inventory/' + branch).once('value'), 15000).then(function (snap) {
            if (storeId !== currentStoreId || branch !== currentBranch || !inRoot()) return;
            var now = new Date();
            var low = [], expiry = [];
            var seen = {};
            try {
                if (typeof inventoryCache !== 'undefined') { if (!inventoryCache[branch]) inventoryCache[branch] = {}; }
            } catch (e) {}

            snap.forEach(function (child) {
                var item = child.val();
                if (!item || typeof item !== 'object') return;
                try { if (typeof inventoryCache !== 'undefined') inventoryCache[branch][child.key] = item; } catch (e) {}

                var stock = Number(item.stock !== undefined ? item.stock : (item.stockQty !== undefined ? item.stockQty : 0)) || 0;
                var thrRaw = item.lowStockThreshold;
                var threshold = (thrRaw !== null && thrRaw !== undefined && !isNaN(Number(thrRaw))) ? Number(thrRaw) : LOW_DEFAULT;
                var name = item.name || item.productName || 'Unnamed Item';
                var base = { id: child.key, item: item, name: name, category: item.category || '', stock: stock, stockLabel: stockText(item, stock) };

                if (stock <= threshold) {
                    low.push(Object.assign({}, base, { threshold: threshold, out: stock <= 0 }));
                    seen[child.key] = true;
                }

                var expVal = item.expiry || item.expiryDate;
                var expDate = expVal ? new Date(expVal) : null;
                if (expDate && !isNaN(expDate.getTime())) {
                    var days = Math.ceil((expDate.getTime() - now.getTime()) / 86400000);
                    if (days <= EXPIRY_DAYS) {
                        expiry.push(Object.assign({}, base, { days: days, expDate: expDate }));
                        seen[child.key] = true;
                    }
                }
            });

            low.sort(function (a, b) { return a.stock - b.stock || a.name.localeCompare(b.name); });
            expiry.sort(function (a, b) { return a.days - b.days || a.name.localeCompare(b.name); });
            data = { low: low, expiry: expiry };
            loaded = true;
            setBadge(Object.keys(seen).length);
            renderAll();
            setUpdated('Updated ' + timeStr(new Date()), false);
        }).catch(function (e) {
            console.warn('[stock-alerts] load failed', e);
            var why = (e && (e.code || e.message)) || 'unknown error';
            setUpdated('Could not load stock (' + why + '). Tap Refresh to try again.', true);
            var list = el('wdsa-list');
            if (list && !data.low.length && !data.expiry.length) {
                list.innerHTML = '<div style="padding:18px;font-size:13px;color:#b91c1c;">Could not load stock alerts (' + esc(why) + ').</div>';
            }
        }).then(function () { busy = false; setRefreshBusy(false); });
    }

    // ---------- drawing ----------
    function setUpdated(text, isError) {
        var u = el('wdsa-updated');
        if (!u) return;
        u.textContent = text;
        u.style.color = isError ? '#b91c1c' : 'var(--text-muted,#64748b)';
    }
    function setRefreshBusy(on) {
        var b = el('wdsa-refresh');
        if (!b) return;
        b.disabled = on;
        b.innerHTML = on ? '<span class="wdsa-spin">🔄</span> Refreshing…' : '🔄 Refresh';
    }
    function setTab(t) {
        tab = (t === 'expiry') ? 'expiry' : 'low';
        var a = el('wdsa-tab-low'), b = el('wdsa-tab-expiry');
        if (a) a.className = 'wdsa-tab' + (tab === 'low' ? ' active' : '');
        if (b) b.className = 'wdsa-tab' + (tab === 'expiry' ? ' active' : '');
        var hint = el('wdsa-hint');
        if (hint) {
            hint.textContent = tab === 'low'
                ? 'Products at or below their alert level (5 if you have not set one). Lowest stock first.'
                : 'Products that are already expired or will expire within ' + EXPIRY_DAYS + ' days. Soonest first.';
        }
        renderList();
    }

    function renderCategories() {
        var sel = el('wdsa-cat');
        if (!sel) return;
        var prev = sel.value || 'all';
        var cats = {};
        data[tab].forEach(function (r) { if (r.category && r.category.trim()) cats[r.category.trim()] = true; });
        var names = Object.keys(cats).sort(function (a, b) { return a.localeCompare(b); });
        var html = '<option value="all">All Categories</option>';
        names.forEach(function (c) { html += '<option value="' + esc(c) + '"' + (c === prev ? ' selected' : '') + '>' + esc(c) + '</option>'; });
        sel.innerHTML = html;
        if (prev !== 'all' && names.indexOf(prev) === -1) sel.value = 'all';
    }

    function lowRow(r) {
        var pill = r.out
            ? '<span class="wdsa-pill" style="background:#fee2e2;color:#991b1b;">Out of stock</span>'
            : '<span class="wdsa-pill" style="background:#fef3c7;color:#b45309;">Low</span>';
        var btn = (canRestock() && typeof openQuickRestockModal === 'function')
            ? '<button type="button" class="wdsa-btn" data-restock="' + esc(r.id) + '" style="padding:6px 12px;font-size:12px;background:#ecfdf5;color:#166534;border-color:#a7f3d0;">🔄 Restock</button>'
            : '';
        return '<div class="wdsa-row">' +
            '<div style="flex:1;min-width:150px;">' +
                '<div style="font-size:14px;font-weight:700;color:var(--text,#0f172a);">' + esc(r.name) + (r.category ? '<span class="wdsa-chip">' + esc(r.category) + '</span>' : '') + '</div>' +
                '<div style="font-size:12px;color:var(--text-muted,#64748b);margin-top:2px;">Left: <strong>' + esc(r.stockLabel) + '</strong> · Alert level: ' + esc(r.threshold) + '</div>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:nowrap;margin-left:auto;">' + pill + btn + '</div>' +
        '</div>';
    }

    function expiryRow(r) {
        var d = r.days, text, bg, fg;
        if (d < 0) { text = 'Expired ' + Math.abs(d) + ' day' + (Math.abs(d) === 1 ? '' : 's') + ' ago'; bg = '#fee2e2'; fg = '#991b1b'; }
        else if (d === 0) { text = 'Expires today'; bg = '#fee2e2'; fg = '#991b1b'; }
        else if (d <= 7) { text = 'Expires in ' + d + ' day' + (d === 1 ? '' : 's'); bg = '#fee2e2'; fg = '#991b1b'; }
        else { text = 'Expires in ' + d + ' days'; bg = '#fef3c7'; fg = '#b45309'; }
        var dateText = r.expDate.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
        return '<div class="wdsa-row">' +
            '<div style="flex:1;min-width:150px;">' +
                '<div style="font-size:14px;font-weight:700;color:var(--text,#0f172a);">' + esc(r.name) + (r.category ? '<span class="wdsa-chip">' + esc(r.category) + '</span>' : '') + '</div>' +
                '<div style="font-size:12px;color:var(--text-muted,#64748b);margin-top:2px;">Expiry date: <strong>' + esc(dateText) + '</strong> · In stock: ' + esc(r.stockLabel) + '</div>' +
            '</div>' +
            '<span class="wdsa-pill" style="background:' + bg + ';color:' + fg + ';">' + esc(text) + '</span>' +
        '</div>';
    }

    function renderList() {
        var list = el('wdsa-list');
        if (!list) return;
        if (!loaded) return;     // keep the "Loading…" text until the first load finishes
        var q = ((el('wdsa-search') || {}).value || '').toLowerCase().trim();
        var cat = (el('wdsa-cat') || {}).value || 'all';
        var rows = data[tab].filter(function (r) {
            if (cat !== 'all' && r.category !== cat) return false;
            if (q && r.name.toLowerCase().indexOf(q) === -1) return false;
            return true;
        });
        if (rows.length === 0) {
            var msg;
            if (data[tab].length === 0) msg = tab === 'low' ? '✅ No low-stock items. Your stock levels look healthy.' : '✅ Nothing is expired or expiring in the next ' + EXPIRY_DAYS + ' days.';
            else msg = 'No matching products.';
            list.innerHTML = '<div style="padding:22px;text-align:center;font-size:14px;color:var(--text-muted,#64748b);">' + msg + '</div>';
            return;
        }
        list.innerHTML = rows.map(tab === 'low' ? lowRow : expiryRow).join('');
    }

    function renderAll() {
        var a = el('wdsa-n-low'), b = el('wdsa-n-expiry');
        if (a) a.textContent = String(data.low.length);
        if (b) b.textContent = String(data.expiry.length);
        var br = el('wdsa-branch');
        if (br) br.textContent = 'Branch: ' + ((typeof branchNameOf === 'function') ? branchNameOf(currentBranch) : currentBranch);
        renderCategories();
        renderList();
    }

    // ---------- start the screen when the app puts it on the page ----------
    function init(root) {
        root.setAttribute('data-init', '1');
        ensureStyle();
        data = { low: [], expiry: [] };
        loaded = false;
        el('wdsa-refresh').addEventListener('click', function () { loadAlerts(); });
        el('wdsa-tab-low').addEventListener('click', function () { setTab('low'); renderCategories(); renderList(); });
        el('wdsa-tab-expiry').addEventListener('click', function () { setTab('expiry'); renderCategories(); renderList(); });
        el('wdsa-search').addEventListener('input', renderList);
        el('wdsa-cat').addEventListener('change', renderList);
        el('wdsa-list').addEventListener('click', function (e) {
            var b = e.target.closest ? e.target.closest('[data-restock]') : null;
            if (!b) return;
            restockFromHere = true;
            try { openQuickRestockModal(currentBranch, b.getAttribute('data-restock')); } catch (err) { console.warn(err); restockFromHere = false; }
        });
        setTab(pendingTab || 'low');
        pendingTab = null;
        var br = el('wdsa-branch');
        if (br) br.textContent = 'Branch: ' + ((typeof branchNameOf === 'function') ? branchNameOf(currentBranch) : currentBranch);
        loadAlerts();
    }

    var scheduled = null;
    function check() {
        var root = inRoot();
        if (root && !root.getAttribute('data-init')) { try { init(root); } catch (e) { console.warn('[stock-alerts]', e); } }
    }
    function schedule() {
        if (scheduled) return;
        scheduled = setTimeout(function () { scheduled = null; check(); }, 60);
    }
    function start() {
        var ws = el('workspace-content');
        if (!ws) return false;
        new MutationObserver(schedule).observe(ws, { childList: true, subtree: true });
        schedule();
        return true;
    }

    // ---------- hooks into the rest of the app ----------
    // Dashboard alert list refreshed -> update the sidebar number.
    var origRender = window.renderDashboardAlerts;
    if (typeof origRender === 'function' && !origRender.__wdsa) {
        var wr = function () {
            var res = origRender.apply(this, arguments);
            try {
                if (!inRoot() && typeof dashboardAlertsCache !== 'undefined' && Array.isArray(dashboardAlertsCache)) setBadge(dashboardAlertsCache.length);
            } catch (e) {}
            return res;
        };
        wr.__wdsa = true;
        window.renderDashboardAlerts = wr;
    }
    // After a restock from this screen, reload the list.
    var origClose = window.closeQuickRestockModal;
    if (typeof origClose === 'function' && !origClose.__wdsa) {
        var wc = function () {
            var res = origClose.apply(this, arguments);
            if (restockFromHere) { restockFromHere = false; if (inRoot()) setTimeout(loadAlerts, 700); }
            return res;
        };
        wc.__wdsa = true;
        window.closeQuickRestockModal = wc;
    }
    // Admin switched branch while on this screen -> reload for the new branch.
    var origBranch = window.switchCurrentBranch;
    if (typeof origBranch === 'function' && !origBranch.__wdsa) {
        var wb = function () {
            var res = origBranch.apply(this, arguments);
            if (inRoot()) setTimeout(loadAlerts, 50);
            return res;
        };
        wb.__wdsa = true;
        window.switchCurrentBranch = wb;
    }

    // Used by the dashboard ("Needs your attention") to open this screen on the right tab.
    window.wdOpenStockAlerts = function (which) {
        pendingTab = (which === 'expiry') ? 'expiry' : 'low';
        if (inRoot()) { setTab(pendingTab); pendingTab = null; renderCategories(); renderList(); loadAlerts(); return; }
        try { switchView('stock-alerts-view'); } catch (e) { console.warn(e); }
    };

    registerTemplate();
    ensureSidebarButton();
    if (!start()) document.addEventListener('DOMContentLoaded', start);
    document.addEventListener('DOMContentLoaded', ensureSidebarButton);
    window.addEventListener('load', ensureSidebarButton);

    console.log('Wise Decision stock-alerts-patch.js v1 loaded');
})();
