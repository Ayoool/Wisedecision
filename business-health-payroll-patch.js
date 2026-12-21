// ==================== BUSINESS HEALTH + PAYROLL PATCH v1 ====================
// Load LAST in app.html (after stock-alerts-patch.js / dashboard-home-patch.js), with defer.
//
// 1) BUSINESS HEALTH  (its own sidebar button and page, right after Reports)
//    - the Reports button and the Reports page are NOT touched: every existing report, date filter, branch filter,
//      Day Summary, transaction search and transaction history stays exactly where it was
//    - Business Health has its own date and branch filters and shows: score out of 100, profit & loss
//      (day / month / year), collections, cost of goods sold, operating + payroll expenses, margins,
//      fast / slow movers, low stock, expired goods, inventory valuation, staff performance, customer analytics,
//      cash flow, growth comparisons and recommendations
//    - Admin and Manager only
//
// 2) PAYROLL  (new sidebar button "PAYROLL", placed immediately before Settings; Admin and Manager only)
//    - employees (salary, allowances, recurring deductions), bonuses, deductions, overtime, salary advances
//    - monthly payroll run -> marked as paid -> payment history -> downloadable / printable payslips, CSV register
//
// DATA USED (nothing is replaced or renamed):
//    stores/<id>/transactions, refunds, expenses, supplies, inventory/<branch>, customers (already in memory)
//    NEW nodes only:  stores/<id>/payroll/{employees, adjustments, advances, runs, audit}
//    A paid payroll run adds ONE expense per branch (category "Staff Salary / Wages") to the existing
//    expenses list, so the existing Profit & Loss, Expenses page and dashboard profit include payroll
//    automatically. Business Health treats that category as "Payroll" and every other category as
//    "Operating expenses", so nothing is counted twice.

