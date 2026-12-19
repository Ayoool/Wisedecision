// ==================== WISE DECISION SUPERMARKET STAGE 3 PATCH v1 ====================
// Load AFTER supermarket-pro-patch.js (v3) and supermarket-stage2-patch.js (v2), with defer.
// Only acts for stores whose storeType is "supermarket".
//
//   STOCK CONTROL   (Admin / Manager)   tabs:
//       Count         physical stock count by category, variance in pieces and naira, apply, reconciliation report (CSV)
//       Write-off     damaged / expired / spoiled / loss, with reason; expired products list
//       Movements     full history of one product: sales, refunds, deliveries, counts, write-offs, transfers
//   PURCHASE ORDERS (Admin / Manager)   create (or suggest from low stock), print, mark sent, receive against it, cancel
//   PROMOTIONS      (Admin / Manager)   % off or ₦ off, on all products / a category / one product, with dates.
//                                       Applied automatically at the checkout (the cashier can still change the discount).
//   BARCODE LABELS  (Admin / Manager)   print labels for a product or unit, create in-store barcodes, label printer or A4 sheet
//   RETURNS         (Admin / Accountant) find a receipt and open the normal refund screen
//
// Data (new nodes, all under stores/<id>/):  stockAdjustments, stockCounts, purchaseOrders, promotions, counters/lastPoNumber
// Optional Firebase index (faster, not required):  "stockAdjustments": {".indexOn": ["date"]}

