// ==================== SUPERMARKET PATCH v1 ====================
// Load LAST in app.html (after business-health-payroll-patch.js), with defer.
//
// For stores whose storeType is "supermarket":
//   1) a SUPERMARKET DASHBOARD replaces the general dashboard
//        today's sales (vs the same time yesterday), baskets + average basket, items sold, orders waiting for payment,
//        gross profit (Admin only), sales by hour (busiest hour), payment mix, top-selling items, sales by department,
//        cashier performance (baskets, sales, cash, transfer/POS), recent baskets and stock health
//        (out of stock, low stock, expiring, expired, stock value)
//   2) ONE SELLING PRICE: supermarkets only have a cost price and one selling price, so
//        - the Add/Edit Product window hides wholesale price, "sell in pieces" and unit names
//          (new products are saved with unit name "Item", 1 item per unit, no piece price)
//        - the Inventory table hides the Wholesale and Pack Size columns
//        - the POS hides the Retail/Wholesale and Pack/Piece buttons and always sells at the selling price
//        - the POS product list and cart no longer show "Wholesale" or "pack"
//        - the Category box suggests supermarket departments (Beverages, Provisions, Toiletries ...)
//   Every other store type is left exactly as it is.
//
// HOW A STORE BECOMES A SUPERMARKET: set  stores/<storeId>/storeType = "supermarket"  (Firebase, or the
// registration type list: add  <option value="supermarket">Supermarket</option>  to the store-type select).