(function () {
    'use strict';
    if (window.__wdBHP) return;
    window.__wdBHP = true;

    var SALARY_CAT = 'Staff Salary / Wages';
    var PAYROLL_ROLES = ['admin', 'manager'];        // full and equal access
    var DAY = 86400000;

    // ---------- small helpers ----------
    function el(id) { return document.getElementById(id); }
    function esc(s) {
        if (typeof escapeHtml === 'function') return escapeHtml(s);
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
    function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
    function money(n) { var v = r2(n); return (v < 0 ? '-' : '') + '₦' + Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 2 }); }
    function pctTxt(n) { return (Math.round((Number(n) || 0) * 10) / 10) + '%'; }
    function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
    function pad2(n) { return String(n).padStart(2, '0'); }
    function listOf(v) { if (!v) return []; return Array.isArray(v) ? v.filter(Boolean) : Object.keys(v).map(function (k) { return v[k]; }).filter(Boolean); }
    function curRole() { return typeof currentUserRole !== 'undefined' ? String(currentUserRole || '') : ''; }
    function curStore() { return typeof currentStoreId !== 'undefined' ? currentStoreId : null; }
    function canPayroll() { return PAYROLL_ROLES.indexOf(curRole().toLowerCase()) !== -1; }
    function baseRef() { return firebase.database().ref('stores/' + curStore()); }
    function whoAmI() { var e = el('user-role-label'); return (e && e.textContent) || curRole() || 'Staff'; }
    function withTimeout(p, ms) {
        return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]);
    }
    function monthKeyOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
    function monthLabel(key) { var p = String(key).split('-'); return new Date(+p[0], +p[1] - 1, 1).toLocaleDateString([], { month: 'long', year: 'numeric' }); }
    function fmtDate(ms) { return ms ? new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '—'; }
    function cleanName(s) { return String(s || 'Staff').replace(/\s*\(.*\)\s*$/, '').trim() || 'Staff'; }
    function branchName(id) { return typeof branchNameOf === 'function' ? branchNameOf(id) : id; }
    function timeStr(d) { return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }

    // ---------- shared styles ----------
    function ensureStyle() {
        if (el('wdx-style')) return;
        var st = document.createElement('style');
        st.id = 'wdx-style';
        st.textContent =
            '.wdx-card{background:#fff;border:1px solid #eef2f7;border-radius:14px;box-shadow:0 6px 18px rgba(15,23,42,.06);padding:14px;margin-bottom:12px;}' +
            '.wdx-h{font-size:15px;font-weight:800;margin:0 0 8px;color:#0f172a;}' +
            '.wdx-sub{font-size:12px;color:#64748b;}' +
            '.wdx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:12px;}' +
            '.wdx-kpi{background:#fff;border:1px solid #eef2f7;border-radius:14px;box-shadow:0 6px 18px rgba(15,23,42,.06);padding:12px 14px;}' +
            '.wdx-kpi .l{font-size:12px;font-weight:700;color:#64748b;}' +
            '.wdx-kpi .v{font-size:20px;font-weight:800;margin-top:3px;color:#0f172a;}' +
            '.wdx-kpi .n{font-size:12px;margin-top:2px;color:#64748b;}' +
            '.wdx-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;margin:0;padding:8px 14px;font-size:13px;font-weight:700;color:#0f172a;background:#fff;border:1px solid #e2e8f0;border-radius:10px;cursor:pointer;width:auto;}' +
            '.wdx-btn:hover{background:#f8fafc;}' +
            '.wdx-btn:disabled{opacity:.6;cursor:default;}' +
            '.wdx-btn.primary{background:linear-gradient(135deg,#14b8a6 0%,#0284c7 100%);color:#fff;border:none;}' +
            '.wdx-btn.danger{background:#fef2f2;color:#991b1b;border-color:#fecaca;}' +
            '.wdx-btn.small{padding:5px 10px;font-size:12px;}' +
            '.wdx-tabs{display:flex;gap:6px;overflow-x:auto;margin:0 0 12px;padding-bottom:2px;-webkit-overflow-scrolling:touch;}' +
            '.wdx-tab{flex:none;padding:9px 14px;border:none;border-radius:10px;background:#e2e8f0;color:#334155;font-weight:700;font-size:13px;cursor:pointer;width:auto;margin:0;}' +
            '.wdx-tab.active{background:linear-gradient(135deg,#14b8a6 0%,#0284c7 100%);color:#fff;}' +
            '.wdx-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;}' +
            'table.wdx-tbl{width:100%;border-collapse:collapse;font-size:13px;}' +
            '.wdx-tbl th{text-align:left;padding:8px 10px;background:#f8fafc;color:#475569;font-size:12px;white-space:nowrap;border:none;}' +
            '.wdx-tbl td{padding:8px 10px;border:none;border-top:1px solid #eef2f7;white-space:nowrap;color:#0f172a;}' +
            '.wdx-tbl .num{text-align:right;}' +
            '.wdx-tbl tr.total td{font-weight:800;background:#f8fafc;}' +
            '.wdx-tbl tr.sec td{background:#f1f5f9;font-weight:800;font-size:12px;color:#475569;text-transform:uppercase;letter-spacing:.4px;}' +
            '.wdx-pill{display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:800;white-space:nowrap;}' +
            '.wdx-input{width:100%;padding:9px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px;box-sizing:border-box;background:#fff;color:#0f172a;}' +
            '.wdx-lab{display:block;font-size:12px;font-weight:700;color:#475569;margin:10px 0 4px;}' +
            '.wdx-bar{height:10px;background:#e2e8f0;border-radius:6px;overflow:hidden;}' +
            '.wdx-bar>i{display:block;height:100%;border-radius:6px;}' +
            '.wdx-row{display:flex;gap:10px;flex-wrap:wrap;}' +
            '.wdx-row>*{flex:1;min-width:140px;}' +
            '.wdx-rec{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-top:1px solid #eef2f7;font-size:14px;color:#0f172a;}' +
            '.wdx-rec:first-of-type{border-top:none;}' +
            '.wdx-modal{position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,.65);display:flex;justify-content:center;align-items:center;z-index:1300;padding:14px;box-sizing:border-box;}' +
            '.wdx-modal>div{background:#fff;color:#0f172a;border-radius:14px;width:100%;max-width:640px;max-height:92vh;overflow-y:auto;padding:18px;box-sizing:border-box;box-shadow:0 20px 45px rgba(15,23,42,.25);}' +
            '@keyframes wdx-spin{to{transform:rotate(360deg);}}' +
            '.wdx-spin{display:inline-block;animation:wdx-spin .9s linear infinite;}' +
            '@media (max-width:600px){.wdx-kpi .v{font-size:18px;}.wdx-card{padding:12px;}}';
        document.head.appendChild(st);
    }

    // ---------- sidebar: add Business Health (after Reports) and PAYROLL (before Settings) ----------
    function verticalMode() { return /\bwdv-/.test(document.body.className || ''); }

    // Other patches also arrange the sidebar. To avoid a tug-of-war with them (buttons jumping back and forth):
    //   - a button is only moved when it is really in the wrong place (not "exactly adjacent")
    //   - if the buttons keep being moved back, this patch stops moving them for a minute
    var moveLog = [], frozenUntil = 0;
    function isBefore(a, b) { return !!(a.parentNode && a.parentNode === b.parentNode && (a.compareDocumentPosition(b) & 4)); }   // b comes after a
    function safeMove(fn) {
        var now = Date.now();
        if (now < frozenUntil) return;
        moveLog = moveLog.filter(function (t) { return now - t < 3000; });
        if (moveLog.length >= 3) { frozenUntil = now + 60000; console.warn('[business-health-payroll] sidebar order keeps changing; leaving the buttons where they are'); return; }
        moveLog.push(now);
        fn();
    }

    function decorateSidebar(roleName) {
        var side = document.querySelector('.sidebar');
        if (!side) return;
        var r = String(roleName || curRole()).toLowerCase();
        var show = PAYROLL_ROLES.indexOf(r) !== -1;
        var want = show ? 'block' : 'none';

        // Reports keeps its own name and page
        document.querySelectorAll('button[onclick*="reports-view"]').forEach(function (b) {
            if (/^\s*(?:📈\s*)?Business Health\s*$/i.test(b.textContent)) b.textContent = '📈 Reports';
        });
        var settings = side.querySelector('button[onclick*="settings-view"]');
        var logoutBtn = side.querySelector('button[onclick*="logout"]');

        // BUSINESS HEALTH: after Reports
        var hb = el('wdbh-sidebar-btn');
        if (!hb) {
            hb = document.createElement('button');
            hb.id = 'wdbh-sidebar-btn';
            hb.className = 'menu-btn btn-rep';
            hb.setAttribute('onclick', "switchView('business-health-view')");
            hb.textContent = '💚 Business Health';
        }
        var rep = side.querySelector('button[onclick*="reports-view"]');
        if (rep) {
            if (!isBefore(rep, hb)) safeMove(function () { rep.parentNode.insertBefore(hb, rep.nextSibling); });
        } else if (!hb.parentNode) {
            var anchor = settings || logoutBtn;
            if (anchor) anchor.parentNode.insertBefore(hb, anchor); else side.appendChild(hb);
        }
        if (hb.style.display !== want) hb.style.display = want;

        // PAYROLL: before Settings
        var btn = el('wdpy-sidebar-btn');
        if (!btn) {
            btn = document.createElement('button');
            btn.id = 'wdpy-sidebar-btn';
            btn.className = 'menu-btn btn-staff';
            btn.setAttribute('onclick', "switchView('payroll-view')");
            btn.textContent = '💰 PAYROLL';
        }
        if (settings) {
            if (!isBefore(btn, settings)) safeMove(function () { settings.parentNode.insertBefore(btn, settings); });
        } else if (!btn.parentNode) {
            if (logoutBtn) side.insertBefore(btn, logoutBtn); else side.appendChild(btn);
        }
        if (btn.style.display !== want) btn.style.display = want;
    }

    var origAdj = window.adjustSidebarForRole;
    if (typeof origAdj === 'function' && !origAdj.__wdbhp) {
        var wAdj = function (r) {
            var res = origAdj.apply(this, arguments);
            try { decorateSidebar(r); } catch (e) { console.warn('[bhp] sidebar', e); }
            return res;
        };
        wAdj.__wdbhp = true;
        window.adjustSidebarForRole = wAdj;
    }

    // ---------- navigation: the PAYROLL screen ----------
    var origSwitch = window.switchView;
    if (typeof origSwitch === 'function' && !origSwitch.__wdbhp) {
        var wSwitch = function (viewId) {
            if (viewId === 'business-health-view') {
                if (!canPayroll()) { alert('Access Restricted: only the Admin and Manager can open Business Health.'); return; }
                try { openBusinessHealthScreen(); } catch (e) { console.warn('[business-health]', e); alert('Could not open Business Health: ' + (e && e.message)); }
                return;
            }
            if (viewId === 'payroll-view') {
                if (!canPayroll()) {
                    alert('Access Restricted: only the Admin and Manager can open Payroll.');
                    return;
                }
                try { openPayrollScreen(); } catch (e) { console.warn('[payroll]', e); alert('Could not open Payroll: ' + (e && e.message)); }
                return;
            }
            return origSwitch.apply(this, arguments);
        };
        wSwitch.__wdbhp = true;
        window.switchView = wSwitch;
    }

    function openPayrollScreen() {
        var ws = el('workspace-content');
        if (!ws) return;
        document.querySelectorAll('.view-section').forEach(function (x) { x.classList.remove('active'); });
        var w = el('dashboard-main-wrapper');
        if (w) { w.classList.add('active'); w.style.display = 'block'; }
        ensureStyle();
        ws.innerHTML = '<div id="wdpy-root"></div>';
        pyInit();
    }

    // ---------- modal helper (used by Payroll) ----------
    function openModal(html) {
        closeModal();
        var m = document.createElement('div');
        m.id = 'wdx-modal';
        m.className = 'wdx-modal';
        m.innerHTML = '<div>' + html + '</div>';
        document.body.appendChild(m);
        return m;
    }
    function closeModal() { var m = el('wdx-modal'); if (m) m.remove(); }

    // =====================================================================
    // BUSINESS HEALTH
    // =====================================================================
    var BH = { data: null, loading: false, error: '', at: 0, sid: null, tab: 'overview', staffP: 'month' };

    function inBr(br, bf) { return bf === 'all' || br === bf; }
    function bhBranch() { var s = el('wdbh-branch'); return (s && s.value) ? s.value : 'all'; }
    function bhRefDate() {
        var v = (el('wdbh-date') || {}).value;
        if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) { var p = v.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
        var n = new Date();
        return new Date(n.getFullYear(), n.getMonth(), n.getDate());
    }

    // ---------- load ----------
    function bhLoad(force) {
        if (BH.loading) return Promise.resolve();
        if (!curStore() || typeof firebase === 'undefined') return Promise.resolve();
        if (!force && BH.data && BH.sid === curStore() && Date.now() - BH.at < 5 * 60000) { bhRender(); return Promise.resolve(); }
        BH.loading = true; BH.error = '';
        bhRender();
        var sid = curStore(), base = baseRef();
        var start = new Date(new Date().getFullYear() - 1, 0, 1).toISOString();
        var txQ = base.child('transactions').orderByChild('date').startAt(start).once('value')
            .catch(function () { return base.child('transactions').limitToLast(3000).once('value'); });
        var soft = function (p) { return base.child(p).once('value').catch(function () { return null; }); };
        return withTimeout(Promise.all([txQ, soft('refunds'), soft('expenses'), soft('supplies'), soft('inventory'), soft('payroll/advances'), soft('payroll/runs')]), 45000)
            .then(function (r) {
                if (sid !== curStore()) return;
                BH.data = bhBuild(r); BH.at = Date.now(); BH.sid = sid;
            })
            .catch(function (e) { BH.error = (e && (e.code || e.message)) || 'unknown error'; })
            .then(function () { BH.loading = false; bhRender(); });
    }

    // Turns the raw database results into small plain records.
    function bhBuild(r) {
        var items = [], costKey = {}, costName = {};
        if (r[4]) r[4].forEach(function (bs) {
            var bid = bs.key;
            bs.forEach(function (ps) {
                var it = ps.val();
                if (!it || typeof it !== 'object') return;
                var upp = num(it.unitsPerPack) || 1;
                var cpp = num(it.costPrice) / upp;
                var nm = it.name || it.productName || 'Unnamed Item';
                var lk = nm.toLowerCase().trim();
                costKey[bid + '_' + ps.key] = cpp;
                costName[lk] = cpp;
                var ppp = 0;
                try { if (typeof getPiecePrice === 'function') ppp = num(getPiecePrice(it, 'Retail')); } catch (e) {}
                if (!ppp) ppp = num(it.price || it.retailPrice) / upp;
                var thr = (it.lowStockThreshold !== null && it.lowStockThreshold !== undefined && !isNaN(Number(it.lowStockThreshold))) ? Number(it.lowStockThreshold) : 5;
                var ex = it.expiry || it.expiryDate, exMs = 0;
                if (ex) { var d = new Date(ex); if (!isNaN(d.getTime())) exMs = d.getTime(); }
                items.push({ br: bid, id: ps.key, name: nm, key: lk, category: it.category || '', stock: num(it.stock !== undefined ? it.stock : it.stockQty), cpp: cpp, ppp: ppp, thr: thr, exp: exMs });
            });
        });

        var txs = [], unknownLines = 0;
        r[0].forEach(function (ch) {
            var t = ch.val();
            if (!t) return;
            var d = t.date ? new Date(t.date) : null;
            var ms = d && !isNaN(d.getTime()) ? d.getTime() : 0;
            if (!ms) return;
            var br = t.branchId || 'main';
            var total = num(t.totalAmount), pb = t.paymentBreakdown;
            var cash = pb ? num(pb.cash) : total, tr = pb ? num(pb.transfer) : 0, cr = pb ? num(pb.credit) : 0;
            var cogs = 0, its = [];
            listOf(t.items).forEach(function (it) {
                var pieces = num(it.piecesNeeded !== undefined ? it.piecesNeeded : it.qty);
                var cpp = costKey[br + '_' + it.id];
                if (cpp === undefined) cpp = costName[String(it.name || '').toLowerCase().trim()];
                if (!cpp) { unknownLines++; cpp = 0; }
                var c = cpp * pieces;
                cogs += c;
                its.push({ id: it.id, name: it.name || 'Item', pieces: pieces, total: num(it.total), cost: c });
            });
            txs.push({ key: ch.key, id: t.txId || ch.key, ms: ms, br: br, total: total, cash: cash, transfer: tr, credit: cr, cogs: cogs,
                staff: cleanName(t.staff || t.soldBy), custId: t.customerId || '', custName: t.customerName || '', refunded: num(t.refundedAmount), items: its });
        });

        var refunds = [];
        if (r[1]) r[1].forEach(function (ch) {
            var x = ch.val(); if (!x) return;
            var ms = new Date(x.date).getTime(); if (isNaN(ms)) return;
            var cb = 0; listOf(x.items).forEach(function (i) { cb += num(i.totalCost); });
            refunds.push({ ms: ms, br: x.branchId || 'main', total: num(x.totalRefund), method: x.method || '', costBack: cb });
        });
        var expenses = [];
        if (r[2]) r[2].forEach(function (ch) {
            var x = ch.val(); if (!x) return;
            var ms = new Date(x.date).getTime(); if (isNaN(ms)) return;
            expenses.push({ ms: ms, br: x.branchId || 'main', amount: num(x.amount), cat: x.category || '' });
        });
        var supplies = [];
        if (r[3]) r[3].forEach(function (ch) {
            var x = ch.val(); if (!x) return;
            var ms = new Date(x.date).getTime(); if (isNaN(ms)) return;
            supplies.push({ ms: ms, br: x.branchId || 'main', total: num(x.totalCost) });
        });
        var adv = [];
        if (r[5]) r[5].forEach(function (ch) { var a = ch.val(); if (!a) return; var ms = new Date(a.date).getTime(); if (!isNaN(ms)) adv.push({ ms: ms, amount: num(a.amount) }); });
        var runs = [];
        if (r[6]) r[6].forEach(function (ch) {
            var x = ch.val(); if (!x || x.status !== 'paid') return;
            var rep = 0; if (x.lines) Object.keys(x.lines).forEach(function (k) { rep += num(x.lines[k].advanceRepay); });
            runs.push({ ms: x.paidAt ? new Date(x.paidAt).getTime() : 0, advRepay: rep });
        });
        return { items: items, txs: txs, refunds: refunds, expenses: expenses, supplies: supplies, adv: adv, runs: runs, unknownLines: unknownLines };
    }

    // ---------- calculations ----------
    // Money rules (same as the app's own Profit & Loss, so the numbers agree):
    //   gross sales  = sale totals by SALE date
    //   refunds      = refund records by REFUND date (sale totals are never reduced, so nothing is subtracted twice)
    //   COGS         = (product cost x pieces sold) minus the cost of goods returned by refunds
    //   expenses     = expense records by date; category "Staff Salary / Wages" is Payroll, all others are Operating
    function stats(D, a, b, bf) {
        var s = { gross: 0, refunds: 0, cogs: 0, costBack: 0, opex: 0, payroll: 0, cash: 0, transfer: 0, credit: 0, count: 0 };
        D.txs.forEach(function (t) {
            if (t.ms >= a && t.ms < b && inBr(t.br, bf)) { s.gross += t.total; s.cogs += t.cogs; s.cash += t.cash; s.transfer += t.transfer; s.credit += t.credit; s.count++; }
        });
        D.refunds.forEach(function (x) { if (x.ms >= a && x.ms < b && inBr(x.br, bf)) { s.refunds += x.total; s.costBack += x.costBack; } });
        D.expenses.forEach(function (x) {
            if (x.ms >= a && x.ms < b && inBr(x.br, bf)) { if (x.cat === SALARY_CAT) s.payroll += x.amount; else s.opex += x.amount; }
        });
        s.net = s.gross - s.refunds;
        s.cogsNet = s.cogs - s.costBack;
        s.gp = s.net - s.cogsNet;
        s.np = s.gp - s.opex - s.payroll;
        s.gm = s.net > 0 ? s.gp / s.net * 100 : 0;
        s.nm = s.net > 0 ? s.np / s.net * 100 : 0;
        return s;
    }

    function invMetrics(D, bf, now) {
        var m = { n: 0, cost: 0, retail: 0, low: [], out: 0, expired: [], expiring: [], expiredVal: 0, expiringVal: 0 };
        D.items.forEach(function (it) {
            if (!inBr(it.br, bf)) return;
            m.n++;
            var cv = Math.max(0, it.stock) * it.cpp, rv = Math.max(0, it.stock) * it.ppp;
            m.cost += cv; m.retail += rv;
            if (it.stock <= it.thr) { m.low.push(it); if (it.stock <= 0) m.out++; }
            if (it.exp && it.stock > 0) {
                var days = Math.ceil((it.exp - now) / DAY);
                if (days < 0) { m.expired.push(it); m.expiredVal += cv; }
                else if (days <= 30) { m.expiring.push(it); m.expiringVal += cv; }
            }
        });
        m.low.sort(function (a, b) { return a.stock - b.stock; });
        return m;
    }

    function productMovement(D, bf, now) {
        var since = now - 30 * DAY, map = {};
        D.txs.forEach(function (t) {
            if (t.ms < since || t.ms > now || !inBr(t.br, bf)) return;
            t.items.forEach(function (i) {
                var k = bf === 'all' ? String(i.name).toLowerCase().trim() : t.br + '_' + i.id;
                var o = map[k] || (map[k] = { name: i.name, units: 0, rev: 0, profit: 0 });
                o.units += i.pieces; o.rev += i.total; o.profit += (i.total - i.cost);
            });
        });
        var fast = Object.keys(map).map(function (k) { return map[k]; }).filter(function (o) { return o.units > 0; })
            .sort(function (a, b) { return b.units - a.units; }).slice(0, 5);
        var inv = {};
        D.items.forEach(function (it) {
            if (!inBr(it.br, bf) || it.stock <= 0) return;
            var k = bf === 'all' ? it.key : it.br + '_' + it.id;
            var o = inv[k] || (inv[k] = { name: it.name, category: it.category, stock: 0, value: 0 });
            o.stock += it.stock; o.value += it.stock * it.cpp;
        });
        var slow = [], deadVal = 0, totalVal = 0;
        Object.keys(inv).forEach(function (k) {
            totalVal += inv[k].value;
            var sold = map[k] ? map[k].units : 0;
            if (sold <= 1) { inv[k].sold = sold; slow.push(inv[k]); deadVal += inv[k].value; }
        });
        slow.sort(function (a, b) { return b.value - a.value; });
        return { fast: fast, slow: slow.slice(0, 6), slowCount: slow.length, deadVal: deadVal, totalVal: totalVal };
    }

    function staffStats(D, bf, a, b) {
        var map = {};
        D.txs.forEach(function (t) {
            if (t.ms < a || t.ms >= b || !inBr(t.br, bf)) return;
            var o = map[t.staff] || (map[t.staff] = { name: t.staff, count: 0, total: 0, profit: 0, refunded: 0 });
            o.count++; o.total += t.total; o.profit += t.total - t.cogs; o.refunded += t.refunded;
        });
        return Object.keys(map).map(function (k) { return map[k]; }).sort(function (x, y) { return y.total - x.total; });
    }

    function customerStats(D, bf, ref, now) {
        var cc = (typeof customersCache !== 'undefined' && customersCache) ? customersCache : {};
        var monA = new Date(ref.getFullYear(), ref.getMonth(), 1).getTime(), monB = new Date(ref.getFullYear(), ref.getMonth() + 1, 1).getTime();
        var yrA = new Date(ref.getFullYear(), 0, 1).getTime(), yrB = new Date(ref.getFullYear() + 1, 0, 1).getTime();
        var owed = 0, debtors = [], newCount = 0, ids = Object.keys(cc);
        ids.forEach(function (id) {
            var c = cc[id] || {}, bal = num(c.balance);
            if (bal > 0) { owed += bal; debtors.push({ name: c.name || 'Customer', balance: bal }); }
            var cr = c.createdAt ? new Date(c.createdAt).getTime() : 0;
            if (cr >= monA && cr < monB) newCount++;
        });
        debtors.sort(function (a, b) { return b.balance - a.balance; });
        var map = {}, walk = 0, reg = 0;
        D.txs.forEach(function (t) {
            if (t.ms < yrA || t.ms >= yrB || !inBr(t.br, bf)) return;
            if (t.ms >= monA && t.ms < monB) { if (t.custId) reg += t.total; else walk += t.total; }
            if (!t.custId) return;
            var o = map[t.custId] || (map[t.custId] = { name: (cc[t.custId] && cc[t.custId].name) || t.custName || 'Customer', count: 0, total: 0, last: 0 });
            o.count++; o.total += t.total; if (t.ms > o.last) o.last = t.ms;
        });
        var buyers = Object.keys(map).map(function (k) { return map[k]; });
        var active = buyers.filter(function (o) { return o.last >= now - 30 * DAY; }).length;
        var repeat = buyers.filter(function (o) { return o.count >= 2; }).length;
        buyers.sort(function (a, b) { return b.total - a.total; });
        return { total: ids.length, newCount: newCount, owed: owed, debtors: debtors.slice(0, 5), debtorCount: debtors.length, buyers: buyers.length, active: active,
            repeat: repeat, repeatRate: buyers.length ? repeat / buyers.length * 100 : 0, top: buyers.slice(0, 5), walk: walk, reg: reg };
    }

    // Cash that really moved. Debt repayments, advance repayments and staff advances carry no branch in the database,
    // so they are included in the "All branches" view only.
    function cashflow(D, bf, a, b) {
        var f = { cashSales: 0, transferSales: 0, debtIn: 0, advIn: 0, refundOut: 0, opexOut: 0, payrollOut: 0, supplyOut: 0, advOut: 0, creditGiven: 0 };
        D.txs.forEach(function (t) { if (t.ms >= a && t.ms < b && inBr(t.br, bf)) { f.cashSales += t.cash; f.transferSales += t.transfer; f.creditGiven += t.credit; } });
        D.refunds.forEach(function (x) { if (x.ms >= a && x.ms < b && inBr(x.br, bf) && x.method !== 'Customer Balance') f.refundOut += x.total; });
        D.expenses.forEach(function (x) { if (x.ms >= a && x.ms < b && inBr(x.br, bf)) { if (x.cat === SALARY_CAT) f.payrollOut += x.amount; else f.opexOut += x.amount; } });
        D.supplies.forEach(function (x) { if (x.ms >= a && x.ms < b && inBr(x.br, bf)) f.supplyOut += x.total; });
        if (bf === 'all') {
            var cc = (typeof customersCache !== 'undefined' && customersCache) ? customersCache : {};
            Object.keys(cc).forEach(function (id) {
                listOf(cc[id] && cc[id].ledger).forEach(function (e) {
                    if (e.type !== 'payment') return;
                    var ms = new Date(e.date).getTime();
                    if (ms >= a && ms < b) f.debtIn += num(e.amount);
                });
            });
            D.adv.forEach(function (x) { if (x.ms >= a && x.ms < b) f.advOut += x.amount; });
            D.runs.forEach(function (x) { if (x.ms >= a && x.ms < b) f.advIn += x.advRepay; });
        }
        f.inflow = f.cashSales + f.transferSales + f.debtIn + f.advIn;
        f.outflow = f.refundOut + f.opexOut + f.payrollOut + f.supplyOut + f.advOut;
        f.net = f.inflow - f.outflow;
        return f;
    }

    function bhCompute() {
        var D = BH.data, bf = bhBranch(), ref = bhRefDate(), now = Date.now();
        var y = ref.getFullYear(), m = ref.getMonth(), d = ref.getDate();
        var dayA = new Date(y, m, d).getTime(), dayB = new Date(y, m, d + 1).getTime();
        var monA = new Date(y, m, 1).getTime(), monB = new Date(y, m + 1, 1).getTime();
        var yrA = new Date(y, 0, 1).getTime(), yrB = new Date(y + 1, 0, 1).getTime();
        var C = { bf: bf, ref: ref, now: now, dayA: dayA, dayB: dayB, monA: monA, monB: monB, yrA: yrA, yrB: yrB };
        C.day = stats(D, dayA, dayB, bf); C.mon = stats(D, monA, monB, bf); C.yr = stats(D, yrA, yrB, bf);

        // growth: same number of days / same date range last month / last year / same weekday last week
        var daysPrevMonth = new Date(y, m, 0).getDate(), elapsed = Math.min(d, daysPrevMonth);
        C.g = {
            monCur: stats(D, monA, dayB, bf), monPrev: stats(D, new Date(y, m - 1, 1).getTime(), new Date(y, m - 1, elapsed + 1).getTime(), bf),
            yrCur: stats(D, yrA, dayB, bf), yrPrev: stats(D, new Date(y - 1, 0, 1).getTime(), new Date(y - 1, m, d + 1).getTime(), bf),
            dayCur: C.day, dayPrev: stats(D, new Date(y, m, d - 7).getTime(), new Date(y, m, d - 6).getTime(), bf)
        };
        C.trend = [];
        for (var i = 5; i >= 0; i--) {
            var a = new Date(y, m - i, 1), s = stats(D, a.getTime(), new Date(y, m - i + 1, 1).getTime(), bf);
            C.trend.push({ label: a.toLocaleDateString([], { month: 'short' }), net: s.net, np: s.np });
        }
        C.inv = invMetrics(D, bf, now);
        C.mv = productMovement(D, bf, now);
        C.staff = { day: staffStats(D, bf, dayA, dayB), month: staffStats(D, bf, monA, monB), year: staffStats(D, bf, yrA, yrB) };
        C.cust = customerStats(D, bf, ref, now);
        C.cf = { day: cashflow(D, bf, dayA, dayB), mon: cashflow(D, bf, monA, monB), yr: cashflow(D, bf, yrA, yrB) };
        C.score = bhScore(C);
        C.recs = bhRecs(C);
        return C;
    }

    // Business Health Score (0-100): five parts, each explained on screen
    function bhScore(C) {
        var cur = C.g.monCur, prev = C.g.monPrev, parts = [];
        var p1 = cur.net > 0 ? clamp(cur.nm / 15, 0, 1) * 30 : 0;
        parts.push({ name: 'Profitability', pts: p1, max: 30, note: cur.net > 0 ? 'Net margin ' + pctTxt(cur.nm) + ' this month (15% or more scores full marks)' : 'No sales recorded this month yet' });
        var p2, n2;
        if (prev.net > 0) { var g = (cur.net - prev.net) / prev.net; p2 = clamp((g + 0.2) / 0.3, 0, 1) * 20; n2 = 'Sales ' + (g >= 0 ? 'up ' : 'down ') + pctTxt(Math.abs(g * 100)) + ' vs the same days last month'; }
        else { p2 = cur.net > 0 ? 14 : 8; n2 = 'No sales last month to compare with'; }
        parts.push({ name: 'Sales growth', pts: p2, max: 20, note: n2 });
        var owed = C.cust.owed, p3, n3;
        if (cur.net > 0) { var ratio = owed / cur.net; p3 = (1 - clamp((ratio - 0.1) / 0.5, 0, 1)) * 15; n3 = 'Customers owe ' + money(owed) + ' (' + pctTxt(ratio * 100) + ' of this month\'s sales)'; }
        else { p3 = 7; n3 = 'Customers owe ' + money(owed); }
        parts.push({ name: 'Cash collection', pts: p3, max: 15, note: n3 });
        var inv = C.inv, p4, n4;
        if (inv.n > 0) { var issue = (inv.low.length + 2 * inv.expired.length + 0.5 * inv.expiring.length) / inv.n; p4 = (1 - clamp(issue * 2, 0, 1)) * 20; n4 = inv.low.length + ' low / out of stock, ' + inv.expired.length + ' expired, ' + inv.expiring.length + ' expiring soon (of ' + inv.n + ' products)'; }
        else { p4 = 10; n4 = 'No products found'; }
        parts.push({ name: 'Inventory health', pts: p4, max: 20, note: n4 });
        var cost = cur.opex + cur.payroll, p5, n5;
        if (cur.net > 0) { var er = cost / cur.net; p5 = (1 - clamp((er - 0.25) / 0.35, 0, 1)) * 15; n5 = 'Expenses + payroll are ' + pctTxt(er * 100) + ' of net sales (25% or less scores full marks)'; }
        else { p5 = cost > 0 ? 0 : 7; n5 = cost > 0 ? 'Expenses recorded but no sales this month' : 'No sales or expenses this month yet'; }
        parts.push({ name: 'Expense control', pts: p5, max: 15, note: n5 });
        var total = Math.round(parts.reduce(function (s, p) { return s + p.pts; }, 0));
        var label = total >= 80 ? 'Excellent' : (total >= 60 ? 'Good' : (total >= 40 ? 'Fair' : 'Needs attention'));
        return { total: total, label: label, parts: parts };
    }

    function bhRecs(C) {
        var R = [], cur = C.g.monCur, prev = C.g.monPrev, inv = C.inv;
        function add(level, text) { R.push({ level: level, text: text }); }
        if (cur.net > 0 && cur.np < 0) add('high', 'You are making a loss this month (net profit ' + money(cur.np) + '). Review your expenses and your selling prices.');
        else if (cur.net > 0 && cur.nm < 8) add('med', 'Net margin is only ' + pctTxt(cur.nm) + ' this month. Check expenses, payroll and low-margin products.');
        if (prev.net > 0) { var g = (cur.net - prev.net) / prev.net * 100; if (g <= -10) add('med', 'Sales are down ' + pctTxt(Math.abs(g)) + ' compared with the same days last month.'); }
        if (inv.out > 0) {
            var best = C.mv.fast.slice(0, 2).map(function (p) { return p.name; });
            add('high', inv.out + ' product' + (inv.out === 1 ? ' is' : 's are') + ' out of stock.' + (best.length ? ' Your best sellers are ' + best.join(' and ') + ': keep them in stock.' : ''));
        }
        var lowOnly = inv.low.length - inv.out;
        if (lowOnly > 0) add('med', lowOnly + ' product' + (lowOnly === 1 ? ' is' : 's are') + ' running low. Open Stock Alerts to restock.');
        if (inv.expired.length > 0) add('high', inv.expired.length + ' expired product' + (inv.expired.length === 1 ? '' : 's') + ' worth ' + money(inv.expiredVal) + ' (at cost) still in stock. Remove them from the shelves.');
        if (inv.expiring.length > 0) add('med', inv.expiring.length + ' product' + (inv.expiring.length === 1 ? '' : 's') + ' worth ' + money(inv.expiringVal) + ' expire within 30 days. Sell or discount them first.');
        if (C.mv.totalVal > 0 && C.mv.deadVal / C.mv.totalVal > 0.1) add('med', money(C.mv.deadVal) + ' (' + pctTxt(C.mv.deadVal / C.mv.totalVal * 100) + ' of your stock value) is tied up in slow-moving products. Run a promotion or stop re-ordering them.');
        if (cur.net > 0 && C.cust.owed / cur.net > 0.3) add('high', 'Customers owe ' + money(C.cust.owed) + ', which is ' + pctTxt(C.cust.owed / cur.net * 100) + ' of this month\'s sales.' + (C.cust.debtors[0] ? ' Biggest debtor: ' + C.cust.debtors[0].name + ' (' + money(C.cust.debtors[0].balance) + ').' : '') + ' Follow up on payments.');
        if (cur.net > 0 && cur.payroll / cur.net > 0.35) add('med', 'Payroll is ' + pctTxt(cur.payroll / cur.net * 100) + ' of net sales this month. That is high for a retail business.');
        if (cur.gross > 0 && cur.refunds / cur.gross > 0.05) add('med', 'Refunds are ' + pctTxt(cur.refunds / cur.gross * 100) + ' of this month\'s sales. Find out why customers are returning goods.');
        if (cur.gross > 0 && cur.credit / cur.gross > 0.4) add('med', pctTxt(cur.credit / cur.gross * 100) + ' of this month\'s sales were on credit. Consider tighter credit limits.');
        if (BH.data.unknownLines > 0) add('med', BH.data.unknownLines + ' sold item line' + (BH.data.unknownLines === 1 ? ' has' : 's have') + ' no cost price on record, so profit may look higher than it is. Add cost prices in Inventory.');
        var top = C.staff.month[0];
        if (top && C.staff.month.length > 1) add('ok', 'Top seller this month: ' + top.name + ' (' + money(top.total) + ' from ' + top.count + ' sales).');
        if (cur.net > 0 && cur.nm >= 15) add('ok', 'Healthy net margin of ' + pctTxt(cur.nm) + ' this month. Keep it up.');
        var order = { high: 0, med: 1, ok: 2 };
        R.sort(function (a, b) { return order[a.level] - order[b.level]; });
        return R.slice(0, 7);
    }

    // ---------- drawing ----------
    function bhRoot() { return document.querySelector('#workspace-content #wdbh-root'); }
    function colorOf(v) { return v < 0 ? '#b91c1c' : '#0f172a'; }
    function chg(cur, prev) {
        if (!prev) return cur > 0 ? '<span style="color:#166534;font-weight:700;">New</span>' : '—';
        var p = (cur - prev) / Math.abs(prev) * 100, up = p >= 0;
        return '<span style="font-weight:700;color:' + (up ? '#166534' : '#b91c1c') + ';">' + (up ? '▲ ' : '▼ ') + pctTxt(Math.abs(p)) + '</span>';
    }
    function ring(score) {
        var col = score >= 80 ? '#16a34a' : (score >= 60 ? '#0284c7' : (score >= 40 ? '#d97706' : '#dc2626'));
        return '<div style="width:124px;height:124px;border-radius:50%;background:conic-gradient(' + col + ' ' + (score * 3.6) + 'deg,#e2e8f0 0);display:flex;align-items:center;justify-content:center;flex:none;">' +
            '<div style="width:96px;height:96px;border-radius:50%;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;">' +
            '<div style="font-size:32px;font-weight:900;line-height:1;color:' + col + ';">' + score + '</div><div style="font-size:11px;color:#64748b;">out of 100</div></div></div>';
    }
    function tableWrap(inner) { return '<div class="wdx-wrap"><table class="wdx-tbl">' + inner + '</table></div>'; }
    function kpi(l, v, n, color) { return '<div class="wdx-kpi"><div class="l">' + l + '</div><div class="v"' + (color ? ' style="color:' + color + ';"' : '') + '>' + v + '</div><div class="n">' + (n || '&nbsp;') + '</div></div>'; }

    function tabOverview(C) {
        var s = C.score, cur = C.g.monCur;
        var bars = s.parts.map(function (p) {
            var f = p.max ? p.pts / p.max : 0, col = f >= 0.75 ? '#16a34a' : (f >= 0.45 ? '#d97706' : '#dc2626');
            return '<div style="margin-top:10px;"><div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;"><span>' + esc(p.name) + '</span><span>' + Math.round(p.pts) + ' / ' + p.max + '</span></div>' +
                '<div class="wdx-bar" style="margin-top:4px;"><i style="width:' + Math.round(f * 100) + '%;background:' + col + ';"></i></div>' +
                '<div class="wdx-sub" style="margin-top:3px;">' + esc(p.note) + '</div></div>';
        }).join('');
        var recs = C.recs.length ? C.recs.map(function (r) {
            var ic = r.level === 'high' ? '🔴' : (r.level === 'med' ? '🟠' : '🟢');
            return '<div class="wdx-rec"><span>' + ic + '</span><span>' + esc(r.text) + '</span></div>';
        }).join('') : '<div class="wdx-rec"><span>✅</span><span>Nothing needs your attention right now.</span></div>';
        var growth = tableWrap('<thead><tr><th>Compare</th><th class="num">Now</th><th class="num">Before</th><th class="num">Change</th></tr></thead><tbody>' +
            growRow('Net sales: this month vs same days last month', C.g.monCur.net, C.g.monPrev.net) +
            growRow('Gross profit: this month vs last month', C.g.monCur.gp, C.g.monPrev.gp) +
            growRow('Net profit: this month vs last month', C.g.monCur.np, C.g.monPrev.np) +
            growRow('Sales made: this month vs last month', C.g.monCur.count, C.g.monPrev.count, true) +
            growRow('Net sales: this year vs same dates last year', C.g.yrCur.net, C.g.yrPrev.net) +
            growRow('Net profit: this year vs last year', C.g.yrCur.np, C.g.yrPrev.np) +
            growRow('Net sales: selected day vs same day last week', C.g.dayCur.net, C.g.dayPrev.net) + '</tbody>');
        var max = Math.max.apply(null, C.trend.map(function (t) { return Math.max(t.net, 1); }));
        var trend = '<div style="display:flex;align-items:flex-end;gap:8px;height:110px;margin-top:10px;">' + C.trend.map(function (t) {
            return '<div style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;height:100%;"><div style="height:' + Math.max(2, Math.round(t.net / max * 100)) + '%;background:linear-gradient(180deg,#14b8a6,#0284c7);border-radius:5px 5px 0 0;"></div></div>';
        }).join('') + '</div><div style="display:flex;gap:8px;margin-top:4px;text-align:center;">' + C.trend.map(function (t) {
            return '<div style="flex:1;font-size:11px;color:#475569;"><b>' + esc(t.label) + '</b><div style="color:' + (t.np < 0 ? '#b91c1c' : '#166534') + ';">' + money(t.np).replace('₦', '') + '</div></div>';
        }).join('') + '</div><div class="wdx-sub" style="margin-top:6px;">Bars = net sales. Number under each month = net profit (₦).</div>';
        return '<div class="wdx-card"><div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;">' + ring(s.total) +
                '<div style="flex:1;min-width:200px;"><div style="font-size:12px;font-weight:700;color:#64748b;">BUSINESS HEALTH SCORE</div><div style="font-size:24px;font-weight:900;color:#0f172a;">' + esc(s.label) + '</div>' +
                '<div class="wdx-sub">For ' + esc(C.ref.toLocaleDateString([], { month: 'long', year: 'numeric' })) + ' · ' + (C.bf === 'all' ? 'All branches' : esc(branchName(C.bf))) + '</div></div></div>' + bars + '</div>' +
            '<div class="wdx-grid">' + kpi('Net sales (month)', money(cur.net), cur.count + ' sales') + kpi('Gross profit (month)', money(cur.gp), 'Margin ' + pctTxt(cur.gm)) +
                kpi('Net profit (month)', money(cur.np), 'Margin ' + pctTxt(cur.nm), colorOf(cur.np)) + kpi('Customers owe you', money(C.cust.owed), C.cust.debtorCount + ' customer' + (C.cust.debtorCount === 1 ? '' : 's'), C.cust.owed > 0 ? '#b91c1c' : '') + '</div>' +
            '<div class="wdx-card"><div class="wdx-h">What to do next</div>' + recs + '</div>' +
            '<div class="wdx-card"><div class="wdx-h">Growth comparisons</div>' + growth + '</div>' +
            '<div class="wdx-card"><div class="wdx-h">Last 6 months</div>' + trend + '</div>';
    }
    function growRow(label, cur, prev, plain) {
        var f = plain ? function (v) { return String(Math.round(v)); } : money;
        return '<tr><td>' + esc(label) + '</td><td class="num">' + f(cur) + '</td><td class="num">' + f(prev) + '</td><td class="num">' + chg(cur, prev) + '</td></tr>';
    }

    function plRow(label, vals, o) {
        o = o || {};
        return '<tr class="' + (o.total ? 'total' : '') + '"><td>' + label + '</td>' + vals.map(function (v) {
            return '<td class="num"' + (o.sign && v < 0 ? ' style="color:#b91c1c;"' : '') + '>' + (o.pct ? pctTxt(v) : money(v)) + '</td>';
        }).join('') + '</tr>';
    }
    function tabPnL(C) {
        var P = [C.day, C.mon, C.yr];
        var head = '<thead><tr><th></th><th class="num">Day · ' + esc(C.ref.toLocaleDateString([], { day: 'numeric', month: 'short' })) + '</th><th class="num">Month · ' + esc(C.ref.toLocaleDateString([], { month: 'short', year: 'numeric' })) + '</th><th class="num">Year · ' + C.ref.getFullYear() + '</th></tr></thead>';
        var g = function (k) { return P.map(function (p) { return p[k]; }); };
        var body = '<tbody>' +
            plRow('Gross sales', g('gross')) + plRow('Refunds', P.map(function (p) { return -p.refunds; }), { sign: true }) + plRow('Net sales', g('net'), { total: true }) +
            plRow('Cost of goods sold', P.map(function (p) { return -p.cogsNet; }), { sign: true }) + plRow('Gross profit', g('gp'), { total: true, sign: true }) +
            plRow('Operating expenses', P.map(function (p) { return -p.opex; }), { sign: true }) + plRow('Payroll expenses', P.map(function (p) { return -p.payroll; }), { sign: true }) +
            plRow('Net profit', g('np'), { total: true, sign: true }) +
            plRow('Gross profit margin', g('gm'), { pct: true }) + plRow('Net profit margin', g('nm'), { pct: true }) +
            '<tr class="sec"><td colspan="4">Money collected from sales</td></tr>' +
            plRow('Cash', g('cash')) + plRow('Bank transfer / POS', g('transfer')) + plRow('On credit (not yet paid)', g('credit')) +
            '<tr><td>Number of sales</td>' + P.map(function (p) { return '<td class="num">' + p.count + '</td>'; }).join('') + '</tr></tbody>';
        var note = '<div class="wdx-sub" style="margin-top:8px;line-height:1.5;">Refunds are counted once, on the day they were paid out, and the cost of returned goods is taken back out of cost of goods sold. ' +
            'Cost of goods sold uses each product\'s current cost price from Inventory. The app records transfer and POS payments as one amount, so they are shown together. ' +
            'Payroll = the "' + SALARY_CAT + '" expense category (payroll runs write to it); all other expense categories are operating expenses, so nothing is counted twice.' +
            (BH.data.unknownLines ? ' <b style="color:#b45309;">' + BH.data.unknownLines + ' sold line(s) had no cost price.</b>' : '') + '</div>';
        return '<div class="wdx-card"><div class="wdx-h">Profit & loss</div>' + tableWrap(head + body) + note + '</div>';
    }

    function tabProducts(C) {
        var I = C.inv, M = C.mv;
        var fast = M.fast.length ? tableWrap('<thead><tr><th>Fast-moving (last 30 days)</th><th class="num">Units sold</th><th class="num">Sales</th><th class="num">Profit</th></tr></thead><tbody>' +
            M.fast.map(function (p) { return '<tr><td>' + esc(p.name) + '</td><td class="num">' + r2(p.units) + '</td><td class="num">' + money(p.rev) + '</td><td class="num">' + money(p.profit) + '</td></tr>'; }).join('') + '</tbody>') : '<div class="wdx-sub">No sales in the last 30 days.</div>';
        var slow = M.slow.length ? tableWrap('<thead><tr><th>Slow-moving (sold 1 or fewer in 30 days)</th><th class="num">In stock</th><th class="num">Stock value (cost)</th></tr></thead><tbody>' +
            M.slow.map(function (p) { return '<tr><td>' + esc(p.name) + '</td><td class="num">' + r2(p.stock) + '</td><td class="num">' + money(p.value) + '</td></tr>'; }).join('') + '</tbody>') : '<div class="wdx-sub">No slow-moving stock. Everything is selling.</div>';
        var low = I.low.length ? tableWrap('<thead><tr><th>Low / out of stock</th><th class="num">Left</th><th class="num">Alert level</th></tr></thead><tbody>' +
            I.low.slice(0, 6).map(function (p) { return '<tr><td>' + esc(p.name) + '</td><td class="num" style="color:' + (p.stock <= 0 ? '#b91c1c' : '#b45309') + ';font-weight:700;">' + r2(p.stock) + '</td><td class="num">' + p.thr + '</td></tr>'; }).join('') + '</tbody>') : '<div class="wdx-sub">No low-stock products.</div>';
        var exp = (I.expired.length || I.expiring.length) ? tableWrap('<thead><tr><th>Expired / expiring within 30 days</th><th class="num">In stock</th><th>Expiry</th></tr></thead><tbody>' +
            I.expired.concat(I.expiring).sort(function (a, b) { return a.exp - b.exp; }).slice(0, 8).map(function (p) { var dead = p.exp < C.now; return '<tr><td>' + esc(p.name) + '</td><td class="num">' + r2(p.stock) + '</td><td style="color:' + (dead ? '#b91c1c' : '#b45309') + ';font-weight:700;">' + fmtDate(p.exp) + (dead ? ' (expired)' : '') + '</td></tr>'; }).join('') + '</tbody>') : '<div class="wdx-sub">No expired or expiring products.</div>';
        var go = (typeof window.wdOpenStockAlerts === 'function') ? '<div style="margin-top:8px;"><button class="wdx-btn small" data-bh-stock="low">Open Stock Alerts: Low stock</button> <button class="wdx-btn small" data-bh-stock="expiry">Open Stock Alerts: Expiry</button></div>' : '';
        return '<div class="wdx-grid">' + kpi('Inventory value (at cost)', money(I.cost), I.n + ' products') + kpi('Inventory value (at retail)', money(I.retail), 'If all sold at retail price') +
                kpi('Potential gross profit', money(I.retail - I.cost), I.retail > 0 ? 'Margin ' + pctTxt((I.retail - I.cost) / I.retail * 100) : '') +
                kpi('Low / out of stock', String(I.low.length), I.out + ' out of stock', I.low.length ? '#b45309' : '') +
                kpi('Expired goods', String(I.expired.length), money(I.expiredVal) + ' at cost', I.expired.length ? '#b91c1c' : '') + kpi('Expiring in 30 days', String(I.expiring.length), money(I.expiringVal) + ' at cost') + '</div>' +
            '<div class="wdx-card">' + fast + '</div><div class="wdx-card">' + slow + '<div class="wdx-sub" style="margin-top:6px;">' + M.slowCount + ' slow-moving product(s) tie up ' + money(M.deadVal) + ' of stock.</div></div>' +
            '<div class="wdx-card">' + low + '</div><div class="wdx-card">' + exp + go + '</div>';
    }

    function tabStaff(C) {
        var p = BH.staffP, rows = C.staff[p] || [], tot = rows.reduce(function (s, r) { return s + r.total; }, 0);
        var btn = function (k, l) { return '<button class="wdx-tab' + (p === k ? ' active' : '') + '" data-bh-staffp="' + k + '">' + l + '</button>'; };
        var tbl = rows.length ? tableWrap('<thead><tr><th>Staff</th><th class="num">Sales made</th><th class="num">Total sales</th><th class="num">Average sale</th><th class="num">Profit earned</th><th class="num">Refunded</th><th class="num">Share</th></tr></thead><tbody>' +
            rows.map(function (r, i) {
                return '<tr><td><b>' + (i === 0 ? '🏆 ' : '') + esc(r.name) + '</b></td><td class="num">' + r.count + '</td><td class="num">' + money(r.total) + '</td><td class="num">' + money(r.count ? r.total / r.count : 0) +
                    '</td><td class="num">' + money(r.profit) + '</td><td class="num">' + money(r.refunded) + '</td><td class="num">' + (tot ? pctTxt(r.total / tot * 100) : '—') + '</td></tr>';
            }).join('') + '</tbody>') : '<div class="wdx-sub">No sales recorded for this period.</div>';
        return '<div class="wdx-tabs">' + btn('day', 'Day · ' + esc(C.ref.toLocaleDateString([], { day: 'numeric', month: 'short' }))) + btn('month', 'This month') + btn('year', 'This year') + '</div>' +
            '<div class="wdx-card"><div class="wdx-h">Staff performance</div>' + tbl + '<div class="wdx-sub" style="margin-top:8px;">Profit earned = sale value minus product cost. Refunded = money refunded on that staff member\'s sales.</div></div>';
    }

    function tabCustomers(C) {
        var K = C.cust;
        var top = K.top.length ? tableWrap('<thead><tr><th>Top customers (this year)</th><th class="num">Visits</th><th class="num">Spent</th></tr></thead><tbody>' + K.top.map(function (c) { return '<tr><td>' + esc(c.name) + '</td><td class="num">' + c.count + '</td><td class="num">' + money(c.total) + '</td></tr>'; }).join('') + '</tbody>') : '<div class="wdx-sub">No registered-customer purchases this year.</div>';
        var debt = K.debtors.length ? tableWrap('<thead><tr><th>Customers who owe you</th><th class="num">Balance</th></tr></thead><tbody>' + K.debtors.map(function (c) { return '<tr><td>' + esc(c.name) + '</td><td class="num" style="color:#b91c1c;font-weight:700;">' + money(c.balance) + '</td></tr>'; }).join('') + '</tbody>') : '<div class="wdx-sub">Nobody owes you money.</div>';
        var tot = K.walk + K.reg;
        return '<div class="wdx-grid">' + kpi('Registered customers', String(K.total), K.newCount + ' new this month') + kpi('Active (bought in 30 days)', String(K.active), 'of ' + K.buyers + ' buyers this year') +
                kpi('Repeat customers', pctTxt(K.repeatRate), K.repeat + ' bought 2+ times this year') + kpi('Customers owe you', money(K.owed), K.debtorCount + ' customer(s)', K.owed > 0 ? '#b91c1c' : '') +
                kpi('Sales to registered customers', tot ? pctTxt(K.reg / tot * 100) : '—', 'Month · walk-in ' + (tot ? pctTxt(K.walk / tot * 100) : '—')) + '</div>' +
            '<div class="wdx-card">' + top + '</div><div class="wdx-card">' + debt + '</div>';
    }

    function tabCash(C) {
        var F = [C.cf.day, C.cf.mon, C.cf.yr], g = function (k) { return F.map(function (f) { return f[k]; }); };
        var row = function (l, k, neg, opt) { return plRow(l, neg ? g(k).map(function (v) { return -v; }) : g(k), opt); };
        var head = '<thead><tr><th></th><th class="num">Day · ' + esc(C.ref.toLocaleDateString([], { day: 'numeric', month: 'short' })) + '</th><th class="num">Month</th><th class="num">Year</th></tr></thead>';
        var all = C.bf === 'all';
        var body = '<tbody><tr class="sec"><td colspan="4">Money in</td></tr>' + row('Cash sales', 'cashSales') + row('Transfer / POS sales', 'transferSales') +
            (all ? row('Customer debt repayments', 'debtIn') + row('Staff advance repayments', 'advIn') : '') + row('Total money in', 'inflow', false, { total: true }) +
            '<tr class="sec"><td colspan="4">Money out</td></tr>' + row('Refunds paid out', 'refundOut', true, { sign: true }) + row('Operating expenses', 'opexOut', true, { sign: true }) +
            row('Payroll', 'payrollOut', true, { sign: true }) + row('Supplier purchases (stock bought)', 'supplyOut', true, { sign: true }) + (all ? row('Staff advances given', 'advOut', true, { sign: true }) : '') +
            row('Total money out', 'outflow', true, { total: true, sign: true }) + row('Net cash flow', 'net', false, { total: true, sign: true }) +
            '<tr class="sec"><td colspan="4">For information</td></tr>' + row('Sales given on credit (no cash yet)', 'creditGiven') + '</tbody>';
        return '<div class="wdx-card"><div class="wdx-h">Cash flow</div>' + tableWrap(head + body) +
            '<div class="wdx-sub" style="margin-top:8px;line-height:1.5;">Cash flow counts money when it moves, so it differs from profit: stock bought from suppliers is money out here but not an expense, and credit sales are not money in until the customer pays. ' +
            (all ? '' : 'Debt repayments, staff advances and advance repayments are not tied to a branch, so they show in the "All branches" view only. ') + '</div></div>';
    }

    function bhShell() {
        return '<div class="wdx-card" style="margin-top:4px;"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">' +
            '<div><div class="wdx-h" style="margin:0;font-size:17px;">📊 Business Health</div><div class="wdx-sub" id="wdbh-asof"></div></div>' +
            '<div style="text-align:right;"><button type="button" class="wdx-btn" id="wdbh-refresh">🔄 Refresh</button><div class="wdx-sub" id="wdbh-updated" style="margin-top:4px;"></div></div></div></div>' +
            '<div class="wdx-tabs" id="wdbh-tabs">' + [['overview', '⭐ Overview'], ['pnl', '💰 Profit & Loss'], ['products', '📦 Products & Stock'], ['staff', '👥 Staff'], ['customers', '🧑‍🤝‍🧑 Customers'], ['cash', '💵 Cash Flow']]
                .map(function (t) { return '<button type="button" class="wdx-tab" data-bh-tab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
            '<div id="wdbh-body"></div>';
    }

    function bhRender() {
        var root = bhRoot();
        if (!root) return;
        var body = el('wdbh-body');
        root.querySelectorAll('[data-bh-tab]').forEach(function (b) { b.className = 'wdx-tab' + (b.getAttribute('data-bh-tab') === BH.tab ? ' active' : ''); });
        var rb = el('wdbh-refresh');
        if (rb) { rb.disabled = BH.loading; rb.innerHTML = BH.loading ? '<span class="wdx-spin">🔄</span> Loading…' : '🔄 Refresh'; }
        if (!BH.data) {
            body.innerHTML = BH.loading ? '<div class="wdx-card"><span class="wdx-spin">⏳</span> Loading your business data… this can take a few seconds for a large store.</div>'
                : '<div class="wdx-card" style="color:#b91c1c;">Could not load Business Health' + (BH.error ? ' (' + esc(BH.error) + ')' : '') + '. Tap Refresh to try again.</div>';
            return;
        }
        var C;
        try { C = bhCompute(); } catch (e) { console.warn('[business-health]', e); body.innerHTML = '<div class="wdx-card" style="color:#b91c1c;">Could not calculate Business Health (' + esc(e && e.message) + ').</div>'; return; }
        var ao = el('wdbh-asof');
        if (ao) ao.textContent = (C.bf === 'all' ? 'All branches' : branchName(C.bf)) + ' · as of ' + C.ref.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
        var up = el('wdbh-updated');
        if (up) { up.textContent = BH.error ? 'Refresh failed (' + BH.error + ')' : 'Updated ' + timeStr(new Date(BH.at)); up.style.color = BH.error ? '#b91c1c' : ''; }
        var fn = { overview: tabOverview, pnl: tabPnL, products: tabProducts, staff: tabStaff, customers: tabCustomers, cash: tabCash }[BH.tab] || tabOverview;
        body.innerHTML = fn(C);
    }

    // The Business Health page: its own date + branch filters, then the tabs. (The Reports page is not touched.)
    function openBusinessHealthScreen() {
        var ws = el('workspace-content');
        if (!ws) return;
        document.querySelectorAll('.view-section').forEach(function (x) { x.classList.remove('active'); });
        var w = el('dashboard-main-wrapper');
        if (w) { w.classList.add('active'); w.style.display = 'block'; }
        ensureStyle();
        var isAdmin = curRole().toLowerCase() === 'admin';
        var bs = (typeof branchesCache !== 'undefined' && branchesCache) ? Object.keys(branchesCache) : [];
        var cb = (typeof currentBranch !== 'undefined' && currentBranch) ? currentBranch : 'main';
        var opts;
        if (isAdmin) {
            opts = '<option value="all">🌐 All Branches</option>' + bs.map(function (id) { return '<option value="' + esc(id) + '">' + esc(branchName(id)) + '</option>'; }).join('');
        } else {
            opts = '<option value="' + esc(cb) + '">' + esc(branchName(cb)) + '</option>';
        }
        ws.innerHTML = '<div id="wdbh-page" style="padding:20px;"><h2 style="margin:0 0 5px;">Business Health</h2>' +
            '<p style="font-size:13px;color:var(--text-muted,#64748b);margin:0 0 16px;">Your business at a glance: health score, profit, cash flow and recommendations. The detailed sales reports are under Reports.</p>' +
            '<div style="margin-bottom:16px;display:flex;gap:10px;align-items:center;background:#f8fafc;padding:12px;border-radius:10px;border:1px solid #eef2f7;flex-wrap:wrap;">' +
            '<label for="wdbh-date" style="font-size:13px;font-weight:bold;color:#334155;">As of date:</label>' +
            '<input type="date" id="wdbh-date" style="padding:6px 10px;border-radius:8px;border:1px solid #cbd5e1;font-size:14px;">' +
            '<button type="button" id="wdbh-today" style="padding:6px 12px;background:#e2e8f0;border:none;border-radius:8px;font-size:12px;cursor:pointer;font-weight:bold;color:#475569;width:auto;margin:0;">Today</button>' +
            '<label for="wdbh-branch" style="font-size:13px;font-weight:bold;color:#334155;margin-left:10px;">Branch:</label>' +
            '<select id="wdbh-branch" style="padding:6px 10px;border-radius:8px;border:1px solid #cbd5e1;font-size:14px;"' + (isAdmin ? '' : ' disabled') + '>' + opts + '</select></div>' +
            '<div id="wdbh-root">' + bhShell() + '</div></div>';
        var root = bhRoot();
        root.addEventListener('click', function (e) {
            var t = e.target.closest ? e.target.closest('[data-bh-tab],[data-bh-staffp],[data-bh-stock],#wdbh-refresh') : null;
            if (!t) return;
            if (t.id === 'wdbh-refresh') { bhLoad(true); return; }
            if (t.hasAttribute('data-bh-tab')) { BH.tab = t.getAttribute('data-bh-tab'); bhRender(); return; }
            if (t.hasAttribute('data-bh-staffp')) { BH.staffP = t.getAttribute('data-bh-staffp'); bhRender(); return; }
            if (t.hasAttribute('data-bh-stock') && typeof window.wdOpenStockAlerts === 'function') window.wdOpenStockAlerts(t.getAttribute('data-bh-stock'));
        });
        ['change', 'input'].forEach(function (ev) { el('wdbh-date').addEventListener(ev, bhRender); });
        el('wdbh-branch').addEventListener('change', bhRender);
        el('wdbh-today').addEventListener('click', function () { el('wdbh-date').value = ''; bhRender(); });
        bhLoad(false);
    }

    // =====================================================================
    // PAYROLL  (Admin and Manager only)
    // =====================================================================
    var PY = { tab: 'run', month: monthKeyOf(new Date()), data: { employees: {}, adjustments: {}, advances: {}, runs: {} }, staff: {}, salaryExp: [], biz: {}, loading: false, loaded: false, error: '' };

    function pyEmployees() {
        var E = PY.data.employees || {};
        return Object.keys(E).map(function (k) { return Object.assign({ id: k }, E[k]); })
            .sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); });
    }
    function activeEmployees() { return pyEmployees().filter(function (e) { return String(e.status || 'active') !== 'inactive'; }); }
    function empById(id) { var e = (PY.data.employees || {})[id]; return e ? Object.assign({ id: id }, e) : null; }

    function pyLoad() {
        if (!canPayroll()) return Promise.resolve();
        PY.loading = true; PY.error = '';
        pyRender();
        var sid = curStore(), base = baseRef();
        var soft = function (p) { return base.child(p).once('value').catch(function () { return null; }); };
        return withTimeout(Promise.all([base.child('payroll').once('value'), soft('staff'), soft('expenses'), soft('businessName'), soft('address'), soft('phone')]), 25000)
            .then(function (r) {
                if (sid !== curStore()) return;
                var v = r[0].val() || {};
                PY.data = { employees: v.employees || {}, adjustments: v.adjustments || {}, advances: v.advances || {}, runs: v.runs || {} };
                PY.staff = r[1] ? (r[1].val() || {}) : {};
                PY.salaryExp = [];
                if (r[2]) r[2].forEach(function (ch) {
                    var x = ch.val();
                    if (x && x.category === SALARY_CAT) PY.salaryExp.push({ ms: new Date(x.date).getTime(), amount: num(x.amount), auto: !!x.auto });
                });
                PY.biz = { name: (r[3] && r[3].val()) || '', address: (r[4] && r[4].val()) || '', phone: (r[5] && r[5].val()) || '' };
                PY.loaded = true;
            })
            .catch(function (e) { PY.error = (e && (e.code || e.message)) || 'unknown error'; })
            .then(function () { PY.loading = false; pyRender(); });
    }

    // ---------- payroll maths ----------
    // One employee, one month. gross = basic + allowances + overtime + bonuses. net = gross - deductions - advance repayments.
    function computeLine(e, month) {
        var D = PY.data;
        var allow = listOf(e.allowances).map(function (a) { return { name: a.name || 'Allowance', amount: num(a.amount) }; }).filter(function (a) { return a.amount; });
        var rec = listOf(e.deductions).map(function (a) { return { name: a.name || 'Deduction', amount: num(a.amount) }; }).filter(function (a) { return a.amount; });
        var ot = [], bonus = [], ded = [];
        Object.keys(D.adjustments || {}).forEach(function (k) {
            var a = D.adjustments[k];
            if (!a || a.empId !== e.id || a.month !== month) return;
            var item = { id: k, note: a.note || '', amount: num(a.amount), hours: num(a.hours) };
            if (a.type === 'overtime') ot.push(item); else if (a.type === 'bonus') bonus.push(item); else if (a.type === 'deduction') ded.push(item);
        });
        var adv = [];
        Object.keys(D.advances || {}).forEach(function (k) {
            var a = D.advances[k];
            if (!a || a.empId !== e.id) return;
            var bal = num(a.balance);
            if (bal <= 0 || String(a.date || '').slice(0, 7) > month) return;
            var amt = Math.min(bal, num(a.repayPerMonth) || bal);
            if (amt > 0) adv.push({ advId: k, amount: r2(amt), note: a.note || '' });
        });
        var sum = function (arr) { return r2(arr.reduce(function (s, x) { return s + x.amount; }, 0)); };
        var basic = r2(num(e.salary)), allowTotal = sum(allow), otTotal = sum(ot), bonusTotal = sum(bonus);
        var recTotal = sum(rec), dedTotal = sum(ded), advRepay = sum(adv);
        var gross = r2(basic + allowTotal + otTotal + bonusTotal);
        var deductions = r2(recTotal + dedTotal + advRepay);
        return { empId: e.id, name: e.name || 'Employee', position: e.position || '', branchId: e.branchId || 'main', basic: basic,
            allowances: allow, allowTotal: allowTotal, overtime: ot, overtimeTotal: otTotal, bonus: bonus, bonusTotal: bonusTotal,
            recurringDeductions: rec, recTotal: recTotal, oneOffDeductions: ded, dedTotal: dedTotal, advances: adv, advanceRepay: advRepay,
            gross: gross, deductions: deductions, net: r2(gross - deductions) };
    }
    function runLines(run) { return run && run.lines ? Object.keys(run.lines).map(function (k) { return run.lines[k]; }) : []; }
    function totalsOf(lines) {
        var t = { gross: 0, deductions: 0, net: 0, count: lines.length };
        lines.forEach(function (l) { t.gross += l.gross; t.deductions += l.deductions; t.net += l.net; });
        t.gross = r2(t.gross); t.deductions = r2(t.deductions); t.net = r2(t.net);
        return t;
    }

    // ---------- processing ----------
    function pyProcess(month, method, paidDate, note) {
        if (!canPayroll()) return Promise.reject(new Error('Not allowed'));
        var emps = activeEmployees(), lines = {};
        emps.forEach(function (e) { lines[e.id] = computeLine(e, month); });
        var arr = Object.keys(lines).map(function (k) { return lines[k]; });
        var base = baseRef(), updates = {}, paidIso = new Date(paidDate + 'T12:00:00').toISOString();
        var byBranch = {};
        arr.forEach(function (l) { byBranch[l.branchId] = (byBranch[l.branchId] || 0) + l.gross; });
        var expenseKeys = {};
        Object.keys(byBranch).forEach(function (b) {
            if (r2(byBranch[b]) <= 0) return;            // no expense for a branch with no pay
            var key = base.child('expenses').push().key;
            expenseKeys[b] = key;
            updates['expenses/' + key] = { category: SALARY_CAT, description: 'Payroll: ' + monthLabel(month), amount: r2(byBranch[b]), date: paidIso, recordedBy: whoAmI(), branchId: b, payrollRun: month, auto: true };
        });
        var applied = {};
        arr.forEach(function (l) { l.advances.forEach(function (a) { applied[a.advId] = (applied[a.advId] || 0) + a.amount; }); });
        Object.keys(applied).forEach(function (vid) {
            var nb = Math.max(0, r2(num((PY.data.advances[vid] || {}).balance) - applied[vid]));
            updates['payroll/advances/' + vid + '/balance'] = nb;
            updates['payroll/advances/' + vid + '/status'] = nb <= 0 ? 'cleared' : 'open';
        });
        updates['payroll/runs/' + month] = { month: month, status: 'paid', method: method, paidAt: paidIso, paidBy: whoAmI(), note: note || '',
            createdAt: new Date().toISOString(), lines: lines, totals: totalsOf(arr), expenseKeys: expenseKeys };
        return base.update(updates);
    }

    function pyReopen(month) {
        if (!canPayroll()) return Promise.reject(new Error('Not allowed'));
        var run = PY.data.runs[month];
        if (!run) return Promise.resolve();
        var base = baseRef(), updates = {};
        Object.keys(run.expenseKeys || {}).forEach(function (b) { updates['expenses/' + run.expenseKeys[b]] = null; });
        var back = {};
        runLines(run).forEach(function (l) { listOf(l.advances).forEach(function (a) { back[a.advId] = (back[a.advId] || 0) + num(a.amount); }); });
        Object.keys(back).forEach(function (vid) {
            var adv = PY.data.advances[vid]; if (!adv) return;
            updates['payroll/advances/' + vid + '/balance'] = r2(num(adv.balance) + back[vid]);
            updates['payroll/advances/' + vid + '/status'] = 'open';
        });
        updates['payroll/runs/' + month] = null;
        updates['payroll/audit/' + base.child('payroll/audit').push().key] = { action: 'reopen', month: month, by: whoAmI(), at: new Date().toISOString(), net: num((run.totals || {}).net) };
        return base.update(updates);
    }

    // ---------- payslips ----------
    function payslipHtml(run, line, draft) {
        var emp = empById(line.empId) || {};
        var biz = PY.biz || {}, head = esc(biz.name || (el('dashboard-store-title') || {}).textContent || 'Business');
        var rowsE = [['Basic salary', line.basic]];
        listOf(line.allowances).forEach(function (a) { rowsE.push([a.name, a.amount]); });
        listOf(line.overtime).forEach(function (a) { rowsE.push(['Overtime' + (a.hours ? ' (' + a.hours + ' hrs)' : '') + (a.note ? ': ' + a.note : ''), a.amount]); });
        listOf(line.bonus).forEach(function (a) { rowsE.push(['Bonus' + (a.note ? ': ' + a.note : ''), a.amount]); });
        var rowsD = [];
        listOf(line.recurringDeductions).forEach(function (a) { rowsD.push([a.name, a.amount]); });
        listOf(line.oneOffDeductions).forEach(function (a) { rowsD.push(['Deduction' + (a.note ? ': ' + a.note : ''), a.amount]); });
        listOf(line.advances).forEach(function (a) { rowsD.push(['Salary advance repayment' + (a.note ? ' (' + a.note + ')' : ''), a.amount]); });
        var tr = function (r) { return '<tr><td style="padding:5px 0;border-bottom:1px solid #eef2f7;">' + esc(r[0]) + '</td><td style="padding:5px 0;border-bottom:1px solid #eef2f7;text-align:right;">' + money(r[1]) + '</td></tr>'; };
        var slipNo = 'PS-' + run.month.replace('-', '') + '-' + String(line.empId).slice(-4).toUpperCase();
        return '<div class="page" style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:680px;margin:0 auto;padding:24px;background:#fff;border:1px solid #cbd5e1;position:relative;">' +
            (draft ? '<div style="position:absolute;top:40%;left:0;right:0;text-align:center;font-size:64px;font-weight:900;color:rgba(220,38,38,.12);transform:rotate(-20deg);">DRAFT</div>' : '') +
            '<div style="text-align:center;border-bottom:2px solid #0f172a;padding-bottom:10px;"><div style="font-size:20px;font-weight:900;">' + head + '</div>' +
            (biz.address ? '<div style="font-size:12px;color:#475569;">' + esc(biz.address) + '</div>' : '') + (biz.phone ? '<div style="font-size:12px;color:#475569;">Tel: ' + esc(biz.phone) + '</div>' : '') +
            '<div style="font-size:15px;font-weight:800;margin-top:8px;letter-spacing:1px;">PAYSLIP: ' + esc(monthLabel(run.month)).toUpperCase() + '</div></div>' +
            '<table style="width:100%;font-size:13px;margin:12px 0;border-collapse:collapse;"><tr><td><b>Employee:</b> ' + esc(line.name) + '</td><td style="text-align:right;"><b>Payslip no:</b> ' + esc(slipNo) + '</td></tr>' +
            '<tr><td><b>Position:</b> ' + esc(line.position || '—') + '</td><td style="text-align:right;"><b>Branch:</b> ' + esc(branchName(line.branchId)) + '</td></tr>' +
            '<tr><td><b>Paid on:</b> ' + (draft ? 'Not yet paid' : esc(fmtDate(new Date(run.paidAt).getTime()))) + '</td><td style="text-align:right;"><b>Method:</b> ' + esc(draft ? '—' : (run.method || '—')) + '</td></tr>' +
            (emp.bankName || emp.bankAccount ? '<tr><td colspan="2"><b>Bank:</b> ' + esc(emp.bankName || '') + ' ' + esc(emp.bankAccount || '') + '</td></tr>' : '') + '</table>' +
            '<div style="font-size:13px;font-weight:800;background:#f1f5f9;padding:6px 8px;">EARNINGS</div><table style="width:100%;font-size:13px;border-collapse:collapse;">' + rowsE.map(tr).join('') +
            '<tr><td style="padding:6px 0;font-weight:800;">Gross pay</td><td style="padding:6px 0;text-align:right;font-weight:800;">' + money(line.gross) + '</td></tr></table>' +
            '<div style="font-size:13px;font-weight:800;background:#f1f5f9;padding:6px 8px;margin-top:10px;">DEDUCTIONS</div><table style="width:100%;font-size:13px;border-collapse:collapse;">' +
            (rowsD.length ? rowsD.map(tr).join('') : '<tr><td style="padding:5px 0;color:#64748b;">None</td><td></td></tr>') +
            '<tr><td style="padding:6px 0;font-weight:800;">Total deductions</td><td style="padding:6px 0;text-align:right;font-weight:800;">' + money(line.deductions) + '</td></tr></table>' +
            '<div style="margin-top:12px;padding:12px;background:#ecfdf5;border:1px solid #a7f3d0;display:flex;justify-content:space-between;font-size:18px;font-weight:900;"><span>NET PAY</span><span>' + money(line.net) + '</span></div>' +
            '<div style="display:flex;justify-content:space-between;margin-top:34px;font-size:12px;color:#475569;"><div style="border-top:1px solid #94a3b8;padding-top:4px;width:40%;">Prepared by: ' + esc(run.paidBy || whoAmI()) + '</div><div style="border-top:1px solid #94a3b8;padding-top:4px;width:40%;text-align:right;">Employee signature</div></div></div>';
    }

    function printHtml(title, body) {
        var old = el('wdpy-print-frame'); if (old) old.remove();
        var f = document.createElement('iframe');
        f.id = 'wdpy-print-frame';
        f.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0;';
        document.body.appendChild(f);
        var d = f.contentWindow.document;
        d.open();
        d.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>@page{size:A4;margin:12mm}body{margin:0;background:#fff}.page{page-break-after:always;border:none!important}.page:last-child{page-break-after:auto}</style></head><body>' + body + '</body></html>');
        d.close();
        setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { alert('Could not open the print window.'); } }, 450);
    }
    function loadPdfLib() {
        if (typeof html2pdf !== 'undefined') return Promise.resolve();
        if (typeof loadHtml2PdfLibrary === 'function') return loadHtml2PdfLibrary();
        return new Promise(function (res, rej) {
            var s = document.createElement('script');
            s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
            s.onload = res; s.onerror = function () { rej(new Error('Could not load the PDF library. Check your internet connection.')); };
            document.head.appendChild(s);
        });
    }
    function downloadPayslipPdf(run, line, draft) {
        var holder = document.createElement('div');
        holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:720px;background:#fff;';
        holder.innerHTML = payslipHtml(run, line, draft);
        document.body.appendChild(holder);
        var fname = 'Payslip-' + String(line.name).replace(/[^\w]+/g, '_') + '-' + run.month + '.pdf';
        return loadPdfLib().then(function () {
            return html2pdf().from(holder.firstElementChild).set({ margin: 8, filename: fname, image: { type: 'jpeg', quality: 0.98 }, html2canvas: { scale: 2 }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' } }).save();
        }).catch(function (e) { alert((e && e.message) || 'Could not create the PDF. Use Print instead.'); })
          .then(function () { holder.remove(); });
    }
    function downloadCsv(name, rows) {
        var csv = rows.map(function (r) { return r.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n');
        var blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }
    function registerCsv(run) {
        var rows = [['Employee', 'Position', 'Branch', 'Basic', 'Allowances', 'Overtime', 'Bonus', 'Gross pay', 'Deductions', 'Advance repayment', 'Net pay']];
        runLines(run).forEach(function (l) { rows.push([l.name, l.position, branchName(l.branchId), l.basic, l.allowTotal, l.overtimeTotal, l.bonusTotal, l.gross, l.recTotal + l.dedTotal, l.advanceRepay, l.net]); });
        var t = run.totals || totalsOf(runLines(run));
        rows.push(['TOTAL', '', '', '', '', '', '', t.gross, '', '', t.net]);
        downloadCsv('Payroll-' + run.month + '.csv', rows);
    }

    // ---------- screens ----------
    function pyInit() {
        var root = el('wdpy-root');
        if (!root) return;
        root.innerHTML = '<div class="wdx-card" style="margin-top:4px;"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">' +
            '<div><h2 style="margin:0;">💰 Payroll</h2><div class="wdx-sub">Salaries, allowances, bonuses, deductions, advances, overtime and payslips. Visible to the Admin and Manager only.</div></div>' +
            '<button type="button" class="wdx-btn" data-pyact="reload">🔄 Refresh</button></div></div>' +
            '<div class="wdx-tabs">' + [['run', '▶ Run payroll'], ['employees', '👥 Employees'], ['adjust', '➕ Bonuses & deductions'], ['advances', '🏦 Advances'], ['history', '🧾 History & payslips']]
                .map(function (t) { return '<button type="button" class="wdx-tab" data-pytab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div><div id="wdpy-body"></div>';
        root.addEventListener('click', pyClick);
        root.addEventListener('change', pyChange);
        pyLoad();
    }

    function pyRender() {
        var root = el('wdpy-root');
        if (!root) return;
        var body = el('wdpy-body');
        root.querySelectorAll('[data-pytab]').forEach(function (b) { b.className = 'wdx-tab' + (b.getAttribute('data-pytab') === PY.tab ? ' active' : ''); });
        if (!PY.loaded) {
            body.innerHTML = PY.error ? '<div class="wdx-card" style="color:#b91c1c;">Could not load payroll (' + esc(PY.error) + '). If this says PERMISSION_DENIED, your Firebase rules do not yet allow your role to read the payroll section. Tap Refresh to try again.</div>'
                : '<div class="wdx-card"><span class="wdx-spin">⏳</span> Loading payroll…</div>';
            return;
        }
        var fn = { run: tabRun, employees: tabEmployees, adjust: tabAdjust, advances: tabAdvances, history: tabHistory }[PY.tab] || tabRun;
        body.innerHTML = (PY.error ? '<div class="wdx-card" style="color:#b91c1c;">' + esc(PY.error) + '</div>' : '') + fn();
    }

    function empOptions(selected) {
        return pyEmployees().map(function (e) { return '<option value="' + esc(e.id) + '"' + (e.id === selected ? ' selected' : '') + '>' + esc(e.name) + '</option>'; }).join('');
    }

    function tabRun() {
        var month = PY.month, run = PY.data.runs[month], paid = run && run.status === 'paid';
        var lines = paid ? runLines(run) : activeEmployees().map(function (e) { return computeLine(e, month); });
        var T = totalsOf(lines);
        var manual = PY.salaryExp.filter(function (x) { return !x.auto && monthKeyOf(new Date(x.ms)) === month; }).reduce(function (s, x) { return s + x.amount; }, 0);
        var warn = (!paid && manual > 0) ? '<div class="wdx-card" style="background:#fffbeb;border-color:#fde68a;color:#92400e;font-size:13px;">⚠️ ' + money(manual) + ' was already recorded for ' + esc(monthLabel(month)) + ' as a "' + SALARY_CAT + '" expense on the Expenses page. Processing payroll adds another expense, so delete the old one to avoid counting it twice.</div>' : '';
        var status = paid ? '<span class="wdx-pill" style="background:#dcfce7;color:#166534;">Paid ' + esc(fmtDate(new Date(run.paidAt).getTime())) + ' · ' + esc(run.method || '') + ' · by ' + esc(run.paidBy || '') + '</span>' : '<span class="wdx-pill" style="background:#fef3c7;color:#b45309;">Draft: not yet paid</span>';
        var tbl = lines.length ? tableWrap('<thead><tr><th>Employee</th><th class="num">Basic</th><th class="num">Allowances</th><th class="num">Overtime</th><th class="num">Bonus</th><th class="num">Gross</th><th class="num">Deductions</th><th class="num">Net pay</th><th></th></tr></thead><tbody>' +
            lines.map(function (l) {
                return '<tr><td><b>' + esc(l.name) + '</b><div class="wdx-sub">' + esc(l.position || '') + '</div></td><td class="num">' + money(l.basic) + '</td><td class="num">' + money(l.allowTotal) + '</td><td class="num">' + money(l.overtimeTotal) + '</td><td class="num">' + money(l.bonusTotal) + '</td><td class="num">' + money(l.gross) +
                    '</td><td class="num">' + money(l.deductions) + '</td><td class="num" style="font-weight:800;color:' + (l.net < 0 ? '#b91c1c' : '#166534') + ';">' + money(l.net) + '</td><td><button class="wdx-btn small" data-pyact="payslip" data-emp="' + esc(l.empId) + '" data-month="' + esc(month) + '">' + (paid ? 'Payslip' : 'Preview') + '</button></td></tr>';
            }).join('') + '<tr class="total"><td>TOTAL (' + T.count + ')</td><td></td><td></td><td></td><td></td><td class="num">' + money(T.gross) + '</td><td class="num">' + money(T.deductions) + '</td><td class="num">' + money(T.net) + '</td><td></td></tr></tbody>')
            : '<div class="wdx-sub" style="padding:10px 0;">No active employees yet. Open the Employees tab to add them, or import your existing staff.</div>';
        var acts = paid ? '<button class="wdx-btn danger" data-pyact="reopen" data-month="' + esc(month) + '">↩ Reopen (undo payment)</button> <button class="wdx-btn" data-pyact="csv" data-month="' + esc(month) + '">⬇ Payroll register (CSV)</button> <button class="wdx-btn" data-pyact="printall" data-month="' + esc(month) + '">🖨 Print all payslips</button>'
            : '<button class="wdx-btn primary" data-pyact="process"' + (lines.length ? '' : ' disabled') + '>✅ Process payroll & mark as paid</button> <button class="wdx-btn" data-pyact="printall" data-month="' + esc(month) + '"' + (lines.length ? '' : ' disabled') + '>🖨 Print draft payslips</button>';
        return warn + '<div class="wdx-card"><div class="wdx-row" style="align-items:end;"><div><label class="wdx-lab" style="margin-top:0;">Payroll month</label><input type="month" class="wdx-input" id="wdpy-month" data-pymonth="1" value="' + esc(month) + '"></div><div style="padding-bottom:4px;">' + status + '</div></div></div>' +
            '<div class="wdx-grid">' + kpi('Gross pay', money(T.gross), T.count + ' employee(s)') + kpi('Deductions & advance repayments', money(T.deductions), '') + kpi('Net pay to employees', money(T.net), paid ? 'Paid' : 'To pay', '#166534') + '</div>' +
            '<div class="wdx-card">' + tbl + '<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">' + acts + '</div>' +
            '<div class="wdx-sub" style="margin-top:8px;line-height:1.5;">Gross pay = basic + allowances + overtime + bonuses. Net pay = gross minus deductions and salary-advance repayments. Marking the month as paid records ONE "' + SALARY_CAT + '" expense per branch for the gross pay, so your profit reports include it automatically.</div></div>';
    }

    function tabEmployees() {
        var list = pyEmployees();
        var rows = list.length ? list.map(function (e) {
            var al = listOf(e.allowances).reduce(function (s, a) { return s + num(a.amount); }, 0), inactive = String(e.status || 'active') === 'inactive';
            return '<div class="wdx-card" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;opacity:' + (inactive ? '.6' : '1') + ';"><div style="flex:1;min-width:180px;"><div style="font-weight:800;font-size:15px;">' + esc(e.name) + (inactive ? ' <span class="wdx-pill" style="background:#e2e8f0;color:#475569;">Inactive</span>' : '') + '</div>' +
                '<div class="wdx-sub">' + esc(e.position || 'No position') + ' · ' + esc(branchName(e.branchId || 'main')) + '</div></div><div style="text-align:right;"><div style="font-weight:800;">' + money(e.salary) + ' <span class="wdx-sub">/ month</span></div><div class="wdx-sub">Allowances ' + money(al) + '</div></div>' +
                '<div><button class="wdx-btn small" data-pyact="editemp" data-id="' + esc(e.id) + '">Edit</button></div></div>';
        }).join('') : '<div class="wdx-card wdx-sub">No employees yet.</div>';
        var staffCount = Object.keys(PY.staff || {}).filter(function (k) { return PY.staff[k] && PY.staff[k].name && !pyEmployees().some(function (e) { return e.staffKey === k; }); }).length;
        return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;"><button class="wdx-btn primary" data-pyact="addemp">➕ Add employee</button>' +
            '<button class="wdx-btn" data-pyact="importstaff">⬇ Import from Staff list' + (staffCount ? ' (' + staffCount + ')' : '') + '</button></div>' + rows;
    }

    function tabAdjust() {
        var month = PY.month, paid = PY.data.runs[month] && PY.data.runs[month].status === 'paid';
        var A = PY.data.adjustments || {};
        var list = Object.keys(A).map(function (k) { return Object.assign({ id: k }, A[k]); }).filter(function (a) { return a.month === month; }).sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
        var rows = list.length ? tableWrap('<thead><tr><th>Employee</th><th>Type</th><th>Note</th><th class="num">Amount</th><th></th></tr></thead><tbody>' + list.map(function (a) {
            var e = empById(a.empId), tl = { bonus: 'Bonus', deduction: 'Deduction', overtime: 'Overtime' + (a.hours ? ' (' + a.hours + ' hrs)' : '') }[a.type] || a.type;
            return '<tr><td>' + esc(e ? e.name : 'Removed employee') + '</td><td>' + esc(tl) + '</td><td>' + esc(a.note || '') + '</td><td class="num">' + money(a.amount) + '</td><td>' + (paid ? '' : '<button class="wdx-btn small danger" data-pyact="deladj" data-id="' + esc(a.id) + '">Delete</button>') + '</td></tr>';
        }).join('') + '</tbody>') : '<div class="wdx-sub">Nothing added for this month yet.</div>';
        return '<div class="wdx-card"><div class="wdx-h">Add a bonus, deduction or overtime</div>' + (paid ? '<div class="wdx-sub" style="color:#b45309;">This month is already paid. Reopen it on the Run payroll tab to change it.</div>' :
            '<div class="wdx-row"><div><label class="wdx-lab">Month</label><input type="month" class="wdx-input" id="wdpy-month2" data-pymonth="1" value="' + esc(month) + '"></div><div><label class="wdx-lab">Employee</label><select class="wdx-input" id="wdpy-a-emp" data-pyemp="1">' + empOptions() + '</select></div>' +
            '<div><label class="wdx-lab">Type</label><select class="wdx-input" id="wdpy-a-type" data-pytype="1"><option value="bonus">Bonus</option><option value="deduction">Deduction</option><option value="overtime">Overtime</option></select></div></div>' +
            '<div class="wdx-row" id="wdpy-a-fields"><div><label class="wdx-lab">Amount (₦)</label><input type="number" class="wdx-input" id="wdpy-a-amount" min="0" step="0.01"></div>' +
            '<div id="wdpy-a-ot" style="display:none;"><label class="wdx-lab">Overtime hours</label><input type="number" class="wdx-input" id="wdpy-a-hours" min="0" step="0.5"></div>' +
            '<div id="wdpy-a-ot2" style="display:none;"><label class="wdx-lab">Rate per hour (₦)</label><input type="number" class="wdx-input" id="wdpy-a-rate" min="0" step="0.01"></div>' +
            '<div><label class="wdx-lab">Note (optional)</label><input type="text" class="wdx-input" id="wdpy-a-note" maxlength="80"></div></div>' +
            '<div style="margin-top:12px;"><button class="wdx-btn primary" data-pyact="addadj">Add</button></div>') + '</div>' +
            '<div class="wdx-card"><div class="wdx-h">' + esc(monthLabel(month)) + '</div>' + rows + '</div>';
    }

    function tabAdvances() {
        var A = PY.data.advances || {};
        var list = Object.keys(A).map(function (k) { return Object.assign({ id: k }, A[k]); }).sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
        var rows = list.length ? tableWrap('<thead><tr><th>Employee</th><th>Date</th><th class="num">Advance</th><th class="num">Repay / month</th><th class="num">Balance</th><th>Status</th><th></th></tr></thead><tbody>' + list.map(function (a) {
            var e = empById(a.empId), open = num(a.balance) > 0, untouched = num(a.balance) === num(a.amount);
            return '<tr><td>' + esc(e ? e.name : 'Removed employee') + '</td><td>' + esc(String(a.date || '').slice(0, 10)) + '</td><td class="num">' + money(a.amount) + '</td><td class="num">' + money(a.repayPerMonth || a.amount) + '</td><td class="num" style="font-weight:700;color:' + (open ? '#b91c1c' : '#166534') + ';">' + money(a.balance) + '</td><td><span class="wdx-pill" style="background:' + (open ? '#fef3c7' : '#dcfce7') + ';color:' + (open ? '#b45309' : '#166534') + ';">' + (open ? 'Open' : 'Cleared') + '</span></td><td>' + (untouched ? '<button class="wdx-btn small danger" data-pyact="deladv" data-id="' + esc(a.id) + '">Delete</button>' : '') + '</td></tr>';
        }).join('') + '</tbody>') : '<div class="wdx-sub">No salary advances yet.</div>';
        return '<div class="wdx-card"><div class="wdx-h">Give a salary advance</div><div class="wdx-row"><div><label class="wdx-lab">Employee</label><select class="wdx-input" id="wdpy-v-emp">' + empOptions() + '</select></div>' +
            '<div><label class="wdx-lab">Amount (₦)</label><input type="number" class="wdx-input" id="wdpy-v-amount" min="0" step="0.01"></div><div><label class="wdx-lab">Repay per month (₦)</label><input type="number" class="wdx-input" id="wdpy-v-repay" min="0" step="0.01" placeholder="Blank = all next month"></div>' +
            '<div><label class="wdx-lab">Date given</label><input type="date" class="wdx-input" id="wdpy-v-date" value="' + new Date().toISOString().slice(0, 10) + '"></div><div><label class="wdx-lab">Note</label><input type="text" class="wdx-input" id="wdpy-v-note" maxlength="80"></div></div>' +
            '<div style="margin-top:12px;"><button class="wdx-btn primary" data-pyact="addadv">Give advance</button></div><div class="wdx-sub" style="margin-top:8px;">The repayment is taken out of the employee\'s pay automatically in each payroll run until the balance is zero. An advance is not an expense: it is money lent to the employee.</div></div>' +
            '<div class="wdx-card">' + rows + '</div>';
    }

    function tabHistory() {
        var runs = Object.keys(PY.data.runs || {}).map(function (k) { return PY.data.runs[k]; }).filter(function (r) { return r && r.status === 'paid'; }).sort(function (a, b) { return b.month.localeCompare(a.month); });
        var f = PY.histEmp || '';
        var main;
        if (f) {
            var rows = [];
            runs.forEach(function (r) { var l = (r.lines || {})[f]; if (l) rows.push({ run: r, line: l }); });
            main = rows.length ? tableWrap('<thead><tr><th>Month</th><th>Paid on</th><th class="num">Gross</th><th class="num">Deductions</th><th class="num">Net pay</th><th></th></tr></thead><tbody>' + rows.map(function (x) {
                return '<tr><td>' + esc(monthLabel(x.run.month)) + '</td><td>' + esc(fmtDate(new Date(x.run.paidAt).getTime())) + '</td><td class="num">' + money(x.line.gross) + '</td><td class="num">' + money(x.line.deductions) + '</td><td class="num"><b>' + money(x.line.net) + '</b></td><td><button class="wdx-btn small" data-pyact="payslip" data-emp="' + esc(f) + '" data-month="' + esc(x.run.month) + '">Payslip</button></td></tr>';
            }).join('') + '</tbody>') : '<div class="wdx-sub">No payments to this employee yet.</div>';
        } else {
            main = runs.length ? tableWrap('<thead><tr><th>Month</th><th class="num">Employees</th><th class="num">Gross</th><th class="num">Deductions</th><th class="num">Net paid</th><th>Method</th><th>Paid on</th><th>By</th><th></th></tr></thead><tbody>' + runs.map(function (r) {
                var t = r.totals || totalsOf(runLines(r));
                return '<tr><td><b>' + esc(monthLabel(r.month)) + '</b></td><td class="num">' + t.count + '</td><td class="num">' + money(t.gross) + '</td><td class="num">' + money(t.deductions) + '</td><td class="num"><b>' + money(t.net) + '</b></td><td>' + esc(r.method || '') + '</td><td>' + esc(fmtDate(new Date(r.paidAt).getTime())) + '</td><td>' + esc(r.paidBy || '') + '</td><td><button class="wdx-btn small" data-pyact="openrun" data-month="' + esc(r.month) + '">Open</button></td></tr>';
            }).join('') + '</tbody>') : '<div class="wdx-sub">No payroll has been paid yet.</div>';
        }
        return '<div class="wdx-card"><div class="wdx-row" style="align-items:end;"><div><label class="wdx-lab" style="margin-top:0;">Show payments for</label><select class="wdx-input" id="wdpy-h-emp" data-pyhist="1"><option value="">All employees (by month)</option>' + empOptions(f) + '</select></div></div></div><div class="wdx-card">' + main + '</div>';
    }

    // ---------- events ----------
    function pyChange(e) {
        var t = e.target;
        if (t.hasAttribute('data-pymonth')) { if (t.value) { PY.month = t.value; pyRender(); } return; }
        if (t.hasAttribute('data-pyhist')) { PY.histEmp = t.value; pyRender(); return; }
        if (t.hasAttribute('data-pytype') || t.hasAttribute('data-pyemp')) {
            var type = el('wdpy-a-type').value, ot = type === 'overtime';
            el('wdpy-a-ot').style.display = ot ? 'block' : 'none'; el('wdpy-a-ot2').style.display = ot ? 'block' : 'none';
            if (ot) { var emp = empById(el('wdpy-a-emp').value); el('wdpy-a-rate').value = emp ? (num(emp.overtimeRate) || r2(num(emp.salary) / 176 * 1.5)) : ''; }
        }
    }

    function pyClick(e) {
        var b = e.target.closest ? e.target.closest('[data-pytab],[data-pyact]') : null;
        if (!b) return;
        if (!canPayroll()) { alert('Access Restricted: only the Admin and Manager can use Payroll.'); return; }
        if (b.hasAttribute('data-pytab')) { PY.tab = b.getAttribute('data-pytab'); pyRender(); return; }
        var act = b.getAttribute('data-pyact'), month = b.getAttribute('data-month') || PY.month, id = b.getAttribute('data-id');
        var refresh = function () { BH.at = 0; return pyLoad(); };
        var fail = function (er) { alert('Could not save: ' + ((er && (er.code || er.message)) || 'unknown error')); };
        if (act === 'reload') { pyLoad(); return; }
        if (act === 'addemp') { employeeModal(null); return; }
        if (act === 'editemp') { employeeModal(id); return; }
        if (act === 'importstaff') { importStaff().then(refresh).catch(fail); return; }
        if (act === 'process') { processModal(); return; }
        if (act === 'reopen') {
            if (confirm('Reopen ' + monthLabel(month) + '?\n\nThis deletes the payroll expense it created, restores advance balances and turns the month back into a draft. Payment history for this month will be removed.')) pyReopen(month).then(refresh).catch(fail);
            return;
        }
        if (act === 'payslip') {
            var run = PY.data.runs[month], paid = run && run.status === 'paid', line;
            if (paid) line = (run.lines || {})[b.getAttribute('data-emp')];
            else { var em = empById(b.getAttribute('data-emp')); line = em && computeLine(em, month); run = { month: month, paidBy: whoAmI() }; }
            if (line) payslipModal(run, line, !paid);
            return;
        }
        if (act === 'csv') { var r1 = PY.data.runs[month]; if (r1) registerCsv(r1); return; }
        if (act === 'printall') {
            var r2_ = PY.data.runs[month], paid2 = r2_ && r2_.status === 'paid', ls, rr;
            if (paid2) { ls = runLines(r2_); rr = r2_; } else { ls = activeEmployees().map(function (em) { return computeLine(em, month); }); rr = { month: month, paidBy: whoAmI() }; }
            printHtml('Payslips ' + month, ls.map(function (l) { return payslipHtml(rr, l, !paid2); }).join(''));
            return;
        }
        if (act === 'openrun') { runModal(month); return; }
        if (act === 'addadj') { addAdjustment().then(refresh).catch(fail); return; }
        if (act === 'deladj') { if (confirm('Delete this entry?')) baseRef().child('payroll/adjustments/' + id).remove().then(refresh).catch(fail); return; }
        if (act === 'addadv') { addAdvance().then(refresh).catch(fail); return; }
        if (act === 'deladv') { if (confirm('Delete this advance?')) baseRef().child('payroll/advances/' + id).remove().then(refresh).catch(fail); return; }
    }

    // ---------- actions ----------
    function addAdjustment() {
        var empId = el('wdpy-a-emp') && el('wdpy-a-emp').value, type = el('wdpy-a-type').value, note = el('wdpy-a-note').value.trim();
        var month = PY.month, amount = num(el('wdpy-a-amount').value), hours = 0;
        if (!empId) { alert('Add an employee first.'); return Promise.reject(new Error('no employee')); }
        if (type === 'overtime') { hours = num(el('wdpy-a-hours').value); var rate = num(el('wdpy-a-rate').value); amount = r2(hours * rate); if (hours <= 0 || rate <= 0) { alert('Enter the overtime hours and the rate per hour.'); return Promise.reject(new Error('invalid')); } }
        if (amount <= 0) { alert('Enter an amount greater than zero.'); return Promise.reject(new Error('invalid')); }
        var rec = { empId: empId, type: type, month: month, amount: amount, note: note, createdAt: new Date().toISOString(), createdBy: whoAmI() };
        if (hours) rec.hours = hours;
        return baseRef().child('payroll/adjustments').push().set(rec);
    }
    function addAdvance() {
        var empId = el('wdpy-v-emp') && el('wdpy-v-emp').value, amount = num(el('wdpy-v-amount').value), repay = num(el('wdpy-v-repay').value);
        if (!empId) { alert('Add an employee first.'); return Promise.reject(new Error('no employee')); }
        if (amount <= 0) { alert('Enter the advance amount.'); return Promise.reject(new Error('invalid')); }
        var date = el('wdpy-v-date').value || new Date().toISOString().slice(0, 10);
        return baseRef().child('payroll/advances').push().set({ empId: empId, amount: amount, balance: amount, repayPerMonth: repay > 0 ? repay : amount, date: date, note: el('wdpy-v-note').value.trim(), status: 'open', createdBy: whoAmI(), createdAt: new Date().toISOString() });
    }
    function importStaff() {
        var have = {}; pyEmployees().forEach(function (e) { if (e.staffKey) have[e.staffKey] = true; });
        var updates = {}, n = 0, base = baseRef();
        Object.keys(PY.staff || {}).forEach(function (k) {
            var s = PY.staff[k];
            if (!s || !s.name || have[k]) return;
            updates['payroll/employees/' + base.child('payroll/employees').push().key] = { name: s.name, position: s.role || '', branchId: s.branchId || 'main', staffKey: k, salary: 0, status: 'active', createdAt: new Date().toISOString() };
            n++;
        });
        if (!n) { alert('All your staff are already in Payroll.'); return Promise.resolve(); }
        return base.update(updates).then(function () { alert(n + ' staff member(s) imported. Open each one to set the salary.'); });
    }

    // ---------- modals ----------
    function rowsEditor(id, title, items, ph) {
        var one = function (it) { return '<div class="wdx-row wdpy-rr" style="margin-top:6px;"><input type="text" class="wdx-input wdpy-rn" placeholder="' + ph + '" value="' + esc(it.name || '') + '"><input type="number" class="wdx-input wdpy-ra" min="0" step="0.01" placeholder="₦ per month" value="' + esc(it.amount || '') + '"><button type="button" class="wdx-btn small danger" style="flex:0 0 auto;min-width:0;" onclick="this.parentNode.remove()">✕</button></div>'; };
        return '<label class="wdx-lab">' + title + '</label><div id="' + id + '">' + listOf(items).map(one).join('') + '</div><button type="button" class="wdx-btn small" style="margin-top:6px;" data-addrow="' + id + '" data-ph="' + esc(ph) + '">+ Add</button>';
    }
    function readRows(id) {
        var out = [];
        document.querySelectorAll('#' + id + ' .wdpy-rr').forEach(function (r) { var n = r.querySelector('.wdpy-rn').value.trim(), a = num(r.querySelector('.wdpy-ra').value); if (n && a > 0) out.push({ name: n, amount: a }); });
        return out;
    }

    function employeeModal(id) {
        var e = id ? empById(id) : {};
        var branches = (typeof branchesCache !== 'undefined' && branchesCache) ? Object.keys(branchesCache) : ['main'];
        if (!branches.length) branches = ['main'];
        var bopts = branches.map(function (b) { return '<option value="' + esc(b) + '"' + ((e.branchId || 'main') === b ? ' selected' : '') + '>' + esc(branchName(b)) + '</option>'; }).join('');
        var m = openModal('<h3 style="margin:0 0 6px;">' + (id ? 'Edit employee' : 'Add employee') + '</h3>' +
            '<div class="wdx-row"><div><label class="wdx-lab">Full name *</label><input class="wdx-input" id="wdpy-e-name" value="' + esc(e.name || '') + '"></div><div><label class="wdx-lab">Position</label><input class="wdx-input" id="wdpy-e-pos" value="' + esc(e.position || '') + '" placeholder="e.g. Cashier"></div></div>' +
            '<div class="wdx-row"><div><label class="wdx-lab">Branch</label><select class="wdx-input" id="wdpy-e-branch">' + bopts + '</select></div><div><label class="wdx-lab">Monthly basic salary (₦) *</label><input type="number" class="wdx-input" id="wdpy-e-salary" min="0" step="0.01" value="' + esc(e.salary || '') + '"></div>' +
            '<div><label class="wdx-lab">Overtime rate per hour (₦)</label><input type="number" class="wdx-input" id="wdpy-e-ot" min="0" step="0.01" value="' + esc(e.overtimeRate || '') + '" placeholder="Blank = salary ÷ 176 × 1.5"></div></div>' +
            rowsEditor('wdpy-allow', 'Monthly allowances (transport, housing, etc.)', e.allowances, 'Allowance name') + rowsEditor('wdpy-ded', 'Regular monthly deductions (pension, tax, etc.)', e.deductions, 'Deduction name') +
            '<div class="wdx-row"><div><label class="wdx-lab">Bank name</label><input class="wdx-input" id="wdpy-e-bank" value="' + esc(e.bankName || '') + '"></div><div><label class="wdx-lab">Account number</label><input class="wdx-input" id="wdpy-e-acct" value="' + esc(e.bankAccount || '') + '"></div></div>' +
            '<div class="wdx-row"><div><label class="wdx-lab">Phone</label><input class="wdx-input" id="wdpy-e-phone" value="' + esc(e.phone || '') + '"></div><div><label class="wdx-lab">Status</label><select class="wdx-input" id="wdpy-e-status"><option value="active"' + (String(e.status || 'active') === 'active' ? ' selected' : '') + '>Active</option><option value="inactive"' + (String(e.status) === 'inactive' ? ' selected' : '') + '>Inactive (left / suspended)</option></select></div></div>' +
            '<div style="display:flex;gap:8px;margin-top:16px;"><button class="wdx-btn primary" id="wdpy-e-save" style="flex:1;">Save employee</button><button class="wdx-btn" id="wdpy-e-cancel">Cancel</button></div>');
        m.addEventListener('click', function (ev) {
            var ar = ev.target.closest ? ev.target.closest('[data-addrow]') : null;
            if (ar) { var host = el(ar.getAttribute('data-addrow')), tmp = document.createElement('div'); tmp.innerHTML = rowsEditor('x', '', [{}], ar.getAttribute('data-ph')); host.appendChild(tmp.querySelector('.wdpy-rr')); }
        });
        el('wdpy-e-cancel').onclick = closeModal;
        el('wdpy-e-save').onclick = function () {
            var name = el('wdpy-e-name').value.trim(), salary = num(el('wdpy-e-salary').value);
            if (!name) { alert('Enter the employee name.'); return; }
            if (salary < 0) { alert('The salary cannot be negative.'); return; }
            var data = { name: name, position: el('wdpy-e-pos').value.trim(), branchId: el('wdpy-e-branch').value || 'main', salary: salary, overtimeRate: num(el('wdpy-e-ot').value),
                allowances: readRows('wdpy-allow'), deductions: readRows('wdpy-ded'), bankName: el('wdpy-e-bank').value.trim(), bankAccount: el('wdpy-e-acct').value.trim(), phone: el('wdpy-e-phone').value.trim(), status: el('wdpy-e-status').value };
            var ref = baseRef().child('payroll/employees');
            var p = id ? ref.child(id).update(data) : ref.push().set(Object.assign({ createdAt: new Date().toISOString() }, data));
            p.then(function () { closeModal(); BH.at = 0; pyLoad(); }).catch(function (er) { alert('Could not save: ' + ((er && (er.code || er.message)) || 'unknown error')); });
        };
    }

    function processModal() {
        var month = PY.month, lines = activeEmployees().map(function (e) { return computeLine(e, month); }), T = totalsOf(lines);
        if (!lines.length) { alert('There are no active employees to pay.'); return; }
        var neg = lines.filter(function (l) { return l.net < 0; });
        var m = openModal('<h3 style="margin:0 0 6px;">Process payroll: ' + esc(monthLabel(month)) + '</h3>' +
            '<div class="wdx-grid" style="margin-top:8px;">' + kpi('Employees', String(T.count), '') + kpi('Gross pay', money(T.gross), '') + kpi('Net pay', money(T.net), 'Deductions ' + money(T.deductions), '#166534') + '</div>' +
            (neg.length ? '<div class="wdx-card" style="background:#fef2f2;color:#991b1b;font-size:13px;">⚠️ ' + neg.map(function (l) { return esc(l.name); }).join(', ') + ' would have a negative net pay. Fix their deductions or advance repayment first.</div>' : '') +
            '<div class="wdx-row"><div><label class="wdx-lab">Paid by</label><select class="wdx-input" id="wdpy-p-method"><option>Bank transfer</option><option>Cash</option></select></div><div><label class="wdx-lab">Payment date</label><input type="date" class="wdx-input" id="wdpy-p-date" value="' + new Date().toISOString().slice(0, 10) + '"></div></div>' +
            '<label class="wdx-lab">Note (optional)</label><input class="wdx-input" id="wdpy-p-note" maxlength="100">' +
            '<div class="wdx-sub" style="margin-top:10px;line-height:1.5;">This locks the month, takes advance repayments off the advance balances, and adds a "' + SALARY_CAT + '" expense of ' + money(T.gross) + ' (gross pay) to your Expenses, split by branch.</div>' +
            '<div style="display:flex;gap:8px;margin-top:14px;"><button class="wdx-btn primary" id="wdpy-p-ok" style="flex:1;"' + (neg.length ? ' disabled' : '') + '>Confirm & mark as paid</button><button class="wdx-btn" id="wdpy-p-cancel">Cancel</button></div>');
        el('wdpy-p-cancel').onclick = closeModal;
        el('wdpy-p-ok').onclick = function () {
            var ok = el('wdpy-p-ok'); ok.disabled = true; ok.textContent = 'Saving…';
            pyProcess(month, el('wdpy-p-method').value, el('wdpy-p-date').value || new Date().toISOString().slice(0, 10), el('wdpy-p-note').value.trim())
                .then(function () { closeModal(); BH.at = 0; PY.tab = 'history'; return pyLoad(); })
                .catch(function (er) { ok.disabled = false; ok.textContent = 'Confirm & mark as paid'; alert('Could not process payroll: ' + ((er && (er.code || er.message)) || 'unknown error')); });
        };
    }

    function payslipModal(run, line, draft) {
        var m = openModal('<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;"><button class="wdx-btn primary" id="wdpy-s-pdf">⬇ Download PDF</button><button class="wdx-btn" id="wdpy-s-print">🖨 Print</button><button class="wdx-btn" id="wdpy-s-close" style="margin-left:auto;">Close</button></div>' + payslipHtml(run, line, draft));
        el('wdpy-s-close').onclick = closeModal;
        el('wdpy-s-print').onclick = function () { printHtml('Payslip ' + line.name, payslipHtml(run, line, draft)); };
        el('wdpy-s-pdf').onclick = function () { var b = el('wdpy-s-pdf'); b.disabled = true; b.textContent = 'Preparing…'; downloadPayslipPdf(run, line, draft).then(function () { if (el('wdpy-s-pdf')) { b.disabled = false; b.textContent = '⬇ Download PDF'; } }); };
    }

    function runModal(month) {
        var run = PY.data.runs[month]; if (!run) return;
        var lines = runLines(run), T = run.totals || totalsOf(lines);
        var m = openModal('<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;"><h3 style="margin:0;">' + esc(monthLabel(month)) + '</h3><button class="wdx-btn" id="wdpy-r-close">Close</button></div>' +
            '<div class="wdx-sub" style="margin:4px 0 10px;">Paid ' + esc(fmtDate(new Date(run.paidAt).getTime())) + ' · ' + esc(run.method || '') + ' · by ' + esc(run.paidBy || '') + '</div>' +
            tableWrap('<thead><tr><th>Employee</th><th class="num">Gross</th><th class="num">Deductions</th><th class="num">Net pay</th><th></th></tr></thead><tbody>' + lines.map(function (l) {
                return '<tr><td>' + esc(l.name) + '</td><td class="num">' + money(l.gross) + '</td><td class="num">' + money(l.deductions) + '</td><td class="num"><b>' + money(l.net) + '</b></td><td><button class="wdx-btn small" data-slip="' + esc(l.empId) + '">Payslip</button></td></tr>';
            }).join('') + '<tr class="total"><td>TOTAL</td><td class="num">' + money(T.gross) + '</td><td class="num">' + money(T.deductions) + '</td><td class="num">' + money(T.net) + '</td><td></td></tr></tbody>') +
            '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;"><button class="wdx-btn" id="wdpy-r-csv">⬇ Payroll register (CSV)</button><button class="wdx-btn" id="wdpy-r-print">🖨 Print all payslips</button></div>');
        el('wdpy-r-close').onclick = closeModal;
        el('wdpy-r-csv').onclick = function () { registerCsv(run); };
        el('wdpy-r-print').onclick = function () { printHtml('Payslips ' + month, lines.map(function (l) { return payslipHtml(run, l, false); }).join('')); };
        m.addEventListener('click', function (ev) { var s = ev.target.closest ? ev.target.closest('[data-slip]') : null; if (s) payslipModal(run, run.lines[s.getAttribute('data-slip')], false); });
    }

    // =====================================================================
    // START-UP
    // =====================================================================
    function start() { try { decorateSidebar(); } catch (e) {} }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
    window.addEventListener('load', function () { try { decorateSidebar(); } catch (e) {} });

    // Handy for testing from the browser console
    window.wdBusinessHealthRefresh = function () { return bhLoad(true); };

    console.log('Wise Decision business-health-payroll-patch.js v1 loaded');
})();