(function () {
    'use strict';
    if (window.__wdS3) return;
    window.__wdS3 = true;

    var VIEWS = { 'sm-stock-view': 'stock', 'sm-po-view': 'po', 'sm-promo-view': 'promo', 'sm-label-view': 'label', 'sm-return-view': 'ret' };
    var DAY = 86400000;

    // ---------- helpers ----------
    function el(i) { return document.getElementById(i); }
    function esc(s) { return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
    function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
    function money(n) { var v = r2(n); return (v < 0 ? '-' : '') + '₦' + Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 2 }); }
    function sid() { return typeof currentStoreId !== 'undefined' ? currentStoreId : null; }
    function br() { return (typeof currentBranch !== 'undefined' && currentBranch) ? currentBranch : 'main'; }
    function role() { return typeof currentUserRole !== 'undefined' ? String(currentUserRole || '') : ''; }
    function base() { return firebase.database().ref('stores/' + sid()); }
    function stockOf(p) { return num(p && (p.stock !== undefined ? p.stock : p.stockQty)); }
    function who() { var e = el('user-role-label'); return (e && e.textContent) || role() || 'Staff'; }
    function isSM() { return typeof window.wdIsSupermarket === 'function' && window.wdIsSupermarket(); }
    function canManage() { var r = role().toLowerCase(); return r === 'admin' || r === 'manager'; }
    function canReturn() { var r = role().toLowerCase(); return r === 'admin' || r === 'manager' || r === 'accountant'; }
    function unitsOf(it) { return window.wdspUnitsOf(it); }
    function bdown(it, q) { return window.wdspBreakdown(it, q); }
    function branchName() { return typeof branchNameOf === 'function' ? branchNameOf(br()) : br(); }
    function nameOf(it) { return (it && (it.name || it.productName)) || 'Item'; }
    function costPP(it) { return num(it.costPrice) / (num(it.unitsPerPack) || 1); }
    function todayStr() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    function normCode(c) { c = String(c == null ? '' : c).trim().toUpperCase().replace(/\s+/g, ''); if (/^\d+$/.test(c)) c = c.replace(/^0+/, ''); return c; }
    function fmtDT(iso) { var d = new Date(iso); return isNaN(d.getTime()) ? '' : d.toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); }
    function toast(msg, bad) {
        var t = el('wdsp-toast');
        if (!t) { t = document.createElement('div'); t.id = 'wdsp-toast'; document.body.appendChild(t); }
        t.className = bad ? 'bad' : ''; t.textContent = msg; t.style.display = 'block';
        clearTimeout(t._h); t._h = setTimeout(function () { t.style.display = 'none'; }, 3000);
    }
    function modal(html) {
        var m = el('wdsm3-modal'); if (m) m.remove();
        m = document.createElement('div'); m.id = 'wdsm3-modal'; m.className = 'wdsp-modal'; m.innerHTML = '<div>' + html + '</div>'; document.body.appendChild(m);
        m.addEventListener('click', function (e) { if (e.target === m || (e.target.getAttribute && e.target.getAttribute('data-close'))) m.remove(); });
        return m;
    }
    function csvOf(rows) { return rows.map(function (r) { return r.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n'); }
    function download(name, text) {
        var b = new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8;' }), a = document.createElement('a');
        a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }
    function printHtml(title, body, css) {
        var old = el('wdsm3-print'); if (old) old.remove();
        var f = document.createElement('iframe'); f.id = 'wdsm3-print'; f.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0;'; document.body.appendChild(f);
        var d = f.contentWindow.document; d.open(); d.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>' + (css || '') + '</style></head><body>' + body + '</body></html>'); d.close();
        setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { alert('Could not open the print window.'); } }, 500);
    }
    function openShell() {
        var ws = el('workspace-content'); if (!ws) return null;
        document.querySelectorAll('.view-section').forEach(function (x) { x.classList.remove('active'); });
        var w = el('dashboard-main-wrapper'); if (w) { w.classList.add('active'); w.style.display = 'block'; }
        injectStyle(); ws.innerHTML = '<div id="wdsm3-root"></div>'; return el('wdsm3-root');
    }

    // ---------- live product list shared by these screens ----------
    var IT = { items: {}, ref: null, ready: false, branch: null, on: false };
    var tmr = null, onChange = null;
    function loadItems() {
        detachItems(); var b = br(); IT.branch = b; IT.items = {}; IT.ready = false; IT.on = true;
        if (!inventoryCache[b]) inventoryCache[b] = {};
        var ref = base().child('inventory/' + b); IT.ref = ref;
        var up = function (s) { var v = s.val(); if (v && typeof v === 'object') { IT.items[s.key] = v; inventoryCache[b][s.key] = v; ping(); } };
        ref.on('child_added', up); ref.on('child_changed', up); ref.on('child_removed', function (s) { delete IT.items[s.key]; ping(); });
        ref.once('value').then(function () { IT.ready = true; ping(); });
    }
    function detachItems() { if (IT.ref) { try { IT.ref.off(); } catch (e) { /* ignore */ } IT.ref = null; } IT.on = false; onChange = null; }
    function ping() { if (tmr) return; tmr = setTimeout(function () { tmr = null; if (IT.on && onChange) onChange(); }, 120); }
    function findByBarcode(code) {
        var n = normCode(code), hit = null; if (!n) return null;
        Object.keys(IT.items).forEach(function (id) {
            var it = IT.items[id]; if (hit) return;
            if (it.barcode && normCode(it.barcode) === n) { var us = unitsOf(it), ui = 0; us.forEach(function (u, i) { if (u.factor === 1) ui = i; }); hit = { id: id, ui: ui }; return; }
            unitsOf(it).forEach(function (u, i) { if (!hit && u.barcode && normCode(u.barcode) === n) hit = { id: id, ui: i }; });
        });
        return hit;
    }
    function search(q, max) {
        q = String(q || '').toLowerCase().trim(); if (!q) return [];
        return Object.keys(IT.items).filter(function (id) { var it = IT.items[id]; return nameOf(it).toLowerCase().indexOf(q) !== -1 || String(it.barcode || '').indexOf(q) !== -1 || String(it.sku || '').toLowerCase().indexOf(q) !== -1; })
            .sort(function (a, b) { return nameOf(IT.items[a]).localeCompare(nameOf(IT.items[b])); }).slice(0, max || 8);
    }
    function pickRows(ids, act) { return ids.length ? ids.map(function (id) { var it = IT.items[id]; return '<div class="res" data-s3="' + act + '" data-id="' + esc(id) + '"><b>' + esc(nameOf(it)) + '</b> <span class="s3-s">stock ' + esc(bdown(it, stockOf(it))) + '</span></div>'; }).join('') : '<div class="res">No product found.</div>'; }

    // ---------- atomic stock change (+ batches) ----------
    function adjust(id, delta, type) {
        var ref = base().child('inventory/' + br() + '/' + id), info = { err: '' }, key = ref.child('batches').push().key;
        return ref.transaction(function (p) {
            if (p === null || typeof p !== 'object') { info.err = 'Product no longer exists'; return p; }
            info.err = ''; var before = stockOf(p), after = r2(before + delta);
            if (after < 0) { if (type === 'writeoff') { info.err = 'Not enough stock (only ' + before + ' pieces)'; return; } after = 0; }
            info.before = before; info.after = after; info.applied = r2(after - before); info.cost = costPP(p); info.name = nameOf(p);
            p.stock = after; p.stockQty = after;
            if (p.batches && Object.keys(p.batches).length) {
                if (info.applied < 0) {
                    var need = -info.applied, list = Object.keys(p.batches).map(function (k) { return { k: k, e: p.batches[k].expiry || '9999', q: num(p.batches[k].qty) }; }).filter(function (b) { return b.q > 0; }).sort(function (a, b) { return a.e < b.e ? -1 : (a.e > b.e ? 1 : 0); });
                    list.forEach(function (b) { if (need <= 1e-9) return; var t = Math.min(b.q, need); p.batches[b.k].qty = r2(b.q - t); need = r2(need - t); });
                } else if (info.applied > 0) p.batches[key] = { batchNo: 'Stock count', expiry: '', qty: info.applied, received: info.applied, receivedAt: new Date().toISOString(), by: who() };
                var ex = Object.keys(p.batches).map(function (k) { return p.batches[k]; }).filter(function (b) { return num(b.qty) > 0 && b.expiry; }).map(function (b) { return b.expiry; }).sort()[0] || '';
                p.expiry = ex; p.expiryDate = ex;
            }
            return p;
        }).then(function (res) {
            if (!res.committed) throw new Error(info.err || 'Stock could not be updated');
            IT.items[id] = res.snapshot.val(); if (inventoryCache[br()]) inventoryCache[br()][id] = IT.items[id]; return info;
        });
    }
    function logAdj(id, info, type, reason, note, extra) {
        var rec = { productId: id, name: info.name, branchId: br(), type: type, reason: reason || '', note: note || '', delta: info.applied, before: info.before, after: info.after, costPerPiece: Math.round(info.cost * 10000) / 10000, valueDelta: r2(info.applied * info.cost), by: who(), date: new Date().toISOString() };
        Object.keys(extra || {}).forEach(function (k) { rec[k] = extra[k]; });
        return base().child('stockAdjustments').push(rec).then(function () { return rec; });
    }

    // =====================================================================
    // STOCK CONTROL
    // =====================================================================
    var S = { tab: 'count', cat: 'all', q: '', counts: {}, snap: {}, wo: { id: '', reason: 'Damaged', ui: 0, qty: '', note: '', q: '' }, mv: { id: '', days: 30, q: '', rows: null, busy: false }, busy: false };
    function openStock() {
        var root = openShell(); if (!root) return;
        root.innerHTML = '<div class="s3-title"><h2>Stock Control</h2><div class="s3-s">Branch: <b>' + esc(branchName()) + '</b></div></div><div class="s3-tabs" id="s3-tabs">' + [['count', '🔢 Count'], ['writeoff', '🗑 Write-off'], ['moves', '📜 Movements']].map(function (t) { return '<button type="button" data-s3="tab" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div><div id="s3-body"></div>';
        bindStock(root); loadItems(); onChange = function () { if (S.tab === 'count' && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#s3-ctable'))) rCountTable(); }; rStock();
    }
    function rStock() {
        document.querySelectorAll('#s3-tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-t') === S.tab); });
        var b = el('s3-body'); if (!b) return;
        if (S.tab === 'count') rCount(b); else if (S.tab === 'writeoff') rWO(b); else rMoves(b);
    }

    // ----- count -----
    function catList() { var c = {}; Object.keys(IT.items).forEach(function (id) { c[IT.items[id].category || 'Uncategorised'] = 1; }); return Object.keys(c).sort(); }
    function rCount(b) {
        b.innerHTML = '<div class="wdsp-box"><div class="s3-g"><div class="s3-f"><label>Category</label><select id="ct-cat"><option value="all">All products</option>' + catList().map(function (c) { return '<option value="' + esc(c) + '"' + (S.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
            '<div class="s3-f"><label>Search or scan</label><input id="ct-q" value="' + esc(S.q) + '" placeholder="Name or barcode, then Enter to jump to it" autocomplete="off"></div></div>' +
            '<div class="s3-s">Enter what you physically counted. Leave a row empty if you did not count it. Only counted rows are changed. Sales made while you count are kept.</div>' +
            '<div id="ct-sum" class="s3-chips"></div><div id="s3-ctable"></div>' +
            '<div class="s3-row"><button type="button" class="s3-pri" data-s3="apply">Apply count</button><button type="button" class="s3-sec" data-s3="resetcount">Clear entered counts</button><button type="button" class="s3-sec" data-s3="sessions">Past counts</button></div></div>';
        rCountTable();
    }
    function countIds() {
        var q = S.q.toLowerCase().trim();
        return Object.keys(IT.items).filter(function (id) { var it = IT.items[id]; if (S.cat !== 'all' && (it.category || 'Uncategorised') !== S.cat) return false; return !q || nameOf(it).toLowerCase().indexOf(q) !== -1 || String(it.barcode || '').indexOf(q) !== -1; })
            .sort(function (a, b) { return nameOf(IT.items[a]).localeCompare(nameOf(IT.items[b])); });
    }
    function rCountTable() {
        var box = el('s3-ctable'); if (!box) return;
        if (!IT.ready && !Object.keys(IT.items).length) { box.innerHTML = '<div class="wdsp-empty">Loading products…</div>'; return; }
        var ids = countIds(), shown = ids.slice(0, 200);
        box.innerHTML = ids.length ? '<div class="wdsp-cart" style="max-height:52vh"><table class="wdsp-t" id="ct-table"><thead><tr><th>Product</th><th>System stock</th><th>Counted</th><th class="r">Difference</th></tr></thead><tbody>' + shown.map(function (id) {
            var it = IT.items[id], us = unitsOf(it), c = S.counts[id] || {};
            return '<tr data-id="' + esc(id) + '"><td><b>' + esc(nameOf(it)) + '</b><div class="s3-s">' + esc(it.category || '') + '</div></td><td>' + esc(bdown(it, stockOf(it))) + '</td>' +
                '<td class="q"><input type="number" min="0" step="any" class="s" data-ct="qty" value="' + (c.q === undefined ? '' : c.q) + '"> ' + (us.length > 1 ? '<select data-ct="unit">' + us.map(function (u, k) { return '<option value="' + k + '"' + ((c.ui || 0) === k ? ' selected' : '') + '>' + esc(u.name) + '</option>'; }).join('') + '</select>' : '<span class="s3-s">' + esc(us[0].name) + '</span>') + '</td>' +
                '<td class="r" id="cd-' + esc(id) + '">' + diffText(id) + '</td></tr>';
        }).join('') + '</tbody></table></div>' + (ids.length > 200 ? '<div class="s3-s">Showing 200 of ' + ids.length + '. Pick a category or search to see the rest.</div>' : '') : '<div class="wdsp-empty">No products match.</div>';
        rCountSum();
    }
    function countedPieces(id) { var c = S.counts[id]; if (!c || c.q === undefined || c.q === '') return null; var it = IT.items[id], us = it ? unitsOf(it) : []; var u = us[c.ui || 0] || us[0]; return u ? r2(num(c.q) * u.factor) : null; }
    function diffOf(id) { var cp = countedPieces(id); if (cp === null) return null; var snap = S.snap[id] !== undefined ? S.snap[id] : stockOf(IT.items[id]); return r2(cp - snap); }
    function diffText(id) {
        var d = diffOf(id); if (d === null) return '<span class="s3-s">not counted</span>';
        var it = IT.items[id]; if (d === 0) return '<b style="color:#15803d">OK</b>';
        return '<b style="color:' + (d < 0 ? '#b91c1c' : '#1d4ed8') + '">' + (d > 0 ? '+' : '') + d + ' pcs</b><div class="s3-s">' + money(d * costPP(it)) + '</div>';
    }
    function rCountSum() {
        var n = 0, over = 0, short = 0, ov = 0, sv = 0;
        Object.keys(S.counts).forEach(function (id) { if (!IT.items[id]) return; var d = diffOf(id); if (d === null) return; n++; var v = d * costPP(IT.items[id]); if (d > 0) { over++; ov += v; } else if (d < 0) { short++; sv += v; } });
        var s = el('ct-sum'); if (s) s.innerHTML = '<span style="background:#e0e7ff;color:#3730a3">' + n + ' counted</span><span style="background:#dbeafe;color:#1e40af">' + over + ' over · ' + money(ov) + '</span><span style="background:#fee2e2;color:#991b1b">' + short + ' short · ' + money(sv) + '</span><span style="background:#e2e8f0;color:#334155">Net ' + money(ov + sv) + '</span>';
    }
    function applyCount() {
        var ids = Object.keys(S.counts).filter(function (id) { return IT.items[id] && diffOf(id) !== null; });
        if (!ids.length) { toast('Nothing counted yet', true); return; }
        var changes = ids.filter(function (id) { return diffOf(id) !== 0; });
        if (!confirm('Apply this count?\n\n' + ids.length + ' product(s) counted, ' + changes.length + ' with a difference.\nStock will be corrected now.')) return;
        S.busy = true; var rows = [], failed = [], chain = Promise.resolve(), sessionId = 'CNT-' + base().child('stockCounts').push().key;
        ids.forEach(function (id) {
            var d = diffOf(id), it = IT.items[id], system = S.snap[id] !== undefined ? S.snap[id] : stockOf(it), counted = countedPieces(id);
            if (d === 0) { rows.push({ name: nameOf(it), system: system, counted: counted, diff: 0, value: 0 }); return; }
            chain = chain.then(function () {
                return adjust(id, d, 'count').then(function (info) { return logAdj(id, info, 'count', 'Physical count', '', { session: sessionId, counted: counted, systemAtCount: system }).then(function () { rows.push({ name: info.name, system: system, counted: counted, diff: info.applied, value: r2(info.applied * info.cost) }); }); })
                    .catch(function (e) { failed.push(nameOf(it) + ': ' + (e && e.message)); });
            });
        });
        chain.then(function () {
            S.busy = false;
            var ov = 0, sv = 0; rows.forEach(function (r) { if (r.value > 0) ov += r.value; else sv += r.value; });
            ids.forEach(function (id) { if (!failed.some(function (f) { return f.indexOf(nameOf(IT.items[id]) + ':') === 0; })) { delete S.counts[id]; delete S.snap[id]; } });
            base().child('stockCounts/' + sessionId).set({ sessionId: sessionId, branchId: br(), date: new Date().toISOString(), by: who(), counted: ids.length, adjusted: rows.filter(function (r) { return r.diff !== 0; }).length, overValue: r2(ov), shortValue: r2(sv), netValue: r2(ov + sv) }).catch(function () { /* summary is optional */ });
            showRecon(rows, failed, ov, sv); rCountTable();
        });
    }
    function showRecon(rows, failed, ov, sv) {
        var m = modal('<div class="wdsp-h">Count reconciliation <button type="button" data-close="1">Close</button></div><div class="s3-chips"><span style="background:#e0e7ff;color:#3730a3">' + rows.length + ' counted</span><span style="background:#dbeafe;color:#1e40af">Over ' + money(ov) + '</span><span style="background:#fee2e2;color:#991b1b">Short ' + money(sv) + '</span><span style="background:#e2e8f0">Net ' + money(ov + sv) + '</span></div>' +
            (failed.length ? '<div class="s3-s" style="color:#b91c1c">Not applied:<br>' + failed.map(esc).join('<br>') + '</div>' : '') +
            '<div class="wdsp-cart" style="max-height:46vh"><table class="wdsp-t"><thead><tr><th>Product</th><th>System</th><th>Counted</th><th class="r">Diff</th><th class="r">Value</th></tr></thead><tbody>' + rows.filter(function (r) { return r.diff !== 0; }).map(function (r) { return '<tr><td>' + esc(r.name) + '</td><td>' + r.system + '</td><td>' + r.counted + '</td><td class="r" style="color:' + (r.diff < 0 ? '#b91c1c' : '#1d4ed8') + '">' + (r.diff > 0 ? '+' : '') + r.diff + '</td><td class="r">' + money(r.value) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
            '<div class="s3-row"><button type="button" class="s3-sec" id="rc-csv">⬇ Download report (CSV)</button></div>');
        el('rc-csv').onclick = function () { download('stock-count-' + todayStr() + '.csv', csvOf([['Product', 'System (pieces)', 'Counted (pieces)', 'Difference', 'Value at cost']].concat(rows.map(function (r) { return [r.name, r.system, r.counted, r.diff, r.value]; })))); };
        return m;
    }
    function pastCounts() {
        var m = modal('<div class="wdsp-h">Past counts <button type="button" data-close="1">Close</button></div><div id="pc-body">Loading…</div>');
        base().child('stockCounts').limitToLast(15).once('value').then(function (s) {
            var rows = []; s.forEach(function (c) { var v = c.val(); if (v && (v.branchId || 'main') === br()) rows.push(v); }); rows.reverse();
            m.querySelector('#pc-body').innerHTML = rows.length ? '<table class="wdsp-t"><thead><tr><th>Date</th><th>By</th><th>Counted</th><th>Adjusted</th><th class="r">Net</th></tr></thead><tbody>' + rows.map(function (r) { return '<tr><td>' + esc(fmtDT(r.date)) + '</td><td>' + esc(r.by) + '</td><td>' + r.counted + '</td><td>' + r.adjusted + '</td><td class="r">' + money(r.netValue) + '</td></tr>'; }).join('') + '</tbody></table>' : '<div class="wdsp-empty">No counts yet.</div>';
        });
    }

    // ----- write-off -----
    var REASONS = ['Damaged', 'Expired', 'Spoiled', 'Theft / loss', 'Other'];
    function rWO(b) {
        var w = S.wo, it = w.id ? IT.items[w.id] : null, us = it ? unitsOf(it) : [];
        b.innerHTML = '<div class="wdsp-box"><div class="h">Record damaged or expired stock</div><div class="s3-f"><label>Find product (name or scan)</label><input id="wo-q" value="' + esc(w.q) + '" placeholder="Search or scan" autocomplete="off"><div id="wo-res"></div></div>' +
            (it ? '<div class="s3-sel"><b>' + esc(nameOf(it)) + '</b> <span class="s3-s">in stock: ' + esc(bdown(it, stockOf(it))) + '</span></div><div class="s3-g4"><div class="s3-f"><label>Quantity</label><input id="wo-qty" type="number" min="0" step="any" value="' + esc(w.qty) + '"></div>' +
                '<div class="s3-f"><label>Unit</label><select id="wo-unit">' + us.map(function (u, k) { return '<option value="' + k + '"' + (w.ui === k ? ' selected' : '') + '>' + esc(u.name) + '</option>'; }).join('') + '</select></div>' +
                '<div class="s3-f"><label>Reason</label><select id="wo-reason">' + REASONS.map(function (r) { return '<option' + (w.reason === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select></div></div>' +
                '<div class="s3-f"><label>Note (optional)</label><input id="wo-note" value="' + esc(w.note) + '"></div><div class="s3-row"><button type="button" class="s3-pri" data-s3="dowo">Record write-off</button></div>' : '<div class="s3-s">Search a product to start, or pick from the expired list below.</div>') + '</div>' +
            '<div class="wdsp-box"><div class="h">Expired products still in stock</div><div id="wo-exp"></div></div><div class="wdsp-box"><div class="h">Recent write-offs <span class="s3-s" id="wo-tot"></span></div><div id="wo-recent">Loading…</div></div>';
        rWOres(); rWOexp(); loadWORecent();
    }
    function rWOres() { var r = el('wo-res'); if (r) r.innerHTML = S.wo.q.trim() ? pickRows(search(S.wo.q), 'wopick') : ''; }
    function rWOexp() {
        var box = el('wo-exp'); if (!box) return; var t = todayStr();
        var ids = Object.keys(IT.items).filter(function (id) { var it = IT.items[id], ex = it.expiry || it.expiryDate; return ex && ex < t && stockOf(it) > 0; }).sort(function (a, b) { return String(IT.items[a].expiry).localeCompare(String(IT.items[b].expiry)); }).slice(0, 25);
        box.innerHTML = ids.length ? ids.map(function (id) { var it = IT.items[id]; return '<div class="res" data-s3="woexp" data-id="' + esc(id) + '"><b>' + esc(nameOf(it)) + '</b> <span class="s3-s">expired ' + esc(it.expiry || it.expiryDate) + ' · stock ' + esc(bdown(it, stockOf(it))) + '</span></div>'; }).join('') : '<div class="s3-s">No expired products. 🎉</div>';
    }
    function loadWORecent() {
        base().child('stockAdjustments').limitToLast(120).once('value').then(function (s) {
            var rows = []; s.forEach(function (c) { var v = c.val(); if (v && v.type === 'writeoff' && (v.branchId || 'main') === br()) rows.push(v); }); rows.reverse();
            var mon = new Date(); mon = new Date(mon.getFullYear(), mon.getMonth(), 1).getTime(), tot = 0;
            rows.forEach(function (r) { if (new Date(r.date).getTime() >= mon) tot += Math.abs(num(r.valueDelta)); });
            var t = el('wo-tot'); if (t) t.textContent = 'This month: ' + money(tot) + ' at cost';
            var b = el('wo-recent'); if (b) b.innerHTML = rows.length ? '<table class="wdsp-t"><thead><tr><th>Date</th><th>Product</th><th>Reason</th><th class="r">Qty</th><th class="r">Cost</th><th>By</th></tr></thead><tbody>' + rows.slice(0, 25).map(function (r) { return '<tr><td>' + esc(fmtDT(r.date)) + '</td><td>' + esc(r.name) + '</td><td>' + esc(r.reason) + (r.note ? '<div class="s3-s">' + esc(r.note) + '</div>' : '') + '</td><td class="r">' + Math.abs(r.delta) + ' pcs</td><td class="r">' + money(Math.abs(r.valueDelta)) + '</td><td>' + esc(r.by) + '</td></tr>'; }).join('') + '</tbody></table>' : '<div class="wdsp-empty">No write-offs recorded yet.</div>';
        }).catch(function () { var b = el('wo-recent'); if (b) b.textContent = 'Could not load.'; });
    }
    function doWriteOff() {
        var w = S.wo, it = IT.items[w.id]; if (!it) return;
        var us = unitsOf(it), u = us[w.ui] || us[0], qty = num(w.qty); if (qty <= 0) { alert('Enter the quantity.'); return; }
        var pcs = r2(qty * u.factor); if (pcs > stockOf(it) + 1e-9) { alert('You only have ' + bdown(it, stockOf(it)) + ' in stock.'); return; }
        if (!confirm('Write off ' + qty + ' ' + u.name + ' (' + pcs + ' pieces) of "' + nameOf(it) + '" as ' + w.reason + '?\nCost: ' + money(pcs * costPP(it)))) return;
        adjust(w.id, -pcs, 'writeoff').then(function (info) { return logAdj(w.id, info, 'writeoff', w.reason, w.note, {}); })
            .then(function () { toast('Write-off recorded'); S.wo = { id: '', reason: 'Damaged', ui: 0, qty: '', note: '', q: '' }; rStock(); })
            .catch(function (e) { alert('Could not record: ' + (e && e.message)); });
    }

    // ----- movements -----
    function rMoves(b) {
        var m = S.mv, it = m.id ? IT.items[m.id] : null;
        b.innerHTML = '<div class="wdsp-box"><div class="s3-g"><div class="s3-f"><label>Find product (name or scan)</label><input id="mv-q" value="' + esc(m.q) + '" placeholder="Search or scan" autocomplete="off"><div id="mv-res"></div></div>' +
            '<div class="s3-f"><label>Period</label><select id="mv-days">' + [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last year']].map(function (d) { return '<option value="' + d[0] + '"' + (m.days === d[0] ? ' selected' : '') + '>' + d[1] + '</option>'; }).join('') + '</select></div></div>' +
            (it ? '<div class="s3-sel"><b>' + esc(nameOf(it)) + '</b> <span class="s3-s">stock now ' + esc(bdown(it, stockOf(it))) + '</span> <button type="button" class="s3-sec" data-s3="mvgo">Show history</button></div>' : '<div class="s3-s">Search a product, then tap Show history.</div>') + '</div><div id="mv-out"></div>';
        rMvRes(); rMvOut();
    }
    function rMvRes() { var r = el('mv-res'); if (r) r.innerHTML = S.mv.q.trim() ? pickRows(search(S.mv.q), 'mvpick') : ''; }
    function pieces(l) { var u = l.saleUnit; return (u === 'Piece' || u === 'Kg' || u === 'g') ? num(l.qty) : num(l.qty) * (num(l.unitsPerPack) || 1); }
    function loadMoves() {
        var m = S.mv, id = m.id, it = IT.items[id]; if (!it) return; m.busy = true; m.rows = null; rMvOut();
        var since = new Date(Date.now() - m.days * DAY).toISOString(), b = br(), nm = nameOf(it).toLowerCase().trim();
        var soft = function (q) { return q.once('value').catch(function () { return null; }); };
        Promise.all([soft(base().child('transactions').orderByChild('date').startAt(since)), soft(base().child('refunds').orderByChild('date').startAt(since)), soft(base().child('supplies').orderByChild('date').startAt(since)), soft(base().child('stockAdjustments').limitToLast(600)), soft(base().child('transfers').limitToLast(200))]).then(function (r) {
            var rows = [];
            if (r[0]) r[0].forEach(function (c) { var t = c.val(); if (!t || (t.branchId || 'main') !== b) return; (Array.isArray(t.items) ? t.items : []).forEach(function (l) { if (l.id === id) rows.push({ d: t.date, type: 'Sale', q: -r2(num(l.piecesNeeded !== undefined ? l.piecesNeeded : l.qty)), ref: t.txId || c.key, by: t.staff || t.soldBy || '' }); }); });
            if (r[1]) r[1].forEach(function (c) { var x = c.val(); if (!x || (x.branchId || 'main') !== b) return; (Array.isArray(x.items) ? x.items : []).forEach(function (l) { if (l.id === id) rows.push({ d: x.date, type: 'Refund / return', q: r2(pieces(l)), ref: x.refundId || c.key, by: x.processedBy || '' }); }); });
            if (r[2]) r[2].forEach(function (c) { var x = c.val(); if (!x || (x.branchId || 'main') !== b) return; (Array.isArray(x.items) ? x.items : []).forEach(function (l) { if (l.productId === id) rows.push({ d: x.date, type: 'Delivery', q: r2(num(l.piecesReceived)), ref: (x.invoiceNo ? 'Inv ' + x.invoiceNo + ' · ' : '') + (x.supplierName || ''), by: x.recordedBy || '' }); }); });
            if (r[3]) r[3].forEach(function (c) { var x = c.val(); if (x && x.productId === id && (x.branchId || 'main') === b && x.date >= since) rows.push({ d: x.date, type: x.type === 'count' ? 'Stock count' : 'Write-off', q: num(x.delta), ref: x.reason || '', by: x.by || '' }); });
            if (r[4]) r[4].forEach(function (c) { var x = c.val(); if (!x) return; (Array.isArray(x.items) ? x.items : []).forEach(function (l) { if (!(l.productId === id || String(l.name || '').toLowerCase().trim() === nm)) return; if (x.fromBranch === b && x.createdAt >= since) rows.push({ d: x.createdAt, type: 'Transfer out', q: -num(l.qty), ref: c.key, by: x.createdBy || '' }); if (x.toBranch === b && x.status === 'Completed' && (x.receivedAt || '') >= since) rows.push({ d: x.receivedAt, type: 'Transfer in', q: num(l.qty), ref: c.key, by: x.receivedBy || '' }); }); });
            rows.sort(function (a, c) { return String(c.d).localeCompare(String(a.d)); }); m.rows = rows; m.busy = false; rMvOut();
        });
    }
    function rMvOut() {
        var o = el('mv-out'); if (!o) return; var m = S.mv, it = IT.items[m.id];
        if (m.busy) { o.innerHTML = '<div class="wdsp-box">Loading history…</div>'; return; } if (!m.rows) { o.innerHTML = ''; return; }
        var inn = 0, out = 0; m.rows.forEach(function (r) { if (r.q > 0) inn += r.q; else out += r.q; });
        o.innerHTML = '<div class="wdsp-box"><div class="s3-chips"><span style="background:#dcfce7;color:#166534">In ' + r2(inn) + ' pcs</span><span style="background:#fee2e2;color:#991b1b">Out ' + r2(-out) + ' pcs</span><span style="background:#e2e8f0">Net ' + r2(inn + out) + ' pcs</span></div>' +
            (m.rows.length ? '<div class="wdsp-cart" style="max-height:52vh"><table class="wdsp-t"><thead><tr><th>Date</th><th>Type</th><th class="r">Pieces</th><th>Reference</th><th>By</th></tr></thead><tbody>' + m.rows.slice(0, 300).map(function (r) { return '<tr><td>' + esc(fmtDT(r.d)) + '</td><td>' + esc(r.type) + '</td><td class="r" style="color:' + (r.q < 0 ? '#b91c1c' : '#15803d') + ';font-weight:700">' + (r.q > 0 ? '+' : '') + r.q + '</td><td>' + esc(r.ref) + '</td><td>' + esc(r.by) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="wdsp-empty">No movements in this period.</div>') +
            '<div class="s3-s">Edits made directly in the product window and stock changes before these features were switched on are not listed.</div></div>';
    }
    function bindStock(root) {
        root.addEventListener('click', function (e) {
            var t = e.target.closest ? e.target.closest('[data-s3]') : null; if (!t) return; var a = t.getAttribute('data-s3'), id = t.getAttribute('data-id');
            if (a === 'tab') { S.tab = t.getAttribute('data-t'); rStock(); }
            else if (a === 'apply') applyCount(); else if (a === 'sessions') pastCounts();
            else if (a === 'resetcount') { if (confirm('Clear all counts you entered?')) { S.counts = {}; S.snap = {}; rCountTable(); } }
            else if (a === 'wopick') { S.wo.id = id; S.wo.q = ''; S.wo.qty = ''; S.wo.ui = 0; rStock(); }
            else if (a === 'woexp') { var it = IT.items[id]; S.wo = { id: id, reason: 'Expired', ui: 0, qty: stockOf(it), note: '', q: '' }; rStock(); }
            else if (a === 'dowo') doWriteOff();
            else if (a === 'mvpick') { S.mv.id = id; S.mv.q = ''; S.mv.rows = null; rStock(); }
            else if (a === 'mvgo') loadMoves();
        });
        root.addEventListener('input', function (e) {
            var t = e.target;
            if (t.id === 'ct-q') S.q = t.value; else if (t.id === 'wo-q') { S.wo.q = t.value; rWOres(); } else if (t.id === 'mv-q') { S.mv.q = t.value; rMvRes(); }
            else if (t.id === 'wo-qty') S.wo.qty = t.value; else if (t.id === 'wo-note') S.wo.note = t.value;
            else if (t.getAttribute && t.getAttribute('data-ct')) ctEdit(t);
        });
        root.addEventListener('change', function (e) {
            var t = e.target;
            if (t.id === 'ct-cat') { S.cat = t.value; rCountTable(); } else if (t.id === 'wo-unit') S.wo.ui = parseInt(t.value, 10) || 0; else if (t.id === 'wo-reason') S.wo.reason = t.value;
            else if (t.id === 'mv-days') S.mv.days = parseInt(t.value, 10) || 30; else if (t.getAttribute && t.getAttribute('data-ct')) ctEdit(t);
        });
        root.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter') return;
            if (e.target.id === 'ct-q') { e.preventDefault(); var h = findByBarcode(e.target.value); if (h) { S.q = nameOf(IT.items[h.id]); e.target.value = S.q; rCountTable(); var row = document.querySelector('#ct-table tr[data-id="' + h.id + '"] input'); if (row) row.focus(); } else rCountTable(); }
            else if (e.target.id === 'wo-q' || e.target.id === 'mv-q') { var hh = findByBarcode(e.target.value), isW = e.target.id === 'wo-q'; if (hh) { e.preventDefault(); if (isW) { S.wo.id = hh.id; S.wo.q = ''; S.wo.ui = hh.ui; } else { S.mv.id = hh.id; S.mv.q = ''; S.mv.rows = null; } rStock(); } }
        });
    }
    function ctEdit(t) {
        var tr = t.closest('tr'), id = tr && tr.getAttribute('data-id'); if (!id || !IT.items[id]) return;
        var c = S.counts[id] || (S.counts[id] = { q: '', ui: 0 });
        if (S.snap[id] === undefined) S.snap[id] = stockOf(IT.items[id]);
        if (t.getAttribute('data-ct') === 'qty') c.q = t.value; else c.ui = parseInt(t.value, 10) || 0;
        if (c.q === '') { delete S.counts[id]; delete S.snap[id]; }
        var cell = el('cd-' + id); if (cell) cell.innerHTML = diffText(id); rCountSum();
    }

    // =====================================================================
    // PURCHASE ORDERS
    // =====================================================================
    var PO = { lines: [], supplier: '', expected: '', notes: '', q: '', list: null, mode: 'list' };
    function openPO() {
        var root = openShell(); if (!root) return; PO.mode = 'list'; PO.list = null;
        if (typeof loadSuppliersCache === 'function') loadSuppliersCache();
        root.innerHTML = '<div class="s3-title"><h2>Purchase Orders</h2><div class="s3-s">Order stock from suppliers, then receive it against the order. Branch: <b>' + esc(branchName()) + '</b></div></div><div id="po-body"></div>';
        bindPO(root); loadItems(); onChange = function () { if (PO.mode === 'new') rPOres(); };
        loadPOs();
    }
    function loadPOs() {
        base().child('purchaseOrders').limitToLast(100).once('value').then(function (s) { var rows = []; s.forEach(function (c) { var v = c.val(); if (v && (v.branchId || 'main') === br()) rows.push(Object.assign({ id: c.key }, v)); }); rows.sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); }); PO.list = rows; rPO(); })
            .catch(function (e) { var b = el('po-body'); if (b) b.innerHTML = '<div class="wdsp-box">Could not load: ' + esc(e.message) + '</div>'; });
    }
    function supOpts(cur) { var sc = typeof suppliersCache !== 'undefined' ? suppliersCache : {}; return '<option value="">-- Select supplier --</option>' + Object.keys(sc).map(function (id) { return '<option value="' + esc(id) + '"' + (id === cur ? ' selected' : '') + '>' + esc(sc[id].name) + '</option>'; }).join(''); }
    function poTotal() { return r2(PO.lines.reduce(function (s, l) { return s + num(l.qty) * num(l.price); }, 0)); }
    function rPO() {
        var b = el('po-body'); if (!b) return;
        if (PO.mode === 'new') {
            b.innerHTML = '<div class="wdsp-box"><div class="s3-g4"><div class="s3-f"><label>Supplier *</label><select id="po-sup">' + supOpts(PO.supplier) + '</select></div><div class="s3-f"><label>Expected delivery</label><input type="date" id="po-exp" value="' + esc(PO.expected) + '"></div><div class="s3-f"><label>Notes</label><input id="po-notes" value="' + esc(PO.notes) + '"></div></div>' +
                '<div class="s3-g"><div class="s3-f"><label>Add product (search or scan)</label><input id="po-q" value="' + esc(PO.q) + '" autocomplete="off" placeholder="Name or barcode"><div id="po-res"></div></div><div class="s3-f"><label>&nbsp;</label><button type="button" class="s3-sec" data-s3="posuggest">✨ Suggest from low stock</button></div></div>' +
                (PO.lines.length ? '<div class="wdsp-cart"><table class="wdsp-t"><thead><tr><th>Product</th><th>Unit</th><th>Qty</th><th class="r">Price / unit</th><th class="r">Total</th><th></th></tr></thead><tbody>' + PO.lines.map(function (l, i) {
                    var it = IT.items[l.id], us = it ? unitsOf(it) : [];
                    return '<tr><td><b>' + esc(l.name) + '</b><div class="s3-s">stock ' + esc(it ? bdown(it, stockOf(it)) : '') + '</div></td><td>' + (us.length > 1 ? '<select data-pl="unit" data-i="' + i + '">' + us.map(function (u, k) { return '<option value="' + k + '"' + (u.factor === l.factor ? ' selected' : '') + '>' + esc(u.name) + (u.factor > 1 ? ' (' + u.factor + ')' : '') + '</option>'; }).join('') + '</select>' : esc(l.unitName)) + '</td>' +
                        '<td><input type="number" min="0" step="any" class="s" data-pl="qty" data-i="' + i + '" value="' + l.qty + '"></td><td class="r"><input type="number" min="0" step="any" class="m" data-pl="price" data-i="' + i + '" value="' + l.price + '"></td><td class="r"><b>' + money(num(l.qty) * num(l.price)) + '</b></td><td><button type="button" class="x" data-pl="del" data-i="' + i + '">✕</button></td></tr>';
                }).join('') + '</tbody></table></div>' : '<div class="wdsp-empty">No items yet.</div>') +
                '<div class="s3-tot"><span>Order total</span><b>' + money(poTotal()) + '</b></div><div class="s3-row"><button type="button" class="s3-pri" data-s3="posave" data-st="Draft">Save as draft</button><button type="button" class="s3-pri" data-s3="posave" data-st="Sent">Save & mark as sent</button><button type="button" class="s3-sec" data-s3="pocancel">Back</button></div></div>';
            rPOres(); return;
        }
        var rows = PO.list || [], col = { Draft: '#475569', Sent: '#1d4ed8', Received: '#15803d', Cancelled: '#b91c1c' };
        b.innerHTML = '<div class="s3-row" style="margin:0 0 10px"><button type="button" class="s3-pri" data-s3="ponew">+ New purchase order</button></div><div class="wdsp-box">' + (rows.length ? '<div class="wdsp-cart"><table class="wdsp-t"><thead><tr><th>PO</th><th>Supplier</th><th>Date</th><th class="r">Total</th><th>Status</th><th></th></tr></thead><tbody>' + rows.map(function (p) {
            return '<tr><td><b>' + esc(p.poNo) + '</b></td><td>' + esc(p.supplierName) + '</td><td>' + esc(fmtDT(p.createdAt)) + '</td><td class="r">' + money(p.total) + '</td><td><b style="color:' + (col[p.status] || '#334155') + '">' + esc(p.status) + '</b></td>' +
                '<td class="s3-acts"><button type="button" class="s3-sec" data-s3="poprint" data-id="' + esc(p.id) + '">Print</button>' + (p.status === 'Draft' ? '<button type="button" class="s3-sec" data-s3="posent" data-id="' + esc(p.id) + '">Mark sent</button>' : '') +
                (p.status === 'Draft' || p.status === 'Sent' ? '<button type="button" class="s3-pri sm" data-s3="porecv" data-id="' + esc(p.id) + '">Receive</button><button type="button" class="s3-sec" data-s3="pocan" data-id="' + esc(p.id) + '">Cancel</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="wdsp-empty">' + (PO.list ? 'No purchase orders yet.' : 'Loading…') + '</div>') + '</div>';
    }
    function rPOres() { var r = el('po-res'); if (r) r.innerHTML = PO.q.trim() ? pickRows(search(PO.q), 'popick') : ''; }
    function addPOLine(id, ui, qty) {
        var it = IT.items[id]; if (!it) return; var us = unitsOf(it);
        if (ui === undefined || ui === null) { ui = 0; us.forEach(function (u, i) { if (u.factor > us[ui].factor) ui = i; }); }
        var u = us[ui], ex = PO.lines.filter(function (l) { return l.id === id && l.factor === u.factor; })[0];
        if (ex) ex.qty = num(ex.qty) + (qty || 1); else PO.lines.push({ id: id, name: nameOf(it), unitName: u.name, factor: u.factor, qty: qty || 1, price: r2(costPP(it) * u.factor) });
    }
    function suggest() {
        var added = 0;
        Object.keys(IT.items).forEach(function (id) {
            var it = IT.items[id], st = stockOf(it), thr = (it.lowStockThreshold !== null && it.lowStockThreshold !== undefined) ? Number(it.lowStockThreshold) : 5;
            if (st > thr) return; var target = Math.max(thr * 3, 10), need = target - st, us = unitsOf(it), ui = 0; us.forEach(function (u, i) { if (u.factor > us[ui].factor && u.factor <= need) ui = i; });
            if (PO.lines.some(function (l) { return l.id === id; })) return; addPOLine(id, ui, Math.max(1, Math.ceil(need / us[ui].factor))); added++;
        });
        toast(added ? added + ' low-stock product(s) added' : 'No low-stock products found', !added); rPO();
    }
    function savePO(status) {
        var sc = typeof suppliersCache !== 'undefined' ? suppliersCache : {};
        if (!PO.supplier || !sc[PO.supplier]) { alert('Choose the supplier.'); return; }
        var lines = PO.lines.filter(function (l) { return num(l.qty) > 0; }); if (!lines.length) { alert('Add at least one item with a quantity.'); return; }
        base().child('counters/lastPoNumber').transaction(function (c) { return (c || 0) + 1; }).then(function (res) {
            var poNo = 'PO-' + String(res.snapshot.val()).padStart(6, '0'), ref = base().child('purchaseOrders').push(), nowIso = new Date().toISOString();
            return ref.set({ poNo: poNo, supplierId: PO.supplier, supplierName: sc[PO.supplier].name, branchId: br(), lines: lines.map(function (l) { return { productId: l.id, name: l.name, unitName: l.unitName, factor: l.factor, qty: num(l.qty), price: num(l.price) }; }), total: poTotal(), expected: PO.expected || '', notes: PO.notes || '', status: status, createdAt: nowIso, createdBy: who() }).then(function () { toast(poNo + ' saved'); PO = { lines: [], supplier: '', expected: '', notes: '', q: '', list: null, mode: 'list' }; rPO(); loadPOs(); });
        }).catch(function (e) { alert('Could not save: ' + (e && e.message)); });
    }
    function printPO(p) {
        var title = (el('dashboard-store-title') || {}).textContent || 'Purchase Order';
        printHtml(p.poNo, '<div class="pg"><h2>' + esc(title) + '</h2><h3>PURCHASE ORDER ' + esc(p.poNo) + '</h3><p><b>Supplier:</b> ' + esc(p.supplierName) + '<br><b>Date:</b> ' + esc(new Date(p.createdAt).toLocaleDateString()) + (p.expected ? '<br><b>Expected delivery:</b> ' + esc(p.expected) : '') + '<br><b>Deliver to:</b> ' + esc(branchName()) + ' branch</p>' +
            '<table><thead><tr><th>#</th><th>Item</th><th>Unit</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>' + (p.lines || []).map(function (l, i) { return '<tr><td>' + (i + 1) + '</td><td>' + esc(l.name) + '</td><td>' + esc(l.unitName) + '</td><td>' + l.qty + '</td><td>' + money(l.price) + '</td><td>' + money(l.qty * l.price) + '</td></tr>'; }).join('') + '</tbody></table><h3 style="text-align:right">Total: ' + money(p.total) + '</h3>' + (p.notes ? '<p>Notes: ' + esc(p.notes) + '</p>' : '') + '<p style="margin-top:40px">Authorised by: ______________________</p></div>',
            'body{font-family:Arial,sans-serif;font-size:13px}.pg{max-width:720px;margin:20px auto}table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:6px;text-align:left}th{background:#f1f5f9}');
    }
    function bindPO(root) {
        root.addEventListener('click', function (e) {
            var t = e.target.closest ? e.target.closest('[data-s3],[data-pl]') : null; if (!t) return;
            if (t.getAttribute('data-pl') === 'del') { PO.lines.splice(parseInt(t.getAttribute('data-i'), 10), 1); rPO(); return; }
            var a = t.getAttribute('data-s3'), id = t.getAttribute('data-id'), p = (PO.list || []).filter(function (x) { return x.id === id; })[0];
            if (a === 'ponew') { PO.mode = 'new'; rPO(); } else if (a === 'pocancel') { PO.mode = 'list'; rPO(); }
            else if (a === 'popick') { PO.q = ''; addPOLine(id); rPO(); } else if (a === 'posuggest') suggest(); else if (a === 'posave') savePO(t.getAttribute('data-st'));
            else if (a === 'poprint' && p) printPO(p);
            else if (a === 'posent' && p) base().child('purchaseOrders/' + id).update({ status: 'Sent', sentAt: new Date().toISOString() }).then(loadPOs);
            else if (a === 'pocan' && p) { if (confirm('Cancel ' + p.poNo + '?')) base().child('purchaseOrders/' + id).update({ status: 'Cancelled' }).then(loadPOs); }
            else if (a === 'porecv' && p) { if (typeof window.wdsm2ReceiveFromPO === 'function') window.wdsm2ReceiveFromPO(Object.assign({ id: id }, p)); else alert('Update supermarket-stage2-patch.js to the latest version to receive against an order.'); }
        });
        root.addEventListener('input', function (e) { var t = e.target; if (t.id === 'po-q') { PO.q = t.value; rPOres(); } else if (t.id === 'po-notes') PO.notes = t.value; });
        root.addEventListener('change', function (e) {
            var t = e.target; if (t.id === 'po-sup') { PO.supplier = t.value; return; } if (t.id === 'po-exp') { PO.expected = t.value; return; }
            var a = t.getAttribute && t.getAttribute('data-pl'); if (!a) return; var l = PO.lines[parseInt(t.getAttribute('data-i'), 10)]; if (!l) return;
            if (a === 'qty') l.qty = num(t.value); else if (a === 'price') l.price = num(t.value);
            else if (a === 'unit') { var it = IT.items[l.id], u = unitsOf(it)[parseInt(t.value, 10)]; if (u) { l.unitName = u.name; l.factor = u.factor; l.price = r2(costPP(it) * u.factor); } }
            rPO();
        });
        root.addEventListener('keydown', function (e) { if (e.target.id === 'po-q' && e.key === 'Enter') { var h = findByBarcode(e.target.value); if (h) { e.preventDefault(); PO.q = ''; addPOLine(h.id, h.ui); rPO(); } } });
    }

    // =====================================================================
    // PROMOTIONS
    // =====================================================================
    window.wdspPromos = [];
    var promoFor = null;
    function loadPromos() {
        var s = sid(); if (!s || promoFor === s) return; promoFor = s;
        base().child('promotions').once('value').then(function (x) { var a = []; x.forEach(function (c) { var v = c.val(); if (v) a.push(Object.assign({ id: c.key }, v)); }); window.wdspPromos = a; }).catch(function () { promoFor = null; });
    }
    window.wdspPromoFor = function (id, it, u) {
        var t = todayStr(), best = null;
        (window.wdspPromos || []).forEach(function (p) {
            if (!p.active || (p.start && p.start > t) || (p.end && p.end < t)) return;
            if (p.scope === 'product' && p.target !== id) return; if (p.scope === 'category' && (it.category || '') !== p.target) return;
            if (p.unit && p.unit.toLowerCase() !== u.name.toLowerCase()) return;
            var pct = p.type === 'percent' ? num(p.value) : (u.price > 0 ? num(p.value) / u.price * 100 : 0); pct = Math.min(100, Math.max(0, r2(pct)));
            if (pct > 0 && (!best || pct > best.pct)) best = { pct: pct, name: p.name };
        });
        return best;
    };
    var PR = { list: [], loaded: false, form: false, scope: 'all' };
    function openPromo() {
        var root = openShell(); if (!root) return;
        root.innerHTML = '<div class="s3-title"><h2>Promotions</h2><div class="s3-s">Discounts that apply by themselves at the checkout while they are active. The cashier can still change a line\'s discount.</div></div><div id="pr-body"></div>';
        bindPromo(root); loadItems(); PR.loaded = false; PR.form = false; reloadPromos();
    }
    function reloadPromos() { base().child('promotions').once('value').then(function (x) { var a = []; x.forEach(function (c) { var v = c.val(); if (v) a.push(Object.assign({ id: c.key }, v)); }); PR.list = a; window.wdspPromos = a; PR.loaded = true; rPromo(); }); }
    function rPromo() {
        var b = el('pr-body'); if (!b) return; var t = todayStr();
        var catOpts = catList().map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
        b.innerHTML = (PR.form ? '<div class="wdsp-box"><div class="h">New promotion</div><div class="s3-g"><div class="s3-f"><label>Name *</label><input id="pr-name" placeholder="e.g. Weekend beverages 10% off"></div><div class="s3-f"><label>Discount type</label><select id="pr-type"><option value="percent">Percent off (%)</option><option value="amount">Naira off per unit (₦)</option></select></div></div>' +
            '<div class="s3-g4"><div class="s3-f"><label>Discount value *</label><input id="pr-val" type="number" min="0" step="any"></div><div class="s3-f"><label>Applies to</label><select id="pr-scope"><option value="all">All products</option><option value="category">A category</option><option value="product">One product</option></select></div>' +
            '<div class="s3-f" id="pr-tgtbox"><label>Category</label><select id="pr-cat">' + catOpts + '</select></div></div><div class="s3-f" id="pr-prodbox" style="display:none"><label>Product (search)</label><input id="pr-pq" autocomplete="off"><div id="pr-pres"></div><input type="hidden" id="pr-pid"><div id="pr-psel" class="s3-s"></div></div>' +
            '<div class="s3-g4"><div class="s3-f"><label>Only this unit (optional)</label><input id="pr-unit" placeholder="e.g. Carton (blank = any)"></div><div class="s3-f"><label>Starts</label><input type="date" id="pr-start" value="' + t + '"></div><div class="s3-f"><label>Ends (blank = no end)</label><input type="date" id="pr-end"></div></div>' +
            '<div class="s3-row"><button type="button" class="s3-pri" data-s3="prsave">Save promotion</button><button type="button" class="s3-sec" data-s3="prcancel">Cancel</button></div></div>' : '<div class="s3-row" style="margin:0 0 10px"><button type="button" class="s3-pri" data-s3="prnew">+ New promotion</button></div>') +
            '<div class="wdsp-box">' + (PR.list.length ? '<table class="wdsp-t"><thead><tr><th>Promotion</th><th>Discount</th><th>Applies to</th><th>Dates</th><th>Status</th><th></th></tr></thead><tbody>' + PR.list.map(function (p) {
                var live = p.active && (!p.start || p.start <= t) && (!p.end || p.end >= t), tgt = p.scope === 'all' ? 'All products' : (p.scope === 'category' ? 'Category: ' + p.target : 'Product: ' + (p.targetName || p.target));
                return '<tr><td><b>' + esc(p.name) + '</b></td><td>' + (p.type === 'percent' ? num(p.value) + '%' : money(p.value) + ' off') + '</td><td>' + esc(tgt) + (p.unit ? ' · ' + esc(p.unit) : '') + '</td><td>' + esc(p.start || '') + ' → ' + esc(p.end || 'open') + '</td><td><b style="color:' + (live ? '#15803d' : '#64748b') + '">' + (live ? 'Live' : (p.active ? 'Scheduled / ended' : 'Off')) + '</b></td>' +
                    '<td class="s3-acts"><button type="button" class="s3-sec" data-s3="prtog" data-id="' + esc(p.id) + '">' + (p.active ? 'Turn off' : 'Turn on') + '</button><button type="button" class="s3-sec" data-s3="prdel" data-id="' + esc(p.id) + '">Delete</button></td></tr>';
            }).join('') + '</tbody></table>' : '<div class="wdsp-empty">' + (PR.loaded ? 'No promotions yet.' : 'Loading…') + '</div>') + '</div>';
    }
    function bindPromo(root) {
        root.addEventListener('click', function (e) {
            var t = e.target.closest ? e.target.closest('[data-s3]') : null; if (!t) return; var a = t.getAttribute('data-s3'), id = t.getAttribute('data-id');
            if (a === 'prnew') { PR.form = true; rPromo(); } else if (a === 'prcancel') { PR.form = false; rPromo(); }
            else if (a === 'prpick') { var it = IT.items[id]; el('pr-pid').value = id; el('pr-psel').textContent = 'Selected: ' + nameOf(it); el('pr-pres').innerHTML = ''; el('pr-pq').value = ''; }
            else if (a === 'prtog') { var p = PR.list.filter(function (x) { return x.id === id; })[0]; if (p) base().child('promotions/' + id).update({ active: !p.active }).then(reloadPromos); }
            else if (a === 'prdel') { if (confirm('Delete this promotion?')) base().child('promotions/' + id).remove().then(reloadPromos); }
            else if (a === 'prsave') {
                var name = el('pr-name').value.trim(), val = num(el('pr-val').value), type = el('pr-type').value, scope = el('pr-scope').value, target = scope === 'category' ? el('pr-cat').value : (scope === 'product' ? el('pr-pid').value : '');
                if (!name) { alert('Enter a name.'); return; } if (val <= 0 || (type === 'percent' && val > 100)) { alert('Enter a valid discount value.'); return; } if (scope !== 'all' && !target) { alert('Choose what the promotion applies to.'); return; }
                var s = el('pr-start').value, en = el('pr-end').value; if (s && en && en < s) { alert('The end date is before the start date.'); return; }
                base().child('promotions').push().set({ name: name, type: type, value: val, scope: scope, target: target, targetName: scope === 'product' ? nameOf(IT.items[target]) : '', unit: el('pr-unit').value.trim(), start: s, end: en, active: true, createdBy: who(), createdAt: new Date().toISOString() }).then(function () { PR.form = false; reloadPromos(); toast('Promotion saved'); }).catch(function (er) { alert('Could not save: ' + er.message); });
            }
        });
        root.addEventListener('change', function (e) { if (e.target.id === 'pr-scope') { var v = e.target.value; el('pr-tgtbox').style.display = v === 'category' ? '' : 'none'; el('pr-prodbox').style.display = v === 'product' ? '' : 'none'; } });
        root.addEventListener('input', function (e) { if (e.target.id === 'pr-pq') el('pr-pres').innerHTML = pickRows(search(e.target.value), 'prpick'); });
    }

    // =====================================================================
    // BARCODE LABELS
    // =====================================================================
    var L = { lines: [], q: '', size: '50x30', mode: 'label', price: true, name: true };
    var jbP = null;
    function loadJsBarcode() {
        if (window.JsBarcode) return Promise.resolve(); if (jbP) return jbP;
        jbP = new Promise(function (res, rej) { var s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js'; s.onload = res; s.onerror = function () { jbP = null; rej(new Error('Could not load the barcode library. Check your internet connection.')); }; document.head.appendChild(s); });
        return jbP;
    }
    function openLabels() {
        var root = openShell(); if (!root) return;
        root.innerHTML = '<div class="s3-title"><h2>Barcode Labels</h2><div class="s3-s">Print shelf and product labels. Products or units without a barcode can get an in-store barcode.</div></div><div id="lb-body"></div>';
        bindLabels(root); loadItems(); onChange = function () { /* list is user driven */ }; rLabels();
    }
    function unitCode(it, ui) { var us = unitsOf(it), u = us[ui] || us[0]; return u.barcode || (u.factor === 1 ? (it.barcode || '') : ''); }
    function rLabels() {
        var b = el('lb-body'); if (!b) return;
        b.innerHTML = '<div class="wdsp-box"><div class="s3-g"><div class="s3-f"><label>Add product (search or scan)</label><input id="lb-q" value="' + esc(L.q) + '" autocomplete="off" placeholder="Name or barcode"><div id="lb-res"></div></div>' +
            '<div class="s3-f"><label>Print on</label><select id="lb-mode"><option value="label"' + (L.mode === 'label' ? ' selected' : '') + '>Label printer (one label per page)</option><option value="a4"' + (L.mode === 'a4' ? ' selected' : '') + '>A4 sheet</option></select></div></div>' +
            '<div class="s3-g4"><div class="s3-f"><label>Label size</label><select id="lb-size">' + [['50x30', '50 × 30 mm'], ['40x25', '40 × 25 mm'], ['58x40', '58 × 40 mm'], ['60x40', '60 × 40 mm']].map(function (s) { return '<option value="' + s[0] + '"' + (L.size === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select></div>' +
            '<label class="s3-ck"><input type="checkbox" id="lb-name"' + (L.name ? ' checked' : '') + '> Show name</label><label class="s3-ck"><input type="checkbox" id="lb-price"' + (L.price ? ' checked' : '') + '> Show price</label></div>' +
            (L.lines.length ? '<div class="wdsp-cart"><table class="wdsp-t"><thead><tr><th>Product</th><th>Unit</th><th>Barcode</th><th>Copies</th><th></th></tr></thead><tbody>' + L.lines.map(function (l, i) {
                var it = IT.items[l.id]; if (!it) return ''; var us = unitsOf(it), code = unitCode(it, l.ui);
                return '<tr><td><b>' + esc(nameOf(it)) + '</b></td><td>' + (us.length > 1 ? '<select data-lb="unit" data-i="' + i + '">' + us.map(function (u, k) { return '<option value="' + k + '"' + (l.ui === k ? ' selected' : '') + '>' + esc(u.name) + ' ' + money(u.price) + '</option>'; }).join('') + '</select>' : esc(us[0].name + ' ' + money(us[0].price))) + '</td>' +
                    '<td>' + (code ? '<code>' + esc(code) + '</code>' : '<button type="button" class="s3-sec" data-lb="make" data-i="' + i + '">Create barcode</button>') + '</td><td><input type="number" min="1" max="500" class="s" data-lb="copies" data-i="' + i + '" value="' + l.copies + '"></td><td><button type="button" class="x" data-lb="del" data-i="' + i + '">✕</button></td></tr>';
            }).join('') + '</tbody></table></div>' : '<div class="wdsp-empty">Add products to print labels.</div>') +
            '<div class="s3-row"><button type="button" class="s3-pri" data-lb="print"' + (L.lines.length ? '' : ' disabled') + '>🖨 Print labels</button></div></div>';
        rLbRes();
    }
    function rLbRes() { var r = el('lb-res'); if (r) r.innerHTML = L.q.trim() ? pickRows(search(L.q), 'lbpick') : ''; }
    function allCodes() { var m = {}; Object.keys(IT.items).forEach(function (id) { var it = IT.items[id]; if (it.barcode) m[normCode(it.barcode)] = 1; unitsOf(it).forEach(function (u) { if (u.barcode) m[normCode(u.barcode)] = 1; }); }); return m; }
    function genCode() {
        var used = allCodes();
        for (var t = 0; t < 50; t++) { var b = '20'; for (var i = 0; i < 10; i++) b += Math.floor(Math.random() * 10); var sum = 0; for (var j = 0; j < 12; j++) sum += Number(b[j]) * (j % 2 === 0 ? 1 : 3); var c = b + ((10 - (sum % 10)) % 10); if (!used[normCode(c)]) return c; }
        return '20' + String(Date.now()).slice(-10) + '0';
    }
    function makeCode(i) {
        var l = L.lines[i], it = IT.items[l.id]; if (!it) return; var us = unitsOf(it), u = us[l.ui] || us[0], code = genCode(), upd = {};
        u.barcode = code; upd.units = us; if (u.factor === 1) upd.barcode = code;
        base().child('inventory/' + br() + '/' + l.id).update(upd).then(function () { it.units = us; if (u.factor === 1) it.barcode = code; rLabels(); toast('Barcode ' + code + ' created'); }).catch(function (e) { alert('Could not save: ' + e.message); });
    }
    function svgFor(code) {
        var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), opt = { displayValue: true, fontSize: 11, height: 34, margin: 0, width: 1.5 };
        try { JsBarcode(s, code, Object.assign({ format: /^\d{13}$/.test(code) ? 'EAN13' : 'CODE128' }, opt)); } catch (e) { try { JsBarcode(s, code, Object.assign({ format: 'CODE128' }, opt)); } catch (e2) { return ''; } }
        s.setAttribute('style', 'max-width:100%;height:auto'); return s.outerHTML;
    }
    function printLabels() {
        var wh = L.size.split('x'), w = wh[0], h = wh[1], miss = L.lines.filter(function (l) { var it = IT.items[l.id]; return it && !unitCode(it, l.ui); });
        if (miss.length) { alert('Create a barcode for ' + nameOf(IT.items[miss[0].id]) + ' first (tap "Create barcode").'); return; }
        loadJsBarcode().then(function () {
            var html = '';
            L.lines.forEach(function (l) {
                var it = IT.items[l.id]; if (!it) return; var us = unitsOf(it), u = us[l.ui] || us[0], code = unitCode(it, l.ui), svg = svgFor(code);
                for (var c = 0; c < Math.max(1, Math.min(500, l.copies)); c++) html += '<div class="lb">' + (L.name ? '<div class="nm">' + esc(nameOf(it)) + (u.factor > 1 ? ' · ' + esc(u.name) : '') + '</div>' : '') + svg + (L.price ? '<div class="pr">' + money(u.price) + '</div>' : '') + '</div>';
            });
            var css = L.mode === 'label' ? '@page{size:' + w + 'mm ' + h + 'mm;margin:0}body{margin:0}.lb{width:' + w + 'mm;height:' + h + 'mm;box-sizing:border-box;padding:1.5mm;page-break-after:always;overflow:hidden;text-align:center;display:flex;flex-direction:column;justify-content:center}'
                : '@page{size:A4;margin:8mm}body{margin:0}.lb{display:inline-block;vertical-align:top;width:' + w + 'mm;height:' + h + 'mm;box-sizing:border-box;padding:1.5mm;margin:0.5mm;border:0.2mm dashed #94a3b8;overflow:hidden;text-align:center}';
            printHtml('Labels', html, css + 'body{font-family:Arial,sans-serif}.nm{font-size:9pt;font-weight:700;line-height:1.1;max-height:9mm;overflow:hidden}.pr{font-size:12pt;font-weight:900}svg{width:100%;max-height:' + (Number(h) - 14) + 'mm}');
        }).catch(function (e) { alert(e.message); });
    }
    function bindLabels(root) {
        root.addEventListener('click', function (e) {
            var t = e.target.closest ? e.target.closest('[data-s3],[data-lb]') : null; if (!t) return;
            if (t.getAttribute('data-s3') === 'lbpick') { var id = t.getAttribute('data-id'), it = IT.items[id], us = unitsOf(it), ui = 0; us.forEach(function (u, i) { if (u.factor === 1) ui = i; }); L.lines.push({ id: id, ui: ui, copies: 1 }); L.q = ''; rLabels(); return; }
            var a = t.getAttribute('data-lb'), i = parseInt(t.getAttribute('data-i'), 10);
            if (a === 'del') { L.lines.splice(i, 1); rLabels(); } else if (a === 'make') makeCode(i); else if (a === 'print') printLabels();
        });
        root.addEventListener('input', function (e) { if (e.target.id === 'lb-q') { L.q = e.target.value; rLbRes(); } });
        root.addEventListener('change', function (e) {
            var t = e.target; if (t.id === 'lb-mode') L.mode = t.value; else if (t.id === 'lb-size') L.size = t.value; else if (t.id === 'lb-name') L.name = t.checked; else if (t.id === 'lb-price') L.price = t.checked;
            var a = t.getAttribute && t.getAttribute('data-lb'), l = L.lines[parseInt(t.getAttribute('data-i'), 10)];
            if (a === 'unit' && l) { l.ui = parseInt(t.value, 10) || 0; rLabels(); } else if (a === 'copies' && l) l.copies = Math.max(1, Math.min(500, parseInt(t.value, 10) || 1));
        });
        root.addEventListener('keydown', function (e) { if (e.target.id === 'lb-q' && e.key === 'Enter') { var h = findByBarcode(e.target.value); if (h) { e.preventDefault(); L.lines.push({ id: h.id, ui: h.ui, copies: 1 }); L.q = ''; rLabels(); } } });
    }

    // =====================================================================
    // RETURNS (opens your normal refund screen)
    // =====================================================================
    function openReturns() {
        var root = openShell(); if (!root) return;
        root.innerHTML = '<div class="s3-title"><h2>Returns & Refunds</h2><div class="s3-s">Find the customer\'s receipt, then open the refund screen to choose the items and the refund method. Returned goods go back into stock.</div></div>' +
            '<div class="wdsp-box"><div class="s3-g"><div class="s3-f"><label>Receipt number</label><input id="rt-q" placeholder="e.g. WD-000123" autocomplete="off"></div><div class="s3-f"><label>&nbsp;</label><button type="button" class="s3-pri" data-s3="rtfind">Find receipt</button></div></div><div id="rt-one"></div></div>' +
            '<div class="wdsp-box"><div class="h">Latest sales in this branch</div><div id="rt-list">Loading…</div></div>';
        root.addEventListener('click', function (e) { var t = e.target.closest ? e.target.closest('[data-s3]') : null; if (!t) return; var a = t.getAttribute('data-s3'); if (a === 'rtfind') findReceipt(); else if (a === 'rtrefund') openRefundModal(t.getAttribute('data-id')); });
        root.addEventListener('keydown', function (e) { if (e.target.id === 'rt-q' && e.key === 'Enter') { e.preventDefault(); findReceipt(); } });
        base().child('transactions').orderByChild('date').limitToLast(30).once('value').then(function (s) {
            var rows = []; s.forEach(function (c) { var t = c.val(); if (t && (t.branchId || 'main') === br()) rows.push(Object.assign({ key: c.key }, t)); }); rows.reverse(); el('rt-list').innerHTML = txTable(rows.slice(0, 15));
        }).catch(function () { var l = el('rt-list'); if (l) l.textContent = 'Could not load.'; });
    }
    function txTable(rows) {
        return rows.length ? '<div class="wdsp-cart"><table class="wdsp-t"><thead><tr><th>Receipt</th><th>Date</th><th>Cashier</th><th class="r">Total</th><th></th></tr></thead><tbody>' + rows.map(function (t) {
            var id = t.txId || t.key, done = t.refundStatus === 'Refunded';
            return '<tr><td><b>' + esc(id) + '</b>' + (t.refundStatus && t.refundStatus !== 'Completed' ? '<div class="s3-s" style="color:#b45309">' + esc(t.refundStatus) + '</div>' : '') + '</td><td>' + esc(fmtDT(t.date)) + '</td><td>' + esc(t.staff || t.soldBy || '') + '</td><td class="r">' + money(t.totalAmount) + '</td><td>' + (done ? '<span class="s3-s">Fully refunded</span>' : '<button type="button" class="s3-pri sm" data-s3="rtrefund" data-id="' + esc(id) + '">Refund / return</button>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="wdsp-empty">No sales found.</div>';
    }
    function findReceipt() {
        var q = (el('rt-q').value || '').trim().toUpperCase(), o = el('rt-one'); if (!q) return;
        base().child('transactions/' + q).once('value').then(function (s) { o.innerHTML = s.exists() ? txTable([Object.assign({ key: q }, s.val())]) : '<div class="s3-s" style="color:#b91c1c;margin-top:8px">No receipt with that number.</div>'; });
    }

    // =====================================================================
    // NAVIGATION
    // =====================================================================
    var NAV3 = [['sm-stock-view', '🔢', 'Stock Control'], ['sm-po-view', '📋', 'Purchase Orders'], ['sm-promo-view', '🏷', 'Promotions'], ['sm-label-view', '🖨', 'Barcode Labels'], ['sm-return-view', '↩️', 'Returns & Refunds']];
    function ensureNav3() {
        if (document.querySelector('.wdsm3-nav')) return;
        var m2 = document.querySelectorAll('.wdsm2-nav'), anchor = m2.length ? m2[m2.length - 1] : document.querySelector('.wdsp-nav[data-v="suppliers-view"]'); if (!anchor) return;
        var last = anchor;
        NAV3.forEach(function (n) {
            var b = document.createElement('button'); b.type = 'button'; b.className = 'menu-btn wdsp-nav wdsm3-nav'; b.setAttribute('data-v', n[0]); b.setAttribute('onclick', "switchView('" + n[0] + "')"); b.textContent = n[1] + '  ' + n[2];
            last.parentNode.insertBefore(b, last.nextSibling); last = b;
        });
    }
    (function hookNav() {
        var o = window.switchView; if (typeof o !== 'function' || o.__s3) return;
        var w = function (v) {
            if (VIEWS[v]) {
                if (!isSM()) return o.call(this, 'main-dashboard-view');
                if (!(VIEWS[v] === 'ret' ? canReturn() : canManage())) { alert('Access Restricted: your role cannot open this screen.'); return; }
                if (typeof window.wdspStop === 'function') window.wdspStop();
                if (typeof window.wdspSetView === 'function') window.wdspSetView(v);
                detachItems(); var k = VIEWS[v];
                if (k === 'stock') openStock(); else if (k === 'po') openPO(); else if (k === 'promo') openPromo(); else if (k === 'label') openLabels(); else openReturns();
                return;
            }
            detachItems();
            return o.apply(this, arguments);
        };
        w.__s3 = true; window.switchView = w;
    })();
    setInterval(function () { try { if (sid() && isSM()) { ensureNav3(); loadPromos(); } } catch (e) { /* keep going */ } }, 1200);

    function injectStyle() {
        if (el('wdsm3-style')) return;
        var s = document.createElement('style'); s.id = 'wdsm3-style';
        s.textContent = [
            '#wdsm3-root{max-width:1100px;font-variant-numeric:tabular-nums}#wdsm3-root .wdsp-box{margin-bottom:12px}.s3-title h2{margin:0 0 4px;color:#0b1f4d}.s3-title{margin-bottom:12px}.s3-s{font-size:12px;color:#64748b}',
            '.s3-f{margin-bottom:10px}.s3-f label{display:block;font-size:12px;font-weight:700;color:#475569;margin-bottom:4px}',
            '#wdsm3-root input:not([type=checkbox]),#wdsm3-root select{width:100%;padding:9px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px;box-sizing:border-box;background:#fff}',
            '#wdsm3-root .wdsp-t input.s{width:76px}#wdsm3-root .wdsp-t input.m{width:110px}#wdsm3-root .wdsp-t select{width:auto;max-width:170px}#wdsm3-root .wdsp-t td{white-space:nowrap}',
            '.s3-g{display:grid;grid-template-columns:1fr 1fr;gap:10px}.s3-g4{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;align-items:end}',
            '.s3-pri{width:auto;margin:0;padding:11px 16px;border:none;border-radius:10px;background:#15803d;color:#fff;font-weight:800;font-size:14px;cursor:pointer;display:inline-block}.s3-pri.sm{padding:6px 12px;font-size:12px}.s3-pri:disabled{opacity:.5}',
            '.s3-sec{width:auto;margin:0;padding:9px 13px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;color:#0f172a;font-weight:700;font-size:13px;cursor:pointer;display:inline-block}',
            '.s3-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.s3-acts{display:flex;gap:6px}.s3-acts button{padding:6px 10px;font-size:12px}',
            '.s3-tabs{display:flex;gap:6px;overflow-x:auto;margin-bottom:12px}.s3-tabs button{flex:none;width:auto;margin:0;padding:10px 16px;border:none;border-radius:10px;background:#e2e8f0;color:#334155;font-weight:700;cursor:pointer}.s3-tabs button.on{background:#0b1f4d;color:#fff}',
            '.s3-chips{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.s3-chips span{padding:6px 12px;border-radius:999px;font-weight:800;font-size:13px}',
            '.s3-sel{padding:8px 10px;background:#eff6ff;border-radius:8px;margin-bottom:10px;font-size:14px}.s3-tot{display:flex;justify-content:space-between;align-items:baseline;margin:10px 0;padding:12px;background:#0b1f4d;color:#fff;border-radius:10px}.s3-tot b{font-size:24px}',
            '.s3-ck{display:flex;gap:6px;align-items:center;font-size:13px;margin-bottom:10px}.s3-ck input{width:auto}',
            '#wdsm3-root .res{padding:8px;border:1px solid #eef2f7;border-radius:8px;margin-top:6px;font-size:13px;cursor:pointer}#wdsm3-root .res:hover{background:#f1f5f9}',
            '#wdsm3-root .x{width:28px;height:28px;margin:0;padding:0;border:none;background:#fee2e2;color:#b91c1c;border-radius:6px;cursor:pointer;display:inline-block}',
            '@media (max-width:760px){.s3-g,.s3-g4{grid-template-columns:1fr}}'
        ].join('\n');
        document.head.appendChild(s);
    }

    console.log('Wise Decision supermarket-stage3-patch.js v1 loaded');
})();