(function () {
    'use strict';
    if (window.__wdSM) return;
    window.__wdSM = true;

    var TYPE = 'supermarket';
    var DAY = 86400000;
    var AUTO_REFRESH_SECONDS = 120;          // sales refresh while the dashboard is open (0 = off)
    var INV_REFRESH_MS = 10 * 60000;         // stock list is re-read at most this often
    var DEPTS = ['Beverages', 'Provisions', 'Snacks & Confectionery', 'Toiletries', 'Household & Cleaning', 'Frozen Foods', 'Bakery', 'Fresh Produce', 'Dairy & Eggs', 'Baby Care', 'Cosmetics', 'Stationery'];

    // ---------- helpers ----------
    function el(id) { return document.getElementById(id); }
    function esc(s) {
        if (typeof escapeHtml === 'function') return escapeHtml(s);
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
    function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
    function money(n) { var v = r2(n); return (v < 0 ? '-' : '') + '₦' + Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 2 }); }
    function pct(n) { return (Math.round((Number(n) || 0) * 10) / 10) + '%'; }
    function curStore() { return typeof currentStoreId !== 'undefined' ? currentStoreId : null; }
    function curBranch() { return (typeof currentBranch !== 'undefined' && currentBranch) ? currentBranch : 'main'; }
    function curRole() { return typeof currentUserRole !== 'undefined' ? String(currentUserRole || '') : ''; }
    function baseRef() { return firebase.database().ref('stores/' + curStore()); }
    function withTimeout(p, ms) { return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]); }
    function cleanName(s) { return String(s || 'Staff').replace(/\s*\(.*\)\s*$/, '').trim() || 'Staff'; }
    function timeStr(d) { return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
    function branchLabel(id) { return typeof branchNameOf === 'function' ? branchNameOf(id) : id; }
    function setText(id, t) { var e = el(id); if (e && e.textContent !== t) e.textContent = t; }

    // ---------- is this store a supermarket? ----------
    var types = {}, typeTry = {};
    function loadType() {
        var sid = curStore();
        if (!sid || typeof firebase === 'undefined') return Promise.resolve('');
        if (types[sid] !== undefined) return Promise.resolve(types[sid]);
        if (typeTry[sid] && Date.now() - typeTry[sid] < 5000) return Promise.resolve('');
        typeTry[sid] = Date.now();
        return withTimeout(baseRef().child('storeType').once('value'), 8000).then(function (s) {
            types[sid] = String(s.val() || '').toLowerCase().trim();
            return types[sid];
        }).catch(function () { return ''; });
    }
    function isSM() { var sid = curStore(); return !!sid && types[sid] === TYPE; }
    window.wdIsSupermarket = isSM;

    // ---------- styles ----------
    function ensureStyle() {
        if (el('wdsm-style')) return;
        var st = document.createElement('style');
        st.id = 'wdsm-style';
        st.textContent =
            'body.wdsm .wdsm-hide{display:none!important;}' +
            'body.wdsm .wdsm-one-col{grid-template-columns:1fr!important;}' +
            'body.wdsm .wdsm-inv thead th:nth-child(5),body.wdsm .wdsm-inv thead th:nth-child(6),body.wdsm .wdsm-inv tbody tr td:nth-child(5):not(:only-child),body.wdsm .wdsm-inv tbody tr td:nth-child(6):not(:only-child){display:none!important;}' +
            'body.wdsm #workspace-content:has(> #wdsm-home) > :not(#wdsm-home){display:none!important;}' +
            '#wdsm-home{padding:4px 0 20px;}' +
            '.wdsm-card{background:#fff;border:1px solid #eef2f7;border-radius:14px;box-shadow:0 6px 18px rgba(15,23,42,.06);padding:16px;}' +
            '.wdsm-h{font-size:15px;font-weight:800;color:#0f172a;margin:0 0 10px;display:flex;justify-content:space-between;align-items:baseline;gap:8px;}' +
            '.wdsm-sub{font-size:12px;color:#64748b;}' +
            '.wdsm-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:14px 0;}' +
            '.wdsm-kpi{background:#fff;border:1px solid #eef2f7;border-radius:14px;box-shadow:0 6px 18px rgba(15,23,42,.06);padding:14px 16px;border-top:3px solid #14b8a6;}' +
            '.wdsm-kpi .l{font-size:12px;font-weight:700;color:#64748b;}' +
            '.wdsm-kpi .v{font-size:24px;font-weight:900;margin-top:3px;color:#0f172a;letter-spacing:-.5px;}' +
            '.wdsm-kpi .n{font-size:12px;margin-top:3px;color:#64748b;}' +
            '.wdsm-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-bottom:14px;}' +
            '.wdsm-span2{grid-column:span 2;}' +
            '.wdsm-btn{display:inline-flex;align-items:center;gap:6px;margin:0;padding:8px 14px;font-size:13px;font-weight:700;color:#0f172a;background:#fff;border:1px solid #e2e8f0;border-radius:10px;cursor:pointer;width:auto;}' +
            '.wdsm-btn:hover{background:#f8fafc;}.wdsm-btn:disabled{opacity:.6;cursor:default;}' +
            '.wdsm-link{font-size:12px;font-weight:700;color:#0284c7;cursor:pointer;background:none;border:none;padding:0;width:auto;margin:0;}' +
            '.wdsm-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;}' +
            'table.wdsm-t{width:100%;border-collapse:collapse;font-size:13px;}' +
            '.wdsm-t th{text-align:left;padding:7px 8px;background:#f8fafc;color:#475569;font-size:12px;white-space:nowrap;border:none;}' +
            '.wdsm-t td{padding:8px;border:none;border-top:1px solid #eef2f7;white-space:nowrap;color:#0f172a;}' +
            '.wdsm-t .n{text-align:right;}' +
            '.wdsm-bar{height:8px;background:#e2e8f0;border-radius:6px;overflow:hidden;margin-top:4px;}.wdsm-bar>i{display:block;height:100%;border-radius:6px;background:linear-gradient(90deg,#14b8a6,#0284c7);}' +
            '.wdsm-li{padding:8px 0;border-top:1px solid #eef2f7;font-size:13px;}.wdsm-li:first-of-type{border-top:none;}' +
            '.wdsm-li .t{display:flex;justify-content:space-between;gap:8px;font-weight:700;}' +
            '.wdsm-hours{display:flex;align-items:flex-end;gap:5px;height:150px;overflow-x:auto;padding-top:6px;}' +
            '.wdsm-hcol{flex:1;min-width:24px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;}' +
            '.wdsm-hcol i{display:block;width:100%;border-radius:5px 5px 0 0;background:#bae6fd;}' +
            '.wdsm-hcol.peak i{background:linear-gradient(180deg,#14b8a6,#0284c7);}.wdsm-hcol.now i{outline:2px solid #fbbf24;}' +
            '.wdsm-hlab{display:flex;gap:5px;overflow:hidden;margin-top:4px;}.wdsm-hlab span{flex:1;min-width:24px;text-align:center;font-size:11px;color:#64748b;}' +
            '.wdsm-mix{display:flex;height:14px;border-radius:8px;overflow:hidden;background:#e2e8f0;margin:8px 0 12px;}' +
            '.wdsm-dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;}' +
            '.wdsm-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;}' +
            '.wdsm-tile{border:1px solid #eef2f7;border-radius:12px;padding:12px 14px;cursor:pointer;background:#fff;transition:.2s;}' +
            '.wdsm-tile:hover{border-color:#14b8a6;transform:translateY(-2px);box-shadow:0 8px 18px rgba(15,23,42,.08);}' +
            '.wdsm-tile .v{font-size:24px;font-weight:900;}.wdsm-tile .l{font-size:12px;font-weight:700;color:#64748b;}' +
            '.wdsm-alert{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:12px;padding:10px 14px;font-size:14px;font-weight:700;margin-top:12px;cursor:pointer;}' +
            '.wdsm-pill{display:inline-block;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:800;}' +
            '@keyframes wdsm-spin{to{transform:rotate(360deg);}}.wdsm-spin{display:inline-block;animation:wdsm-spin .9s linear infinite;}' +
            '@media (max-width:900px){.wdsm-row{grid-template-columns:1fr;}.wdsm-span2{grid-column:auto;}}';
        document.head.appendChild(st);
    }

    // ---------- data ----------
    var S = { sid: null, branch: null, inv: null, invAt: 0, today: null, at: 0, busy: false, error: '', timer: null };

    function buildInv(snap) {
        var inv = { items: {}, byName: {}, n: 0, out: 0, low: 0, expiring: 0, expired: 0, value: 0 }, now = Date.now();
        snap.forEach(function (ch) {
            var it = ch.val();
            if (!it || typeof it !== 'object') return;
            var upp = num(it.unitsPerPack) || 1, cpp = num(it.costPrice) / upp;
            var stock = num(it.stock !== undefined ? it.stock : it.stockQty);
            var thr = (it.lowStockThreshold !== null && it.lowStockThreshold !== undefined && !isNaN(Number(it.lowStockThreshold))) ? Number(it.lowStockThreshold) : 5;
            var ex = it.expiry || it.expiryDate, exMs = 0;
            if (ex) { var d = new Date(ex); if (!isNaN(d.getTime())) exMs = d.getTime(); }
            var name = it.name || it.productName || 'Unnamed Item';
            var rec = { name: name, cat: (it.category || '').trim(), cpp: cpp, stock: stock };
            inv.items[ch.key] = rec;
            inv.byName[name.toLowerCase().trim()] = rec;
            inv.n++;
            inv.value += Math.max(0, stock) * cpp;
            if (stock <= 0) inv.out++; else if (stock <= thr) inv.low++;
            if (exMs && stock > 0) {
                var days = Math.ceil((exMs - now) / DAY);
                if (days < 0) inv.expired++; else if (days <= 30) inv.expiring++;
            }
        });
        return inv;
    }

    function buildToday(r) {
        var branch = curBranch(), now = new Date(), a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), b = a + DAY;
        var cutoff = now.getTime() - DAY, inv = S.inv;
        var T = { sales: 0, baskets: 0, items: 0, cogs: 0, cash: 0, transfer: 0, credit: 0, ySoFar: 0, refunds: 0, costBack: 0, unknown: 0,
            hours: [], top: {}, dept: {}, cashiers: {}, pendingN: 0, pendingV: 0, recent: [] };
        for (var h = 0; h < 24; h++) T.hours.push({ s: 0, c: 0 });
        var seen = {};

        function addRecent(id, staff, ms, amount, status, method) { T.recent.push({ id: id, staff: staff, ms: ms, amount: amount, status: status, method: method }); }
        function method(tx, total) {
            var pb = tx.paymentBreakdown;
            if (!pb) return 'Cash';
            var c = num(pb.cash), t = num(pb.transfer), cr = num(pb.credit), used = (c > 0 ? 1 : 0) + (t > 0 ? 1 : 0) + (cr > 0 ? 1 : 0);
            return used > 1 ? 'Split' : (t > 0 ? 'Transfer / POS' : (cr > 0 ? 'Credit' : 'Cash'));
        }

        r[0].forEach(function (ch) {
            var tx = ch.val();
            if (!tx || (tx.branchId || 'main') !== branch) return;
            seen[ch.key] = true;
            var ms = tx.date ? new Date(tx.date).getTime() : 0;
            if (!ms || isNaN(ms)) return;
            var total = num(tx.totalAmount);
            if (ms >= a && ms < b) {
                T.sales += total; T.baskets++;
                var pb = tx.paymentBreakdown;
                var cash = pb ? num(pb.cash) : total, tr = pb ? num(pb.transfer) : 0, cr = pb ? num(pb.credit) : 0;
                T.cash += cash; T.transfer += tr; T.credit += cr;
                var hr = new Date(ms).getHours();
                T.hours[hr].s += total; T.hours[hr].c++;
                var who = cleanName(tx.staff || tx.soldBy);
                var c = T.cashiers[who] || (T.cashiers[who] = { name: who, n: 0, total: 0, cash: 0, transfer: 0 });
                c.n++; c.total += total; c.cash += cash; c.transfer += tr;
                var list = Array.isArray(tx.items) ? tx.items : (tx.items ? Object.keys(tx.items).map(function (k) { return tx.items[k]; }) : []);
                list.forEach(function (it) {
                    var units = num(it.piecesNeeded !== undefined ? it.piecesNeeded : it.qty);
                    var rec = inv ? (inv.items[it.id] || inv.byName[String(it.name || '').toLowerCase().trim()]) : null;
                    var cost = rec ? rec.cpp * units : 0;
                    if (!rec || !rec.cpp) T.unknown++;
                    T.items += units; T.cogs += cost;
                    var key = it.id || it.name;
                    var o = T.top[key] || (T.top[key] = { name: it.name || 'Item', units: 0, rev: 0 });
                    o.units += units; o.rev += num(it.total);
                    var cat = (rec && rec.cat) || 'Uncategorised';
                    T.dept[cat] = (T.dept[cat] || 0) + num(it.total);
                });
            } else if (ms >= a - DAY && ms <= cutoff) T.ySoFar += total;
            if (ms >= a - DAY) addRecent(tx.txId || ch.key, cleanName(tx.staff || tx.soldBy), ms, total, tx.refundStatus === 'Refunded' ? 'refunded' : (tx.refundStatus === 'Partially Refunded' ? 'partial' : 'paid'), method(tx, total));
        });
        if (r[1]) r[1].forEach(function (ch) {          // newest sales overall, so Recent baskets is never empty on a quiet day
            if (seen[ch.key]) return;
            var tx = ch.val();
            if (!tx || (tx.branchId || 'main') !== branch) return;
            var ms = tx.date ? new Date(tx.date).getTime() : 0;
            if (!ms) return;
            addRecent(tx.txId || ch.key, cleanName(tx.staff || tx.soldBy), ms, num(tx.totalAmount), tx.refundStatus === 'Refunded' ? 'refunded' : (tx.refundStatus === 'Partially Refunded' ? 'partial' : 'paid'), method(tx));
        });
        if (r[2]) r[2].forEach(function (ch) {
            var o = ch.val();
            if (!o || o.status !== 'Pending Verification' || (o.branchId || 'main') !== branch) return;
            T.pendingN++; T.pendingV += num(o.totalAmount);
            var ms = o.date ? new Date(o.date).getTime() : 0;
            addRecent(o.txId || ch.key, cleanName(o.staff || o.soldBy), ms, num(o.totalAmount), 'pending', '');
        });
        if (r[3]) r[3].forEach(function (ch) {
            var x = ch.val();
            if (!x || (x.branchId || 'main') !== branch) return;
            var ms = x.date ? new Date(x.date).getTime() : 0;
            if (ms >= a && ms < b) {
                T.refunds += num(x.totalRefund);
                (Array.isArray(x.items) ? x.items : []).forEach(function (i) { T.costBack += num(i.totalCost); });
            }
        });
        T.recent.sort(function (x, y) { return y.ms - x.ms; });
        T.recent = T.recent.slice(0, 6);
        T.gp = T.sales - T.refunds - (T.cogs - T.costBack);
        T.margin = (T.sales - T.refunds) > 0 ? T.gp / (T.sales - T.refunds) * 100 : 0;
        return T;
    }

    function loadAll(force) {
        if (S.busy || !curStore() || typeof firebase === 'undefined') return Promise.resolve();
        var sid = curStore(), br = curBranch();
        if (S.sid !== sid || S.branch !== br) { S.inv = null; S.today = null; S.sid = sid; S.branch = br; }
        S.busy = true; setBusy(true);
        var needInv = force || !S.inv || Date.now() - S.invAt > INV_REFRESH_MS;
        var base = baseRef(), tx = base.child('transactions');
        var startY = new Date(); startY.setHours(0, 0, 0, 0); startY.setDate(startY.getDate() - 1);
        var soft = function (q) { return q.once('value').catch(function () { return null; }); };
        return withTimeout(Promise.all([
            tx.orderByChild('date').startAt(startY.toISOString()).once('value').catch(function () { return tx.limitToLast(500).once('value'); }),
            soft(tx.orderByChild('date').limitToLast(12)),
            soft(base.child('pendingOrders')),
            soft(base.child('refunds').limitToLast(150)),
            needInv ? soft(base.child('inventory/' + br)) : Promise.resolve(null)
        ]), 30000).then(function (r) {
            if (sid !== curStore() || br !== curBranch() || !el('wdsm-home')) return;
            if (needInv && r[4]) { S.inv = buildInv(r[4]); S.invAt = Date.now(); }
            S.today = buildToday(r); S.at = Date.now(); S.error = '';
            render();
        }).catch(function (e) {
            S.error = (e && (e.code || e.message)) || 'unknown error';
            render();
        }).then(function () { S.busy = false; setBusy(false); });
    }

    // ---------- drawing ----------
    function setBusy(on) {
        var b = el('wdsm-refresh');
        if (!b) return;
        b.disabled = on;
        b.innerHTML = on ? '<span class="wdsm-spin">🔄</span> Refreshing…' : '🔄 Refresh';
    }
    function kpi(l, v, n, color) { return '<div class="wdsm-kpi"><div class="l">' + l + '</div><div class="v"' + (color ? ' style="color:' + color + ';"' : '') + '>' + v + '</div><div class="n">' + (n || '&nbsp;') + '</div></div>'; }
    function hrLabel(h) { return (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? 'a' : 'p'); }
    function hrRange(h) { return hrLabel(h).replace('a', ' AM').replace('p', ' PM'); }

    function hoursPanel(T) {
        var first = 24, last = -1;
        T.hours.forEach(function (x, i) { if (x.c) { if (i < first) first = i; if (i > last) last = i; } });
        var a = Math.min(first < 24 ? first : 8, 7), b = Math.min(23, Math.max(last, 20));
        var max = 1, peak = -1, nowH = new Date().getHours();
        for (var i = 0; i < 24; i++) if (T.hours[i].s > max) { max = T.hours[i].s; peak = i; }
        var cols = '', labs = '';
        for (var h = a; h <= b; h++) {
            var x = T.hours[h], ht = x.s ? Math.max(4, Math.round(x.s / max * 100)) : 2;
            cols += '<div class="wdsm-hcol' + (h === peak ? ' peak' : '') + (h === nowH ? ' now' : '') + '" title="' + esc(hrRange(h) + ': ' + money(x.s) + ' · ' + x.c + ' basket(s)') + '"><i style="height:' + ht + '%;"></i></div>';
            labs += '<span>' + hrLabel(h) + '</span>';
        }
        var note = peak >= 0 ? 'Busiest hour so far: <b>' + hrRange(peak) + '</b> (' + money(T.hours[peak].s) + ', ' + T.hours[peak].c + ' basket' + (T.hours[peak].c === 1 ? '' : 's') + ')' : 'No sales yet today.';
        return '<div class="wdsm-card wdsm-span2"><div class="wdsm-h">Sales by hour (today)<span class="wdsm-sub">' + note + '</span></div><div class="wdsm-hours">' + cols + '</div><div class="wdsm-hlab">' + labs + '</div></div>';
    }

    function mixPanel(T) {
        var tot = T.cash + T.transfer + T.credit, w = function (v) { return tot ? (v / tot * 100) : 0; };
        var row = function (c, l, v) { return '<div class="wdsm-li"><div class="t"><span><span class="wdsm-dot" style="background:' + c + ';"></span>' + l + '</span><span>' + money(v) + (tot ? ' · ' + pct(w(v)) : '') + '</span></div></div>'; };
        return '<div class="wdsm-card"><div class="wdsm-h">How customers paid</div><div class="wdsm-mix"><i style="width:' + w(T.cash) + '%;background:#14b8a6;"></i><i style="width:' + w(T.transfer) + '%;background:#0284c7;"></i><i style="width:' + w(T.credit) + '%;background:#f59e0b;"></i></div>' +
            row('#14b8a6', 'Cash', T.cash) + row('#0284c7', 'Transfer / POS', T.transfer) + row('#f59e0b', 'On credit', T.credit) + '</div>';
    }

    function topPanel(T) {
        var arr = Object.keys(T.top).map(function (k) { return T.top[k]; }).sort(function (a, b) { return b.units - a.units || b.rev - a.rev; }).slice(0, 8);
        var max = arr.length ? arr[0].units : 1;
        var body = arr.length ? arr.map(function (p) {
            return '<div class="wdsm-li"><div class="t"><span>' + esc(p.name) + '</span><span>' + r2(p.units) + ' sold · ' + money(p.rev) + '</span></div><div class="wdsm-bar"><i style="width:' + Math.round(p.units / max * 100) + '%;"></i></div></div>';
        }).join('') : '<div class="wdsm-sub" style="padding:10px 0;">No items sold yet today.</div>';
        return '<div class="wdsm-card"><div class="wdsm-h">Top-selling items today</div>' + body + '</div>';
    }

    function deptPanel(T) {
        var arr = Object.keys(T.dept).map(function (k) { return { name: k, v: T.dept[k] }; }).sort(function (a, b) { return b.v - a.v; });
        var tot = arr.reduce(function (s, x) { return s + x.v; }, 0), max = arr.length ? arr[0].v : 1;
        var body = arr.length ? arr.slice(0, 7).map(function (d) {
            return '<div class="wdsm-li"><div class="t"><span>' + esc(d.name) + '</span><span>' + money(d.v) + ' · ' + pct(tot ? d.v / tot * 100 : 0) + '</span></div><div class="wdsm-bar"><i style="width:' + Math.round(d.v / max * 100) + '%;"></i></div></div>';
        }).join('') : '<div class="wdsm-sub" style="padding:10px 0;">No department sales yet today.</div>';
        return '<div class="wdsm-card"><div class="wdsm-h">Sales by department today</div>' + body + '</div>';
    }

    function cashierPanel(T) {
        var arr = Object.keys(T.cashiers).map(function (k) { return T.cashiers[k]; }).sort(function (a, b) { return b.total - a.total; });
        var body = arr.length ? '<div class="wdsm-wrap"><table class="wdsm-t"><thead><tr><th>Cashier</th><th class="n">Baskets</th><th class="n">Sales</th><th class="n">Cash</th><th class="n">Transfer / POS</th></tr></thead><tbody>' +
            arr.map(function (c, i) { return '<tr><td><b>' + (i === 0 ? '🏆 ' : '') + esc(c.name) + '</b></td><td class="n">' + c.n + '</td><td class="n">' + money(c.total) + '</td><td class="n">' + money(c.cash) + '</td><td class="n">' + money(c.transfer) + '</td></tr>'; }).join('') + '</tbody></table></div>'
            : '<div class="wdsm-sub" style="padding:10px 0;">No sales recorded yet today.</div>';
        return '<div class="wdsm-card wdsm-span2"><div class="wdsm-h">Cashier performance today</div>' + body + '<div class="wdsm-sub" style="margin-top:8px;">Use Cash and Transfer / POS to check each cashier\'s money at closing time.</div></div>';
    }

    function recentPanel(T) {
        var when = function (ms) { if (!ms) return ''; var d = new Date(ms), n = new Date(); return d.toDateString() === n.toDateString() ? timeStr(d) : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + timeStr(d); };
        var body = T.recent.length ? T.recent.map(function (x) {
            var st = x.status === 'pending' ? '<span class="wdsm-pill" style="background:#fef3c7;color:#b45309;">Waiting</span>' : (x.status === 'paid' ? '<span class="wdsm-pill" style="background:#dcfce7;color:#166534;">Paid</span>' : '<span class="wdsm-pill" style="background:#fee2e2;color:#991b1b;">Refund</span>');
            return '<div class="wdsm-li"><div class="t"><span>' + esc(x.id) + '</span><span>' + money(x.amount) + '</span></div><div class="wdsm-sub">' + esc(x.staff) + ' · ' + esc(when(x.ms)) + (x.method ? ' · ' + esc(x.method) : '') + ' ' + st + '</div></div>';
        }).join('') : '<div class="wdsm-sub" style="padding:10px 0;">No sales yet.</div>';
        return '<div class="wdsm-card"><div class="wdsm-h">Recent baskets<button type="button" class="wdsm-link" data-wdsm="allsales">View all</button></div>' + body + '</div>';
    }

    function stockPanel() {
        var I = S.inv;
        if (!I) return '<div class="wdsm-card"><div class="wdsm-h">Stock health</div><div class="wdsm-sub">Stock information is not available right now. Tap Refresh.</div></div>';
        var tile = function (l, v, color, act) { return '<div class="wdsm-tile" data-wdsm="' + act + '"><div class="l">' + l + '</div><div class="v" style="color:' + color + ';">' + v + '</div></div>'; };
        return '<div class="wdsm-card"><div class="wdsm-h">Stock health<span class="wdsm-sub">' + I.n.toLocaleString() + ' products on this branch</span></div><div class="wdsm-tiles">' +
            tile('Out of stock', I.out, I.out ? '#b91c1c' : '#166534', 'low') + tile('Running low', I.low, I.low ? '#b45309' : '#166534', 'low') +
            tile('Expiring in 30 days', I.expiring, I.expiring ? '#b45309' : '#166534', 'expiry') + tile('Expired', I.expired, I.expired ? '#b91c1c' : '#166534', 'expiry') +
            '<div class="wdsm-tile" style="cursor:default;"><div class="l">Stock value (at cost)</div><div class="v" style="font-size:20px;">' + money(I.value) + '</div></div></div></div>';
    }

    function render() {
        var root = el('wdsm-home');
        if (!root) return;
        var T = S.today, isAdmin = curRole().toLowerCase() === 'admin', isMgr = curRole().toLowerCase() === 'manager';
        var greet = (function (h) { return h < 12 ? 'Good morning' : (h < 17 ? 'Good afternoon' : 'Good evening'); })(new Date().getHours());
        var title = (el('dashboard-store-title') || {}).textContent || '';
        var head = '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">' +
            '<div><div class="wdsm-sub">' + greet + ' · ' + esc(new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })) + '</div>' +
            '<div style="font-size:24px;font-weight:900;color:#0f172a;line-height:1.2;">' + esc(title) + '</div>' +
            '<div style="margin-top:6px;"><span style="font-size:11px;font-weight:bold;color:#166534;background:#dcfce7;border:1px solid #86efac;padding:3px 10px;border-radius:8px;">🛒 Supermarket · ' + esc(branchLabel(curBranch())) + ' branch</span></div></div>' +
            '<div style="text-align:right;"><button type="button" class="wdsm-btn" id="wdsm-refresh">🔄 Refresh</button><div class="wdsm-sub" style="margin-top:4px;color:' + (S.error ? '#b91c1c' : '#64748b') + ';">' +
            (S.error ? 'Could not refresh (' + esc(S.error) + ')' : (S.at ? 'Updated ' + timeStr(new Date(S.at)) : '')) + '</div></div></div>';
        if (!T) { root.innerHTML = head + '<div class="wdsm-card" style="margin-top:14px;"><span class="wdsm-spin">⏳</span> Loading today\'s numbers…</div>'; bind(); setBusy(S.busy); return; }

        var vs = '';
        if (T.ySoFar > 0) { var p = Math.round((T.sales - T.ySoFar) / T.ySoFar * 100); vs = '<b style="color:' + (p >= 0 ? '#166534' : '#b91c1c') + ';">' + (p >= 0 ? '▲ ' : '▼ ') + Math.abs(p) + '%</b> vs this time yesterday'; }
        else vs = T.sales > 0 ? 'No sales this time yesterday' : 'No sales yet today';
        var cards = kpi("Today's sales", money(T.sales), vs + (T.refunds ? ' · refunds ' + money(T.refunds) : '')) +
            kpi('Baskets', String(T.baskets), 'Average basket ' + money(T.baskets ? T.sales / T.baskets : 0)) +
            kpi('Items sold', r2(T.items).toLocaleString(), T.baskets ? 'About ' + (Math.round(T.items / T.baskets * 10) / 10) + ' items per basket' : '&nbsp;') +
            kpi('Waiting for payment', String(T.pendingN), T.pendingN ? money(T.pendingV) + ' at the accountant' : 'Nothing in the queue', T.pendingN ? '#b45309' : '');
        if (isAdmin) cards += kpi('Gross profit today', S.inv ? money(T.gp) : '—', S.inv ? 'Margin ' + pct(T.margin) + (T.unknown ? ' · ' + T.unknown + ' item(s) without cost' : '') : 'Needs stock data', T.gp < 0 ? '#b91c1c' : '#166534');
        else cards += kpi('Refunds today', money(T.refunds), T.refunds ? 'Money returned to customers' : 'No refunds');

        var I = S.inv, alertBar = '';
        if (I && (I.out > 0 || I.expired > 0)) {
            alertBar = '<div class="wdsm-alert" data-wdsm="low">⚠️ ' + (I.out ? I.out + ' item' + (I.out === 1 ? '' : 's') + ' out of stock' : '') + (I.out && I.expired ? ' · ' : '') + (I.expired ? I.expired + ' expired item' + (I.expired === 1 ? '' : 's') + ' still on the shelf' : '') + '<span class="wdsm-link" style="margin-left:auto;">View →</span></div>';
        }
        var foot = '<div class="wdsm-sub" style="margin-top:6px;">Figures are for the ' + esc(branchLabel(curBranch())) + ' branch, based on each product\'s cost price and selling price.' +
            ((isAdmin || isMgr) && typeof switchView === 'function' ? ' <button type="button" class="wdsm-link" data-wdsm="health">See the full Business Health report →</button>' : '') + '</div>';

        root.innerHTML = head + alertBar + '<div class="wdsm-kpis">' + cards + '</div>' +
            '<div class="wdsm-row">' + hoursPanel(T) + mixPanel(T) + '</div>' +
            '<div class="wdsm-row"><div class="wdsm-card" style="grid-column:span 1;padding:0;border:none;box-shadow:none;background:none;">' + topPanel(T) + '</div>' +
            '<div class="wdsm-card" style="grid-column:span 1;padding:0;border:none;box-shadow:none;background:none;">' + deptPanel(T) + '</div>' +
            '<div class="wdsm-card" style="grid-column:span 1;padding:0;border:none;box-shadow:none;background:none;">' + recentPanel(T) + '</div></div>' +
            '<div class="wdsm-row">' + cashierPanel(T) + '<div class="wdsm-card" style="padding:0;border:none;box-shadow:none;background:none;">' + stockPanel() + '</div></div>' + foot;
        bind(); setBusy(S.busy);
    }

    function bind() {
        var root = el('wdsm-home');
        if (!root || root.getAttribute('data-bound')) return;
        root.setAttribute('data-bound', '1');
        root.addEventListener('click', function (e) {
            var t = e.target.closest ? e.target.closest('#wdsm-refresh,[data-wdsm]') : null;
            if (!t) return;
            if (t.id === 'wdsm-refresh') { loadAll(true); return; }
            var a = t.getAttribute('data-wdsm');
            if (a === 'low' || a === 'expiry') { if (typeof window.wdOpenStockAlerts === 'function') window.wdOpenStockAlerts(a); else switchView('inventory-view'); }
            else if (a === 'allsales') switchView('reports-view');
            else if (a === 'health') switchView('business-health-view');
        });
    }

    function mountDashboard(ws) {
        ensureStyle();
        var home = document.createElement('div');
        home.id = 'wdsm-home';
        ws.appendChild(home);
        // fallback for browsers without :has(): hide the general dashboard pieces directly
        Array.prototype.forEach.call(ws.children, function (c) { if (c !== home) c.style.display = 'none'; });
        render();
        loadAll(false);
        if (!S.timer && AUTO_REFRESH_SECONDS) {
            S.timer = setInterval(function () {
                if (!el('wdsm-home')) { clearInterval(S.timer); S.timer = null; return; }
                if (!document.hidden) loadAll(false);
            }, AUTO_REFRESH_SECONDS * 1000);
        }
    }

    // ---------- one-selling-price simplification ----------
    var tagged = false;
    function tagStatic() {
        if (tagged) return;
        var w = el('inv-wholesale-price');
        if (!w) return;                                    // product window not on the page yet
        tagged = true;
        var g = w.closest('.form-group'); if (g) { g.classList.add('wdsm-hide'); if (g.parentElement) g.parentElement.classList.add('wdsm-one-col'); }
        var pcs = el('sell-in-pieces-block'); if (pcs) pcs.classList.add('wdsm-hide');
        var bu = el('inv-base-unit-name'); if (bu && bu.parentElement) bu.parentElement.classList.add('wdsm-hide');
    }
    function fixProductForm() {
        setText('inv-cost-price-label', 'Cost price (₦)');
        setText('inv-retail-price-label', 'Selling price (₦)');
        setText('inv-stock-label', 'Stock quantity');
        setText('inv-low-stock-threshold-label', 'Low stock alert level (optional, default 5)');
        ['inv-base-unit-name', 'inv-bulk-unit-name'].forEach(function (id) { var e = el(id); if (e && !e.value) e.value = 'Item'; });
    }
    function fixInventoryTable(ws) {
        var body = el('inventory-body');
        if (!body || !ws.contains(body)) return;
        var t = body.closest('table');
        if (!t) return;
        if (!t.classList.contains('wdsm-inv')) t.classList.add('wdsm-inv');
        var ths = t.querySelectorAll('thead th');
        if (ths[3] && ths[3].textContent !== 'Selling Price') ths[3].textContent = 'Selling Price';
    }
    function fixPosLabels() {
        setText('pos-qty-label', 'Quantity');
        setText('pos-price-label', 'Selling price (₦)');
        var u = el('pos-unit-info'); if (u && u.textContent) u.textContent = '';
    }
    function cleanPosOptions() {
        var sel = el('pos-product-select');
        if (!sel) return;
        Array.prototype.forEach.call(sel.options, function (o) {
            var t = o.textContent, n = t.replace(/\s*\[1 [^\]]*\]/, '').replace(/ - Retail: (₦[\d,.]+) \| Wholesale: ₦[\d,.]+/, ' · $1');
            if (n !== t) o.textContent = n;
        });
    }
    function cleanCart() {
        Array.prototype.forEach.call(document.querySelectorAll('#cart-body td small'), function (s) { if (/Retail|Wholesale/.test(s.textContent)) s.textContent = ''; });
    }
    function fixPos(ws) {
        var sel = el('pos-product-select');
        if (!sel || !ws.contains(sel)) return;
        ['btn-type-retail', 'btn-type-wholesale', 'btn-unit-pack', 'btn-unit-piece'].forEach(function (id) { var b = el(id); if (b) b.classList.add('wdsm-hide'); });
        Array.prototype.forEach.call(ws.querySelectorAll('span'), function (s) { if (/^(Customer Tier:|Sell By:)$/.test(s.textContent.trim())) s.classList.add('wdsm-hide'); });
        var changed = false;
        try {
            if (typeof currentCustomerType !== 'undefined' && currentCustomerType !== 'Retail') { currentCustomerType = 'Retail'; changed = true; }
            if (typeof currentSaleUnit !== 'undefined' && currentSaleUnit !== 'Pack') { currentSaleUnit = 'Pack'; changed = true; }
        } catch (e) {}
        if (changed && typeof onPosProductChange === 'function') { try { onPosProductChange(); } catch (e) {} }
        fixPosLabels(); cleanPosOptions(); cleanCart();
    }
    function addDepartments() {
        var dl = el('inv-category-datalist');
        if (!dl) return;
        var have = {};
        Array.prototype.forEach.call(dl.options, function (o) { have[o.value.toLowerCase()] = true; });
        DEPTS.forEach(function (d) { if (!have[d.toLowerCase()]) { var o = document.createElement('option'); o.value = d; dl.appendChild(o); } });
    }

    // Wrap the app's own functions so the simplified wording survives every redraw (only acts for supermarkets)
    function wrap(name, after) {
        var o = window[name];
        if (typeof o !== 'function' || o.__wdsm) return;
        var w = function () { var r = o.apply(this, arguments); try { if (isSM()) after(); } catch (e) {} return r; };
        w.__wdsm = true;
        window[name] = w;
    }
    ['toggleSoldByWeightMode', 'toggleStockInputMode', 'resetInventoryForm', 'editProduct', 'openAddProductModal'].forEach(function (n) { wrap(n, fixProductForm); });
    ['onPosProductChange', 'applySaleUnitUI'].forEach(function (n) { wrap(n, fixPosLabels); });
    wrap('filterPosInventory', cleanPosOptions);
    wrap('renderCart', cleanCart);
    wrap('updateCategoryDatalist', addDepartments);

    // ---------- run ----------
    function check() {
        if (!curStore()) { document.body.classList.remove('wdsm'); return; }
        loadType().then(function () {
            var on = isSM();
            if (document.body.classList.contains('wdsm') !== on) document.body.classList.toggle('wdsm', on);
            if (!on) return;
            ensureStyle(); tagStatic(); fixProductForm(); addDepartments();
            var ws = el('workspace-content');
            if (!ws) return;
            fixInventoryTable(ws); fixPos(ws);
            var general = el('dash-today-sales');
            if (general && ws.contains(general) && !el('wdsm-home')) mountDashboard(ws);
        });
    }
    var timer = null;
    function schedule() { if (timer) return; timer = setTimeout(function () { timer = null; try { check(); } catch (e) { console.warn('[supermarket]', e); } }, 60); }
    function start() {
        var ws = el('workspace-content');
        if (!ws) return false;
        new MutationObserver(schedule).observe(ws, { childList: true, subtree: true });
        schedule();
        return true;
    }
    if (!start()) document.addEventListener('DOMContentLoaded', start);
    // The sidebar is re-applied after every login, which is a good moment to re-check the store type
    var origAdj = window.adjustSidebarForRole;
    if (typeof origAdj === 'function' && !origAdj.__wdsm) {
        var wa = function () { var r = origAdj.apply(this, arguments); schedule(); return r; };
        wa.__wdsm = true;
        window.adjustSidebarForRole = wa;
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden && el('wdsm-home') && Date.now() - S.at > 60000) loadAll(false); });

    console.log('Wise Decision supermarket-patch.js v1 loaded');
})();
