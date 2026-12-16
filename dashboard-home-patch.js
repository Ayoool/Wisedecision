
// ==================== DASHBOARD HOME PATCH v2 ====================
// Load LAST (after accountant-edit-patch.js), with defer.
//
// v2 changes:
// - Inventory Health Alerts hidden by default.
// - Show list / Hide list toggle.
// - Existing alert filters preserved.
// - Alerts remain hidden when reloaded unless user opens them.
//
// All existing dashboard calculations and Firebase data remain unchanged.

(function () {
    'use strict';
    if (window.__wdHome) return;
    window.__wdHome = true;

    var RECENT_COUNT = 3;
    var AUTO_REFRESH_SECONDS = 120;
    var PROFIT_ROLES = ['Admin', 'Manager'];

    var busy = false;
    var lastLoaded = 0;
    var alertsReady = false;
    var autoTimer = null;

    // NEW: Inventory alerts hidden by default.
    var alertsVisible = false;

    // ---------- helpers ----------
    function el(id) { return document.getElementById(id); }

    function esc(s) {
        if (typeof escapeHtml === 'function') return escapeHtml(s);
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function money(n) {
        return '₦' + (Math.round((Number(n) || 0) * 100) / 100).toLocaleString();
    }

    function timeStr(d) {
        return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }

    function withTimeout(p, ms) {
        return Promise.race([
            p,
            new Promise(function (_, rej) {
                setTimeout(function () {
                    rej(new Error('timeout'));
                }, ms);
            })
        ]);
    }

    function go(view) {
        try { switchView(view); } catch (e) { console.warn(e); }
    }

    function showProfit() {
        return typeof currentUserRole !== 'undefined' &&
            PROFIT_ROLES.indexOf(currentUserRole) !== -1;
    }

    function ensureStyle() {
        if (el('wdh-style')) return;

        var st = document.createElement('style');
        st.id = 'wdh-style';

        st.textContent =
            '.wdh-card{background:#fff;border:1px solid #eef2f7;border-radius:14px;box-shadow:0 6px 18px rgba(15,23,42,0.06);}' +
            '.wdh-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;margin:0;padding:12px;font-size:14px;font-weight:700;color:#0f172a;background:#fff;border:1px solid #e2e8f0;border-radius:12px;cursor:pointer;box-shadow:0 2px 8px rgba(15,23,42,0.05);}' +
            '.wdh-btn:hover{background:#f8fafc;}' +
            '.wdh-btn:disabled{opacity:0.6;cursor:default;}' +
            '.wdh-link{font-size:12px;font-weight:700;color:#0284c7;cursor:pointer;background:none;border:none;padding:0;}' +
            '.wdh-row{display:flex;align-items:center;gap:10px;padding:11px 0;border-top:1px solid #eef2f7;}' +
            '@keyframes wdh-spin{to{transform:rotate(360deg);}}' +
            '.wdh-spin{display:inline-block;animation:wdh-spin 0.9s linear infinite;}';

        document.head.appendChild(st);
    }

    // ---------- dashboard cards ----------
    function statCard(label, valueHtml, noteHtml) {
        return '<div class="wdh-card" style="padding:14px;">' +
            '<div style="font-size:12px;font-weight:700;color:var(--text-muted,#64748b);">' + label + '</div>' +
            '<div style="font-size:22px;font-weight:800;margin-top:4px;color:var(--text,#0f172a);">' + valueHtml + '</div>' +
            '<div style="font-size:12px;margin-top:3px;color:var(--text-muted,#64748b);">' + noteHtml + '</div>' +
        '</div>';
    }

    function buildShell() {
        var h = new Date().getHours();
        var greet = h < 12 ? 'Good morning' : (h < 17 ? 'Good afternoon' : 'Good evening');

        var titleEl = el('dashboard-store-title');
        var title = titleEl ? titleEl.textContent : '';

        var branch = (typeof branchNameOf === 'function')
            ? branchNameOf(currentBranch)
            : currentBranch;

        var cards =
            statCard("Today's sales", '<span id="wdh-sales">…</span>', '<span id="wdh-sales-note">&nbsp;</span>') +
            statCard('Sales made', '<span id="wdh-count">…</span>', '<span id="wdh-avg">&nbsp;</span>');

        if (showProfit()) {
            cards += statCard('Profit this month', '<span id="net-profit-display">…</span>', 'After expenses');
        }

        cards += statCard('Customers owe you', '<span id="wdh-owed" style="color:#b91c1c;">₦0</span>', '<span id="wdh-owed-note">&nbsp;</span>');

        return '' +
            '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:14px;">' +
                '<div>' +
                    '<div style="font-size:13px;color:var(--text-muted,#64748b);">' + greet + '</div>' +
                    '<div style="font-size:22px;font-weight:800;line-height:1.2;color:var(--text,#0f172a);">' + esc(title) + '</div>' +
                    '<div style="margin-top:6px;"><span style="font-size:11px;font-weight:bold;color:#166534;background:#dcfce7;border:1px solid #86efac;padding:3px 10px;border-radius:8px;">' + esc(branch) + ' branch</span></div>' +
                '</div>' +
                '<div style="text-align:right;">' +
                    '<button type="button" id="wdh-refresh" class="wdh-btn" style="width:auto;padding:8px 14px;font-size:13px;">🔄 Refresh</button>' +
                    '<div id="wdh-updated" style="font-size:11px;color:var(--text-muted,#64748b);margin-top:4px;"></div>' +
                '</div>' +
            '</div>' +

            '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;">' + cards + '</div>' +

            '<div class="wdh-card" style="padding:4px 14px;margin-top:12px;">' +
                '<div style="display:flex;justify-content:space-between;align-items:baseline;padding:12px 0 4px;">' +
                    '<div style="font-size:15px;font-weight:800;color:var(--text,#0f172a);">Recent sales</div>' +
                    '<button type="button" id="wdh-viewall" class="wdh-link">View all</button>' +
                '</div>' +
                '<div id="wdh-recent"><div style="padding:14px 0;font-size:13px;color:var(--text-muted,#64748b);">Loading…</div></div>' +
            '</div>' +

            '<div class="wdh-card" style="padding:4px 14px;margin-top:12px;">' +
                '<div style="font-size:15px;font-weight:800;padding:12px 0 4px;color:var(--text,#0f172a);">Needs your attention</div>' +
                '<div id="wdh-attn"><div style="padding:12px 0;font-size:13px;color:var(--text-muted,#64748b);border-top:1px solid #eef2f7;">Checking stock…</div></div>' +
            '</div>';
    }

    function bind(home) {
        el('wdh-refresh').addEventListener('click', manualRefresh);

        el('wdh-viewall').addEventListener('click', function () {
            go('reports-view');
        });

        home.querySelectorAll('[data-wdh]').forEach(function (b) {
            b.addEventListener('click', function () {
                var a = b.getAttribute('data-wdh');

                if (a === 'sale') go('pos-view');
                else if (a === 'expense') go('expenses-view');
                else if (a === 'restock') go('inventory-view');
                else if (a === 'product') {
                    go('inventory-view');
                    setTimeout(function () {
                        try {
                            if (typeof openAddProductModal === 'function') openAddProductModal();
                        } catch (e) {}
                    }, 400);
                }
            });
        });
    }

    // ---------- Customers owe you ----------
    function updateOwed() {
        var a = el('wdh-owed');
        var n = el('wdh-owed-note');

        if (!a) return;

        var total = 0, count = 0;

        try {
            Object.keys(customersCache || {}).forEach(function (id) {
                var b = Number(customersCache[id].balance) || 0;
                if (b > 0) {
                    total += b;
                    count++;
                }
            });
        } catch (e) {}

        a.textContent = money(total);

        if (n) {
            n.textContent = count === 0
                ? 'No debts'
                : (count + ' customer' + (count === 1 ? '' : 's'));
        }
    }

    // ---------- Inventory alerts SHOW / HIDE ----------
    function getAlertsBox() {
        return document.querySelector('#workspace-content .alert-card-box');
    }

    function applyAlertsVisibility() {
        var box = getAlertsBox();

        if (!box) return;

        box.style.display = alertsVisible ? '' : 'none';
    }

    function updateAlertToggleLabels() {
        var box = el('wdh-attn');

        if (!box) return;

        box.querySelectorAll('.wdh-alert-toggle').forEach(function (btn) {
            btn.textContent = alertsVisible ? 'Hide list' : 'Show list';
            btn.setAttribute('aria-expanded', alertsVisible ? 'true' : 'false');
        });
    }

    function setAlertsVisible(visible, type) {
        alertsVisible = visible;

        if (visible && type) {
            try {
                if (typeof setDashboardAlertsTypeFilter === 'function') {
                    setDashboardAlertsTypeFilter(type);
                }
            } catch (e) {}
        }

        applyAlertsVisibility();
        updateAlertToggleLabels();

        var box = getAlertsBox();

        if (visible && box) {
            setTimeout(function () {
                var currentBox = getAlertsBox();

                if (alertsVisible && currentBox) {
                    currentBox.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start'
                    });
                }
            }, 150);
        }
    }

    function toggleAlerts(type) {
        setAlertsVisible(!alertsVisible, type);
    }

    // ---------- Needs your attention ----------
    function attnLine(icon, text, actionLabel, onTap) {
        var row = document.createElement('div');
        row.className = 'wdh-row';

        row.innerHTML =
            '<div style="font-size:20px;">' + icon + '</div>' +
            '<div style="flex:1;font-size:14px;color:var(--text,#0f172a);">' + text + '</div>' +
            '<button type="button" class="wdh-link">' + actionLabel + '</button>';

        row.querySelector('button').addEventListener('click', onTap);

        return row;
    }

    function updateAttention() {
        var box = el('wdh-attn');

        if (!box) return;

        var cache = (
            typeof dashboardAlertsCache !== 'undefined' &&
            Array.isArray(dashboardAlertsCache)
        ) ? dashboardAlertsCache : [];

        var low = cache.filter(function (a) {
            return a.isLowStock;
        }).length;

        var exp = cache.filter(function (a) {
            return a.isExpiringSoon;
        }).length;

        box.innerHTML = '';

        if (low > 0) {
            box.appendChild(
                attnLine(
                    '⚠️',
                    low + ' item' + (low === 1 ? '' : 's') + ' running low',
                    alertsVisible ? 'Hide list' : 'Show list',
                    function () {
                        toggleAlerts('low_stock');
                    }
                )
            );
        }

        if (exp > 0) {
            box.appendChild(
                attnLine(
                    '⏳',
                    exp + ' item' + (exp === 1 ? '' : 's') + ' expire within 30 days',
                    alertsVisible ? 'Hide list' : 'Show list',
                    function () {
                        toggleAlerts('expiring_soon');
                    }
                )
            );
        }

        box.querySelectorAll('.wdh-row .wdh-link').forEach(function (btn) {
            btn.classList.add('wdh-alert-toggle');
            btn.setAttribute('aria-expanded', alertsVisible ? 'true' : 'false');
        });

        if (low === 0 && exp === 0) {
            box.innerHTML =
                '<div class="wdh-row">' +
                    '<div style="font-size:20px;">✅</div>' +
                    '<div style="flex:1;font-size:14px;color:var(--text,#0f172a);">' +
                        'All good. No stock or expiry alerts.' +
                    '</div>' +
                '</div>';
        }

        applyAlertsVisibility();
    }

    // ---------- Sales numbers + Recent sales ----------
    function methodLabel(tx) {
        var pb = tx.paymentBreakdown;

        if (!pb) return 'Cash';

        var cash = Number(pb.cash) || 0;
        var tr = Number(pb.transfer) || 0;
        var cr = Number(pb.credit) || 0;

        var used = (cash > 0 ? 1 : 0) +
            (tr > 0 ? 1 : 0) +
            (cr > 0 ? 1 : 0);

        if (used > 1) return 'Split payment';
        if (tr > 0) return 'Transfer';
        if (cr > 0) return 'Credit';

        return 'Cash';
    }

    function whenLabel(ms) {
        if (!ms) return '';

        var d = new Date(ms);
        var now = new Date();

        var yest = new Date(now);
        yest.setDate(yest.getDate() - 1);

        if (d.toDateString() === now.toDateString()) return timeStr(d);

        if (d.toDateString() === yest.toDateString()) {
            return 'Yesterday ' + timeStr(d);
        }

        return d.toLocaleDateString([], {
            day: 'numeric',
            month: 'short'
        }) + ' ' + timeStr(d);
    }

    function recentRow(r) {
        var icon = '✓';
        var bg = '#dcfce7';
        var fg = '#166534';
        var status = r.method;

        if (r.kind === 'pending') {
            icon = '⏳';
            bg = '#fef3c7';
            fg = '#b45309';
            status = 'Waiting for payment';
        } else if (r.kind === 'refunded') {
            icon = '↩';
            bg = '#fee2e2';
            fg = '#991b1b';
            status = 'Refunded';
        } else if (r.kind === 'partial') {
            icon = '↩';
            bg = '#fef3c7';
            fg = '#b45309';
            status = 'Partly refunded';
        }

        return '<div class="wdh-row">' +
            '<div style="width:34px;height:34px;border-radius:50%;background:' + bg + ';color:' + fg + ';display:flex;align-items:center;justify-content:center;font-weight:800;flex:none;">' + icon + '</div>' +
            '<div style="flex:1;min-width:0;">' +
                '<div style="font-size:14px;font-weight:700;color:var(--text,#0f172a);">' + esc(r.id) + '</div>' +
                '<div style="font-size:12px;color:var(--text-muted,#64748b);">' + esc(r.staff) + ' · ' + esc(whenLabel(r.date)) + ' · ' + esc(status) + '</div>' +
            '</div>' +
            '<div style="font-size:14px;font-weight:800;color:var(--text,#0f172a);">' + money(r.amount) + '</div>' +
        '</div>';
    }

    function render(data) {
        var s = el('wdh-sales');

        if (!s) return;

        s.textContent = money(data.todaySales);
        el('wdh-count').textContent = String(data.todayCount);

        el('wdh-avg').textContent = data.todayCount > 0
            ? ('Avg ' + money(data.todaySales / data.todayCount) + ' each')
            : 'No sales yet today';

        var note = el('wdh-sales-note');

        if (data.ySoFar > 0) {
            var pct = Math.round(
                ((data.todaySales - data.ySoFar) / data.ySoFar) * 100
            );

            var up = pct >= 0;

            note.innerHTML =
                '<span style="font-weight:700;color:' +
                (up ? '#166534' : '#b91c1c') + ';">' +
                (up ? '▲ ' : '▼ ') + Math.abs(pct) +
                '%</span> vs this time yesterday';
        } else {
            note.textContent = data.todaySales > 0
                ? 'No sales this time yesterday'
                : 'No sales yet today';
        }

        var box = el('wdh-recent');

        if (box) {
            box.innerHTML = data.rows.length
                ? data.rows.map(recentRow).join('')
                : '<div style="padding:14px 0;font-size:13px;color:var(--text-muted,#64748b);border-top:1px solid #eef2f7;">No sales yet. Your latest sales will show here.</div>';
        }
    }

    function setUpdated(text, isError) {
        var u = el('wdh-updated');

        if (!u) return;

        u.textContent = text;
        u.style.color = isError
            ? '#b91c1c'
            : 'var(--text-muted,#64748b)';
    }

    function setBusy(on) {
        busy = on;

        var b = el('wdh-refresh');

        if (!b) return;

        b.disabled = on;
        b.innerHTML = on
            ? '<span class="wdh-spin">🔄</span> Refreshing…'
            : '🔄 Refresh';
    }

    function loadData() {
        if (
            typeof currentStoreId === 'undefined' ||
            !currentStoreId ||
            typeof firebase === 'undefined'
        ) return Promise.resolve();

        if (busy) return Promise.resolve();

        var storeId = currentStoreId;
        var branch = currentBranch;
        var db = firebase.database();

        setBusy(true);

        return withTimeout(Promise.all([
            db.ref('stores/' + storeId + '/transactions')
                .limitToLast(300).once('value'),

            db.ref('stores/' + storeId + '/pendingOrders')
                .once('value')
                .catch(function () { return null; })
        ]), 15000).then(function (r) {

            if (
                storeId !== currentStoreId ||
                branch !== currentBranch ||
                !el('wdh-home')
            ) return;

            var now = new Date();
            var todayStr = now.toDateString();

            var yest = new Date(now);
            yest.setDate(yest.getDate() - 1);

            var yStr = yest.toDateString();
            var cutoff = now.getTime() - 86400000;

            var todaySales = 0;
            var todayCount = 0;
            var ySoFar = 0;
            var rows = [];

            r[0].forEach(function (child) {
                var tx = child.val();

                if (!tx || (tx.branchId || 'main') !== branch) return;

                var d = tx.date ? new Date(tx.date) : null;
                var ms = d ? d.getTime() : 0;
                var amt = Number(tx.totalAmount) || 0;

                if (d) {
                    var ds = d.toDateString();

                    if (ds === todayStr) {
                        todaySales += amt;
                        todayCount++;
                    } else if (ds === yStr && ms <= cutoff) {
                        ySoFar += amt;
                    }
                }

                var kind = tx.refundStatus === 'Refunded'
                    ? 'refunded'
                    : (tx.refundStatus === 'Partially Refunded' ? 'partial' : 'paid');

                rows.push({
                    id: tx.txId || child.key,
                    staff: String(tx.staff || tx.soldBy || 'Staff')
                        .replace(/\s*\(.*\)\s*$/, ''),
                    date: ms,
                    amount: amt,
                    kind: kind,
                    method: methodLabel(tx)
                });
            });

            if (r[1]) {
                r[1].forEach(function (child) {
                    var o = child.val();

                    if (
                        !o ||
                        o.status !== 'Pending Verification' ||
                        (o.branchId || 'main') !== branch
                    ) return;

                    rows.push({
                        id: o.txId || child.key,
                        staff: String(o.staff || o.soldBy || 'Staff')
                            .replace(/\s*\(.*\)\s*$/, ''),
                        date: o.date ? new Date(o.date).getTime() : 0,
                        amount: Number(o.totalAmount) || 0,
                        kind: 'pending',
                        method: ''
                    });
                });
            }

            rows.sort(function (a, b) {
                return b.date - a.date;
            });

            render({
                todaySales: todaySales,
                todayCount: todayCount,
                ySoFar: ySoFar,
                rows: rows.slice(0, RECENT_COUNT)
            });

            lastLoaded = Date.now();

            setUpdated('Updated ' + timeStr(new Date()), false);

        }).catch(function (e) {
            console.warn('[dashboard-home] refresh failed', e);
            setUpdated('Could not refresh. Check your connection.', true);

        }).then(function () {
            setBusy(false);
        });
    }

    function manualRefresh() {
        if (busy) return;

        alertsReady = false;

        try {
            if (typeof loadDashboardMetrics === 'function') {
                loadDashboardMetrics();
            }
        } catch (e) {}

        try {
            if (
                showProfit() &&
                typeof loadProfitAndLossModule === 'function'
            ) {
                loadProfitAndLossModule();
            }
        } catch (e) {}

        updateOwed();
        loadData();
    }

    // ---------- Wrap original inventory alerts renderer ----------
    var origRenderAlerts = window.renderDashboardAlerts;

    if (
        typeof origRenderAlerts === 'function' &&
        !origRenderAlerts.__wdh
    ) {
        var wrapped = function () {
            var res = origRenderAlerts.apply(this, arguments);

            alertsReady = true;

            try {
                updateAttention();
                applyAlertsVisibility();
                updateAlertToggleLabels();
            } catch (e) {
                console.warn('[dashboard-home] alert visibility error', e);
            }

            return res;
        };

        wrapped.__wdh = true;
        window.renderDashboardAlerts = wrapped;
    }

    // ---------- mount ----------
    function mount() {
        var ws = el('workspace-content');

        if (!ws || el('wdh-home')) return;

        var oldVal = el('dash-today-sales');

        if (!oldVal || !ws.contains(oldVal)) return;

        ensureStyle();

        var home = document.createElement('div');
        home.id = 'wdh-home';
        home.style.cssText = 'margin:0 0 16px;';
        home.innerHTML = buildShell();

        var oldCard = oldVal.parentElement;
        var grid = oldCard ? oldCard.parentElement : null;

        if (oldCard) oldCard.style.display = 'none';

        if (grid && grid.parentElement === ws) {
            var prev = grid.previousElementSibling;

            if (prev && prev.tagName === 'H2') {
                prev.style.display = 'none';
            }

            grid.insertAdjacentElement('beforebegin', home);
        } else {
            ws.insertBefore(home, ws.firstChild);
        }

        bind(home);

        alertsReady = false;

        // NEW: Start with inventory alerts collapsed.
        alertsVisible = false;
        applyAlertsVisibility();

        updateOwed();
        loadData();

        setTimeout(function () {
            if (el('wdh-home') && !alertsReady) {
                updateAttention();
                applyAlertsVisibility();
            }
        }, 2000);

        setTimeout(function () {
            var p = el('net-profit-display');

            if (
                p &&
                p.textContent === '…' &&
                showProfit() &&
                typeof loadProfitAndLossModule === 'function'
            ) {
                try {
                    loadProfitAndLossModule();
                } catch (e) {}
            }
        }, 3000);

        startAuto();
    }

    function startAuto() {
        if (autoTimer || !AUTO_REFRESH_SECONDS) return;

        autoTimer = setInterval(function () {
            if (!el('wdh-home')) {
                clearInterval(autoTimer);
                autoTimer = null;
                return;
            }

            if (document.hidden || busy) return;

            updateOwed();
            loadData();

        }, AUTO_REFRESH_SECONDS * 1000);
    }

    document.addEventListener('visibilitychange', function () {
        if (
            !document.hidden &&
            el('wdh-home') &&
            Date.now() - lastLoaded > 60000
        ) {
            updateOwed();
            loadData();
        }
    });

    var pending = null;

    function schedule() {
        if (pending) return;

        pending = setTimeout(function () {
            pending = null;

            try {
                mount();

                // Keep the inventory alerts in the user's chosen state.
                applyAlertsVisibility();
                updateAlertToggleLabels();

            } catch (e) {
                console.warn('[dashboard-home]', e);
            }

        }, 100);
    }

    function start() {
        var ws = el('workspace-content');

        if (!ws) return false;

        new MutationObserver(schedule).observe(ws, {
            childList: true,
            subtree: true
        });

        schedule();

        return true;
    }

    if (!start()) {
        document.addEventListener('DOMContentLoaded', start);
    }

    console.log('Wise Decision dashboard-home-patch.js v2 loaded');

})();
