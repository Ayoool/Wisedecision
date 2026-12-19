// ==================== WISE DECISION SUPERMARKET STAGE 2 PATCH v1 ====================
// Load AFTER supermarket-pro-patch.js (v2), with defer:
//     <script src="supermarket-pro-patch.js?v=3" defer></script>
//     <script src="supermarket-stage2-patch.js?v=1" defer></script>
// Only acts for stores whose storeType is "supermarket" (Admin and Manager only).
//
//   1. IMPORT PRODUCTS   Excel / CSV upload, downloadable template, automatic column matching (you can change it),
//                        duplicate-barcode detection (inside the file and against your stock), missing-data checks,
//                        preview, error report, and a success / failed summary. Plan product limits are respected.
//   2. RECEIVE STOCK     supplier, invoice number, scan or search products, quantity in pieces / packs / cartons,
//                        purchase price, line discount, supplier discount, extra costs, batch + expiry, and a Confirm step.
//                        Stock only changes when you confirm. The delivery is saved in the normal supplies history.
//   3. SCAN TO REGISTER  an unknown barcode at the checkout or in Receive Stock opens a quick "new product" form.
//   4. VAT               one VAT rate for the store. Prices already include VAT; the checkout shows how much VAT is inside.
//
// Data written: stores/<id>/inventory/<branch>/<product>  (same fields as before, plus units / brand / sku / taxable)
//               stores/<id>/supplies/<SUP-id>              (same record the Suppliers page already reads)
//               stores/<id>/settings/vatRate

(function () {
    'use strict';
    if (window.__wdS2) return;
    window.__wdS2 = true;

    var VIEWS = { 'sm-receive-view': 'receive', 'sm-import-view': 'import', 'sm-vat-view': 'vat' };

    // ---------- helpers ----------
    function el(i) { return document.getElementById(i); }
    function esc(s) { return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
    function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
    function money(n) { return '₦' + r2(n).toLocaleString(undefined, { maximumFractionDigits: 2 }); }
    function sid() { return typeof currentStoreId !== 'undefined' ? currentStoreId : null; }
    function br() { return (typeof currentBranch !== 'undefined' && currentBranch) ? currentBranch : 'main'; }
    function role() { return typeof currentUserRole !== 'undefined' ? String(currentUserRole || '') : ''; }
    function base() { return firebase.database().ref('stores/' + sid()); }
    function stockOf(p) { return num(p && (p.stock !== undefined ? p.stock : p.stockQty)); }
    function who() { var e = el('user-role-label'); return (e && e.textContent) || role() || 'Staff'; }
    function isSM() { return typeof window.wdIsSupermarket === 'function' && window.wdIsSupermarket(); }
    function canManage() { var r = role().toLowerCase(); return r === 'admin' || r === 'manager'; }
    function normCode(c) { c = String(c == null ? '' : c).trim().toUpperCase().replace(/\s+/g, ''); if (/^\d+$/.test(c)) c = c.replace(/^0+/, ''); return c; }
    function unitsOf(it) { return window.wdspUnitsOf(it); }
    function branchName() { return typeof branchNameOf === 'function' ? branchNameOf(br()) : br(); }
    function toast(msg, bad) {
        var t = el('wdsp-toast');
        if (!t) { t = document.createElement('div'); t.id = 'wdsp-toast'; document.body.appendChild(t); }
        t.className = bad ? 'bad' : ''; t.textContent = msg; t.style.display = 'block';
        clearTimeout(t._h); t._h = setTimeout(function () { t.style.display = 'none'; }, 3000);
    }
    function modal(html) {
        var m = el('wdsm2-modal'); if (m) m.remove();
        m = document.createElement('div'); m.id = 'wdsm2-modal'; m.className = 'wdsp-modal';
        m.innerHTML = '<div>' + html + '</div>'; document.body.appendChild(m);
        m.addEventListener('click', function (e) { if (e.target === m || (e.target.getAttribute && e.target.getAttribute('data-close'))) m.remove(); });
        return m;
    }
    function download(name, text, mime) {
        var b = new Blob(['\ufeff' + text], { type: mime || 'text/csv;charset=utf-8;' }), a = document.createElement('a');
        a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }
    function csvOf(rows) { return rows.map(function (r) { return r.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n'); }

    // plan product limit (same rule as plan-limit-patch.js)
    function limitOk(adding) {
        if (adding < 1) return Promise.resolve(true);
        var s = sid(), db = firebase.database();
        return db.ref('billing/' + s + '/plan').once('value').then(function (p) {
            var pid = p.val(); if (!pid) return true;
            return db.ref('billingSettings/plans/' + pid).once('value').then(function (pl) {
                var max = num((pl.val() || {}).maxProducts); if (max <= 0) return true;
                var cnt = typeof wdnCountProducts === 'function' ? wdnCountProducts(s) : Promise.resolve(Object.keys(inventoryCache[br()] || {}).length);
                return cnt.then(function (have) {
                    if (have + adding <= max) return true;
                    var msg = 'Your plan allows ' + max + ' products and you already have ' + have + '. You cannot add ' + adding + ' more.\nUpgrade your plan to add more.';
                    if (role().toLowerCase() === 'admin' && typeof wdpOpenRenew === 'function') { if (confirm(msg + '\n\nTap OK to upgrade now.')) wdpOpenRenew(s); }
                    else alert(msg);
                    return false;
                });
            });
        }).catch(function () { alert('Could not check your plan limit. Check your connection and try again.'); return false; });
    }

    function openShell() {
        var ws = el('workspace-content'); if (!ws) return null;
        document.querySelectorAll('.view-section').forEach(function (x) { x.classList.remove('active'); });
        var w = el('dashboard-main-wrapper'); if (w) { w.classList.add('active'); w.style.display = 'block'; }
        injectStyle(); ws.innerHTML = '<div id="wdsm2-root"></div>'; return el('wdsm2-root');
    }

    // =====================================================================
    // QUICK REGISTER (unknown barcode)
    // =====================================================================
    function quickRegister(code, done) {
        if (!canManage()) { toast('Barcode ' + code + ' is not registered. Ask a manager to add it.', true); return; }
        var cats = {}; Object.keys(inventoryCache[br()] || {}).forEach(function (id) { var c = (inventoryCache[br()][id] || {}).category; if (c) cats[c] = 1; });
        var m = modal('<div class="wdsp-h">New product <button type="button" data-close="1">Close</button></div>' +
            '<div class="wdsm2-f"><label>Barcode</label><input id="qr-bc" value="' + esc(code || '') + '"></div>' +
            '<div class="wdsm2-f"><label>Product name *</label><input id="qr-name" autocomplete="off"></div>' +
            '<div class="wdsm2-f"><label>Category</label><input id="qr-cat" list="qr-cats"><datalist id="qr-cats">' + Object.keys(cats).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></div>' +
            '<div class="wdsm2-g"><div class="wdsm2-f"><label>Unit name</label><input id="qr-unit" value="Piece"></div><div class="wdsm2-f"><label>Selling price per piece (₦) *</label><input id="qr-price" type="number" min="0" step="any"></div></div>' +
            '<div class="wdsm2-g"><div class="wdsm2-f"><label>Cost per piece (₦)</label><input id="qr-cost" type="number" min="0" step="any"></div><div class="wdsm2-f"><label>Stock now (pieces)</label><input id="qr-stock" type="number" min="0" step="any" value="0"></div></div>' +
            '<div class="wdsm2-s">Also sold as (optional): a pack or carton</div><div class="wdsm2-g3"><input id="qr-un" placeholder="Carton"><input id="qr-uf" type="number" min="2" placeholder="Pieces in it"><input id="qr-up" type="number" min="0" step="any" placeholder="Price ₦"></div>' +
            '<div style="margin-top:12px;display:flex;gap:8px"><button type="button" id="qr-save" class="wdsm2-pri">Save product</button></div>');
        setTimeout(function () { var n = el('qr-name'); if (n) n.focus(); }, 80);
        el('qr-save').onclick = function () {
            var name = el('qr-name').value.trim(), price = num(el('qr-price').value), bc = el('qr-bc').value.trim(), unit = el('qr-unit').value.trim() || 'Piece';
            if (!name) { alert('Enter the product name.'); return; }
            if (price <= 0) { alert('Enter the selling price per piece.'); return; }
            var items = inventoryCache[br()] || {}, dup = null;
            Object.keys(items).forEach(function (id) {
                var it = items[id] || {};
                if (String(it.name || it.productName || '').toLowerCase().trim() === name.toLowerCase()) dup = 'A product called "' + name + '" already exists.';
                if (bc && unitsOf(it).concat([{ barcode: it.barcode }]).some(function (u) { return u.barcode && normCode(u.barcode) === normCode(bc); })) dup = 'That barcode already belongs to "' + (it.name || it.productName) + '".';
            });
            if (dup) { alert(dup); return; }
            var units = [{ name: unit, factor: 1, price: price, barcode: '' }], un = el('qr-un').value.trim(), uf = num(el('qr-uf').value), up = num(el('qr-up').value);
            if (un || uf || up) {
                if (!un || uf < 2 || uf !== Math.floor(uf) || up <= 0) { alert('For the extra unit, enter its name, a whole number of pieces (2 or more) and its price.'); return; }
                units.push({ name: un, factor: uf, price: up, barcode: '' });
            }
            var stock = Math.max(0, num(el('qr-stock').value));
            var obj = { name: name, productName: name, category: el('qr-cat').value.trim(), barcode: bc, baseUnitName: unit, bulkUnitName: '', unitsPerPack: 1, units: units,
                price: price, retailPrice: price, wholesalePrice: 0, piecePrice: 0, costPrice: num(el('qr-cost').value), stock: stock, stockQty: stock, expiry: '', expiryDate: '', taxable: true, branchId: br() };
            var b = el('qr-save'); b.disabled = true; b.textContent = 'Saving…';
            limitOk(1).then(function (ok) {
                if (!ok) { b.disabled = false; b.textContent = 'Save product'; return; }
                var ref = base().child('inventory/' + br()).push();
                return ref.set(obj).then(function () {
                    if (!inventoryCache[br()]) inventoryCache[br()] = {};
                    inventoryCache[br()][ref.key] = obj; m.remove(); toast('Saved: ' + name); if (done) done(ref.key, obj);
                });
            }).catch(function (e) { b.disabled = false; b.textContent = 'Save product'; alert('Could not save: ' + (e && e.message)); });
        };
    }
    window.wdspUnknown = function (code) {
        if (!isSM() || !canManage()) return false;
        if (typeof window.wdspCloseCam === 'function') window.wdspCloseCam();
        quickRegister(code, function (id) { if (typeof window.wdspAddWhenReady === 'function') window.wdspAddWhenReady(id, 0); });
        return true;
    };

    // =====================================================================
    // STOCK RECEIVING
    // =====================================================================
    var R = { items: {}, bc: {}, lines: [], supplier: '', invoice: '', discount: '', extra: '', extraNote: '', notes: '', updCost: true, incExtra: false, q: '', busy: false };

    function loadReceiveItems() {
        R.items = {}; R.bc = {};
        return base().child('inventory/' + br()).once('value').then(function (s) {
            if (!inventoryCache[br()]) inventoryCache[br()] = {};
            s.forEach(function (c) { var v = c.val(); if (v && typeof v === 'object') { R.items[c.key] = v; inventoryCache[br()][c.key] = v; } });
            Object.keys(R.items).forEach(function (id) {
                var it = R.items[id], us = unitsOf(it), k;
                if (it.barcode) { k = normCode(it.barcode); if (k) R.bc[k] = { id: id, ui: 0 }; }
                us.forEach(function (u, i) { if (u.barcode) { k = normCode(u.barcode); if (k) R.bc[k] = { id: id, ui: i }; } });
            });
        });
    }
    function lineCalc(l) { var it = R.items[l.id], u = it ? unitsOf(it)[l.ui] : null; var f = u ? u.factor : 1; var net = r2(num(l.qty) * num(l.price) * (1 - num(l.disc) / 100)); return { factor: f, pieces: r2(num(l.qty) * f), net: net, unit: u }; }
    function totals() {
        var sub = 0; R.lines.forEach(function (l) { sub += lineCalc(l).net; });
        var disc = Math.min(Math.max(0, num(R.discount)), sub), extra = Math.max(0, num(R.extra));
        return { sub: r2(sub), disc: r2(disc), extra: r2(extra), grand: r2(sub - disc + extra) };
    }
    function addRecvLine(id, ui) {
        var it = R.items[id]; if (!it) return;
        var us = unitsOf(it);
        if (ui === undefined || ui === null) { ui = 0; us.forEach(function (u, i) { if (u.factor > us[ui].factor) ui = i; }); }
        var ex = R.lines.filter(function (l) { return l.id === id && l.ui === ui && !l.batch && !l.expiry; })[0];
        if (ex) ex.qty = num(ex.qty) + 1;
        else R.lines.push({ id: id, name: it.name || it.productName || 'Item', ui: ui, qty: 1, price: r2(num(it.costPrice) * us[ui].factor), edited: false, disc: 0, batch: '', expiry: '' });
        rRecv();
    }
    function recvScan(code) {
        code = String(code || '').trim(); if (!code) return;
        var hit = R.bc[normCode(code)];
        if (hit) { addRecvLine(hit.id, hit.ui); return; }
        quickRegister(code, function (id, obj) { R.items[id] = obj; addRecvLine(id, 0); });
    }

    function openReceive() {
        var root = openShell(); if (!root) return;
        if (typeof loadSuppliersCache === 'function') loadSuppliersCache();
        root.innerHTML = '<div class="wdsm2-title"><h2>Receive Stock</h2><div class="wdsm2-s">Record a delivery from a supplier. Your stock changes only when you tap Confirm delivery. Branch: <b>' + esc(branchName()) + '</b></div></div><div id="wdsm2-rbody"><div class="wdsp-box">Loading products…</div></div>';
        bindReceive(root);
        loadReceiveItems().then(function () { rRecv(); setTimeout(function () { if (typeof loadSuppliersCache === 'function') setTimeout(rSuppliers, 900); }, 0); }).catch(function (e) { el('wdsm2-rbody').innerHTML = '<div class="wdsp-box">Could not load products: ' + esc(e.message) + '</div>'; });
    }
    function rSuppliers() { var s = el('rv-sup'); if (!s) return; var cur = R.supplier; s.innerHTML = supplierOptions(cur); }
    function supplierOptions(cur) {
        var sc = typeof suppliersCache !== 'undefined' ? suppliersCache : {};
        return '<option value="">-- Select supplier --</option>' + Object.keys(sc).map(function (id) { return '<option value="' + esc(id) + '"' + (id === cur ? ' selected' : '') + '>' + esc(sc[id].name) + '</option>'; }).join('');
    }
    function rRecv() {
        var b = el('wdsm2-rbody'); if (!b) return;
        var t = totals(), sc = typeof suppliersCache !== 'undefined' ? suppliersCache : {};
        var focus = document.activeElement && document.activeElement.id;
        b.innerHTML =
            '<div class="wdsp-box"><div class="wdsm2-g4"><div class="wdsm2-f"><label>Supplier *</label><select id="rv-sup">' + supplierOptions(R.supplier) + '</select>' + (Object.keys(sc).length ? '' : '<div class="wdsm2-s">No suppliers yet. Add one under Stock Receiving & Suppliers.</div>') + '</div>' +
            '<div class="wdsm2-f"><label>Invoice number</label><input id="rv-inv" value="' + esc(R.invoice) + '" placeholder="Supplier invoice no."></div>' +
            '<div class="wdsm2-f"><label>Date</label><input value="' + esc(new Date().toLocaleDateString()) + '" readonly></div></div></div>' +
            '<div class="wdsp-box"><div class="wdsm2-g"><div class="wdsm2-f"><label>Scan barcode (scanner ready)</label><input id="rv-scan" placeholder="Scan here" autocomplete="off"></div>' +
            '<div class="wdsm2-f"><label>Or search product</label><input id="rv-q" value="' + esc(R.q) + '" placeholder="Name, barcode or SKU" autocomplete="off"></div></div><div id="rv-res"></div></div>' +
            '<div class="wdsp-box"><div class="wdsp-h" style="padding:0 0 8px;border:none">Items received <span>' + R.lines.length + ' line(s)</span></div>' + recvTable() + '</div>' +
            '<div class="wdsp-box"><div class="wdsm2-g4"><div class="wdsm2-f"><label>Supplier discount (₦)</label><input id="rv-disc" type="number" min="0" step="any" value="' + esc(R.discount) + '"></div>' +
            '<div class="wdsm2-f"><label>Extra costs (₦) e.g. transport</label><input id="rv-extra" type="number" min="0" step="any" value="' + esc(R.extra) + '"></div>' +
            '<div class="wdsm2-f"><label>What are the extra costs?</label><input id="rv-xnote" value="' + esc(R.extraNote) + '" placeholder="Transport, loading…"></div></div>' +
            '<label class="wdsm2-ck"><input type="checkbox" id="rv-upd"' + (R.updCost ? ' checked' : '') + '> Update each product\'s cost price from this delivery (supplier discount included)</label>' +
            '<label class="wdsm2-ck"><input type="checkbox" id="rv-inc"' + (R.incExtra ? ' checked' : '') + '> Add the extra costs into the product cost price</label>' +
            '<div class="wdsm2-f"><label>Notes</label><input id="rv-notes" value="' + esc(R.notes) + '"></div>' +
            '<div class="wdsm2-tot"><div><span>Items subtotal</span><b>' + money(t.sub) + '</b></div><div><span>Supplier discount</span><b>-' + money(t.disc) + '</b></div><div><span>Extra costs</span><b>' + money(t.extra) + '</b></div><div class="g"><span>Delivery total</span><b>' + money(t.grand) + '</b></div></div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="wdsm2-pri" id="rv-ok"' + (R.busy ? ' disabled' : '') + '>Confirm delivery & update stock</button><button type="button" class="wdsm2-sec" id="rv-clear">Clear</button></div></div>';
        rResults();
        if (focus && el(focus) && /^rv-(scan|q)$/.test(focus)) el(focus).focus();
    }
    function recvTable() {
        if (!R.lines.length) return '<div class="wdsp-empty">Scan a barcode or search a product to start.</div>';
        return '<div class="wdsp-cart"><table class="wdsp-t"><thead><tr><th>Product</th><th>Unit</th><th>Qty</th><th class="r">Price / unit</th><th>Disc %</th><th>Batch</th><th>Expiry</th><th class="r">Total</th><th></th></tr></thead><tbody>' + R.lines.map(function (l, i) {
            var it = R.items[l.id], us = it ? unitsOf(it) : [], c = lineCalc(l);
            return '<tr><td><b>' + esc(l.name) + '</b><div class="wdsm2-s">Stock now ' + esc(it ? window.wdspBreakdown(it, stockOf(it)) : '') + '</div></td>' +
                '<td>' + (us.length > 1 ? '<select data-rl="unit" data-i="' + i + '">' + us.map(function (u, k) { return '<option value="' + k + '"' + (k === l.ui ? ' selected' : '') + '>' + esc(u.name) + (u.factor > 1 ? ' (' + u.factor + ')' : '') + '</option>'; }).join('') + '</select>' : esc(us[0] ? us[0].name : '')) + '</td>' +
                '<td><input type="number" min="0" step="any" class="s" data-rl="qty" data-i="' + i + '" value="' + l.qty + '"><div class="wdsm2-s">= ' + c.pieces + ' pcs</div></td>' +
                '<td class="r"><input type="number" min="0" step="any" class="m" data-rl="price" data-i="' + i + '" value="' + l.price + '"></td>' +
                '<td><input type="number" min="0" max="100" step="any" class="s" data-rl="disc" data-i="' + i + '" value="' + (num(l.disc) || '') + '" placeholder="0"></td>' +
                '<td><input class="m" data-rl="batch" data-i="' + i + '" value="' + esc(l.batch) + '" placeholder="optional"></td>' +
                '<td><input type="date" data-rl="expiry" data-i="' + i + '" value="' + esc(l.expiry) + '"></td>' +
                '<td class="r"><b>' + money(c.net) + '</b></td><td><button type="button" class="x" data-rl="del" data-i="' + i + '">✕</button></td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    function rResults() {
        var box = el('rv-res'); if (!box) return;
        var q = R.q.toLowerCase().trim(); if (!q) { box.innerHTML = ''; return; }
        var ids = Object.keys(R.items).filter(function (id) { var it = R.items[id]; return String(it.name || it.productName || '').toLowerCase().indexOf(q) !== -1 || String(it.barcode || '').indexOf(q) !== -1 || String(it.sku || '').toLowerCase().indexOf(q) !== -1; }).slice(0, 8);
        box.innerHTML = ids.length ? ids.map(function (id) { var it = R.items[id]; return '<div class="res" data-rl="pick" data-id="' + esc(id) + '"><b>' + esc(it.name || it.productName) + '</b> <span class="wdsm2-s">stock ' + esc(window.wdspBreakdown(it, stockOf(it))) + '</span></div>'; }).join('') :
            '<div class="res">No match. <button type="button" class="wdsm2-sec" data-rl="newp">Register "' + esc(R.q) + '" as a new product</button></div>';
    }
    function bindReceive(root) {
        root.addEventListener('click', function (e) {
            var t = e.target.closest ? e.target.closest('[data-rl],#rv-ok,#rv-clear') : null; if (!t) return;
            if (t.id === 'rv-ok') { confirmDelivery(); return; }
            if (t.id === 'rv-clear') { if (!R.lines.length || confirm('Clear this delivery?')) { R.lines = []; R.invoice = R.discount = R.extra = R.extraNote = R.notes = R.q = ''; rRecv(); } return; }
            var a = t.getAttribute('data-rl');
            if (a === 'pick') { R.q = ''; addRecvLine(t.getAttribute('data-id')); }
            else if (a === 'del') { R.lines.splice(parseInt(t.getAttribute('data-i'), 10), 1); rRecv(); }
            else if (a === 'newp') quickRegister('', function (id, obj) { R.items[id] = obj; R.q = ''; addRecvLine(id, 0); });
        });
        root.addEventListener('input', function (e) {
            var t = e.target;
            if (t.id === 'rv-q') { R.q = t.value; rResults(); }
            else if (t.id === 'rv-inv') R.invoice = t.value; else if (t.id === 'rv-notes') R.notes = t.value; else if (t.id === 'rv-xnote') R.extraNote = t.value;
            else if (t.id === 'rv-disc' || t.id === 'rv-extra') { if (t.id === 'rv-disc') R.discount = t.value; else R.extra = t.value; recalcTotals(); }
        });
        root.addEventListener('change', function (e) {
            var t = e.target;
            if (t.id === 'rv-sup') { R.supplier = t.value; return; }
            if (t.id === 'rv-upd') { R.updCost = t.checked; return; }
            if (t.id === 'rv-inc') { R.incExtra = t.checked; return; }
            var a = t.getAttribute && t.getAttribute('data-rl'); if (!a || a === 'pick' || a === 'del' || a === 'newp') return;
            var l = R.lines[parseInt(t.getAttribute('data-i'), 10)]; if (!l) return;
            if (a === 'unit') { l.ui = parseInt(t.value, 10) || 0; if (!l.edited) { var it = R.items[l.id]; l.price = r2(num(it.costPrice) * unitsOf(it)[l.ui].factor); } }
            else if (a === 'qty') l.qty = num(t.value); else if (a === 'price') { l.price = num(t.value); l.edited = true; } else if (a === 'disc') l.disc = Math.min(100, Math.max(0, num(t.value)));
            else if (a === 'batch') l.batch = t.value.trim(); else if (a === 'expiry') l.expiry = t.value;
            rRecv();
        });
        root.addEventListener('keydown', function (e) {
            if (e.target.id === 'rv-scan' && e.key === 'Enter') { e.preventDefault(); var v = e.target.value; e.target.value = ''; recvScan(v); }
        });
    }
    function recalcTotals() {
        var t = totals(), d = document.querySelector('.wdsm2-tot'); if (!d) return;
        d.innerHTML = '<div><span>Items subtotal</span><b>' + money(t.sub) + '</b></div><div><span>Supplier discount</span><b>-' + money(t.disc) + '</b></div><div><span>Extra costs</span><b>' + money(t.extra) + '</b></div><div class="g"><span>Delivery total</span><b>' + money(t.grand) + '</b></div>';
    }

    function applyLine(l, ctx) {
        var c = lineCalc(l), pieces = c.pieces, ref = base().child('inventory/' + br() + '/' + l.id), nowIso = new Date().toISOString();
        var key = ref.child('batches').push().key, openKey = ref.child('batches').push().key, info = { err: '' };
        var cpp = pieces > 0 ? (c.net * ctx.costFactor) / pieces : 0, wantBatch = !!(l.batch || l.expiry);
        return ref.transaction(function (p) {
            if (p === null || typeof p !== 'object') { info.err = 'missing'; return p; }
            info.err = '';
            var before = stockOf(p), tracked = !!(p.batches && Object.keys(p.batches).length);
            if (tracked && !l.expiry) { info.err = 'This product is tracked by batch: enter the expiry date.'; return; }
            info.before = before; info.after = r2(before + pieces);
            p.stock = info.after; p.stockQty = info.after;
            if (R.updCost && cpp > 0) p.costPrice = Math.round(cpp * 10000) / 10000;
            if (wantBatch) {
                p.batches = p.batches || {};
                if (!tracked && before > 0) p.batches[openKey] = { batchNo: 'Opening stock', expiry: p.expiry || p.expiryDate || '', qty: r2(before), received: r2(before), receivedAt: '2000-01-01T00:00:00.000Z', opening: true, by: who() };
                p.batches[key] = { batchNo: l.batch || '', expiry: l.expiry || '', qty: pieces, received: pieces, receivedAt: nowIso, supplier: ctx.supplierName, by: who() };
                var ex = Object.keys(p.batches).map(function (k) { return p.batches[k]; }).filter(function (b) { return num(b.qty) > 0 && b.expiry; }).map(function (b) { return b.expiry; }).sort()[0] || '';
                p.expiry = ex; p.expiryDate = ex;
            }
            return p;
        }).then(function (res) {
            if (!res.committed) throw new Error(info.err && info.err !== 'missing' ? info.err : (info.err === 'missing' ? 'Product no longer exists' : 'Stock could not be updated'));
            R.items[l.id] = res.snapshot.val(); if (inventoryCache[br()]) inventoryCache[br()][l.id] = R.items[l.id];
            return { name: l.name, productId: l.id, qty: pieces, loosePieces: 0, unitName: c.unit ? c.unit.name : '', unitQty: num(l.qty), unitPrice: num(l.price), discountPct: num(l.disc), costPrice: Math.round(cpp * 10000) / 10000,
                unitsPerPackAtSupply: 1, piecesReceived: pieces, lineCost: c.net, stockBefore: info.before, stockAfter: info.after, retailPrice: null, wholesalePrice: null, batchNo: l.batch || '', expiry: l.expiry || '' };
        });
    }
    function confirmDelivery() {
        if (R.busy) return;
        var sc = typeof suppliersCache !== 'undefined' ? suppliersCache : {};
        if (!R.supplier || !sc[R.supplier]) { alert('Choose the supplier first.'); return; }
        if (!R.lines.length) { alert('Add at least one product received.'); return; }
        for (var i = 0; i < R.lines.length; i++) {
            var l = R.lines[i], it = R.items[l.id];
            if (num(l.qty) <= 0) { alert('"' + l.name + '": enter the quantity received.'); return; }
            if (num(l.price) < 0) { alert('"' + l.name + '": the price cannot be negative.'); return; }
            if (it && it.batches && Object.keys(it.batches).length && !l.expiry) { alert('"' + l.name + '" is tracked by batch. Enter the expiry date of this delivery.'); return; }
        }
        var t = totals();
        if (!confirm('Confirm this delivery?\n\nSupplier: ' + sc[R.supplier].name + '\nItems: ' + R.lines.length + '\nTotal: ' + money(t.grand) + '\n\nStock will be increased now.')) return;
        var costFactor = t.sub > 0 ? (t.sub - t.disc + (R.incExtra ? t.extra : 0)) / t.sub : 1;
        var ctx = { costFactor: costFactor, supplierName: sc[R.supplier].name }, done = [], failed = [], nowIso = new Date().toISOString();
        R.busy = true; rRecv();
        var chain = Promise.resolve();
        R.lines.forEach(function (l) {
            chain = chain.then(function () { return applyLine(l, ctx).then(function (it) { done.push(it); }).catch(function (e) { failed.push(l.name + ': ' + (e && e.message)); }); });
        });
        chain.then(function () {
            if (!done.length) return;
            var supplyId = 'SUP-' + base().child('supplies').push().key, dsub = done.reduce(function (s, x) { return s + x.lineCost; }, 0);
            var total = r2(dsub - t.disc + t.extra);
            return base().child('supplies/' + supplyId).set({ supplyId: supplyId, supplierId: R.supplier, supplierName: ctx.supplierName, branchId: br(), items: done, subtotal: r2(dsub), discount: t.disc, extraCost: t.extra, extraNote: R.extraNote || '',
                invoiceNo: R.invoice || '', totalCost: total, notes: [R.invoice ? 'Invoice ' + R.invoice : '', R.extraNote && t.extra ? 'Extra: ' + R.extraNote : '', R.notes].filter(Boolean).join(' · '), date: nowIso, recordedBy: who(), receiving: true })
                .then(function () { var s = sc[R.supplier]; return base().child('suppliers/' + R.supplier).update({ totalSupplied: num(s.totalSupplied) + total, supplyCount: num(s.supplyCount) + 1, lastSupplyDate: nowIso }); })
                .then(function () { if (typeof loadSuppliersCache === 'function') loadSuppliersCache(); });
        }).then(function () {
            R.busy = false;
            if (failed.length) { R.lines = R.lines.filter(function (l) { return failed.some(function (f) { return f.indexOf(l.name + ':') === 0; }); }); rRecv(); alert('Delivery saved for ' + done.length + ' item(s), but these were NOT added:\n\n' + failed.join('\n') + '\n\nThey are still in the list so you can fix them and confirm again.'); }
            else { R.lines = []; R.invoice = R.discount = R.extra = R.extraNote = R.notes = R.q = ''; rRecv(); toast('Delivery confirmed. Stock updated for ' + done.length + ' item(s).'); }
        }).catch(function (e) { R.busy = false; rRecv(); alert('Could not finish saving the delivery record: ' + (e && e.message) + '\nStock for ' + done.length + ' item(s) WAS already updated. Check the Suppliers page before trying again.'); });
    }

    // =====================================================================
    // IMPORT PRODUCTS
    // =====================================================================
    var FIELDS = [
        ['name', 'Product name', true, ['product name', 'name', 'item name', 'item', 'product', 'description']],
        ['barcode', 'Barcode (piece)', false, ['barcode', 'bar code', 'upc', 'ean', 'piece barcode']],
        ['sku', 'SKU', false, ['sku', 'item code', 'product code']],
        ['category', 'Category / department', false, ['category', 'department', 'dept']],
        ['brand', 'Brand', false, ['brand']],
        ['supplier', 'Supplier', false, ['supplier', 'vendor']],
        ['baseUnit', 'Base unit name', false, ['base unit', 'piece name', 'piece unit', 'unit name']],
        ['piecePrice', 'Selling price per piece', true, ['piece price', 'piece selling price', 'selling price', 'price', 'retail price', 'unit price']],
        ['purchasePrice', 'Purchase price', false, ['purchase price', 'cost price', 'cost', 'buying price']],
        ['purchaseUnit', 'Purchase unit', false, ['purchase unit', 'cost unit', 'buying unit']],
        ['packName', 'Pack name', false, ['pack name']], ['packSize', 'Pieces per pack', false, ['pieces per pack', 'pack size', 'units per pack']],
        ['packPrice', 'Pack selling price', false, ['pack price', 'pack selling price']], ['packBarcode', 'Pack barcode', false, ['pack barcode']],
        ['cartonName', 'Carton name', false, ['carton name']], ['cartonSize', 'Pieces per carton', false, ['pieces per carton', 'carton size', 'units per carton']],
        ['cartonPrice', 'Carton selling price', false, ['carton price', 'carton selling price']], ['cartonBarcode', 'Carton barcode', false, ['carton barcode']],
        ['stock', 'Opening stock', false, ['opening stock', 'stock', 'quantity', 'qty', 'stock qty']], ['stockUnit', 'Stock unit', false, ['stock unit', 'opening stock unit']],
        ['minStock', 'Minimum stock level', false, ['minimum stock', 'min stock', 'minimum stock level', 'reorder level', 'low stock']],
        ['expiry', 'Expiry date', false, ['expiry date', 'expiry', 'exp date', 'expires']], ['taxable', 'Taxable (Yes/No)', false, ['taxable', 'vat', 'tax']]
    ];
    var TEMPLATE_HEAD = ['Product Name', 'Barcode', 'SKU', 'Category', 'Brand', 'Supplier', 'Base Unit', 'Piece Price', 'Purchase Price', 'Purchase Unit', 'Pack Name', 'Pieces Per Pack', 'Pack Price', 'Pack Barcode', 'Carton Name', 'Pieces Per Carton', 'Carton Price', 'Carton Barcode', 'Opening Stock', 'Stock Unit', 'Minimum Stock', 'Expiry Date', 'Taxable'];
    var TEMPLATE_ROWS = [
        ['Coca-Cola 50cl', '6154000123456', 'COC50', 'Beverages', 'Coca-Cola', 'Nigerian Bottling', 'Bottle', '300', '2700', 'Carton', 'Pack', '6', '1700', '6154000123463', 'Carton', '12', '3300', '6154000123470', '4', 'Carton', '24', '2027-06-30', 'Yes'],
        ['Indomie Chicken 70g', '6154000456789', 'IND70', 'Provisions', 'Indomie', 'Dufil', 'Sachet', '150', '5200', 'Carton', '', '', '', '', 'Carton', '40', '5800', '', '10', 'Carton', '40', '', 'Yes'],
        ['Detergent 1kg', '', 'DET1K', 'Household & Cleaning', 'Ariel', '', 'Piece', '2500', '1900', 'Piece', '', '', '', '', '', '', '', '', '20', 'Piece', '5', '', 'Yes']
    ];
    var I = { step: 1, file: '', rows: [], headers: [], map: {}, parsed: [], dupe: 'skip', existing: null, busy: false, result: null, onlyProblems: false };

    function parseCsv(t) {
        t = t.replace(/^\ufeff/, '');
        var first = t.split(/\r?\n/)[0] || '', d = ',';
        if ((first.match(/\t/g) || []).length > (first.match(/,/g) || []).length) d = '\t'; else if ((first.match(/;/g) || []).length > (first.match(/,/g) || []).length) d = ';';
        var rows = [], row = [], f = '', q = false;
        for (var i = 0; i < t.length; i++) {
            var c = t[i];
            if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
            else if (c === '"') q = true;
            else if (c === d) { row.push(f); f = ''; }
            else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); f = ''; rows.push(row); row = []; }
            else f += c;
        }
        if (f !== '' || row.length) { row.push(f); rows.push(row); }
        return rows;
    }
    var xlP = null;
    function loadXLSX() {
        if (window.XLSX) return Promise.resolve();
        if (xlP) return xlP;
        var urls = ['https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'];
        xlP = new Promise(function (res, rej) {
            var i = 0; (function next() {
                if (i >= urls.length) { xlP = null; return rej(new Error('Could not load the Excel reader. Check your internet connection, or save the file as CSV.')); }
                var s = document.createElement('script'); s.src = urls[i++]; s.onload = function () { window.XLSX ? res() : next(); }; s.onerror = next; document.head.appendChild(s);
            })();
        });
        return xlP;
    }
    function downloadTemplate(kind) {
        if (kind === 'csv') { download('wise-decision-supermarket-products-template.csv', csvOf([TEMPLATE_HEAD].concat(TEMPLATE_ROWS))); return; }
        loadXLSX().then(function () {
            var ws = XLSX.utils.aoa_to_sheet([TEMPLATE_HEAD].concat(TEMPLATE_ROWS)), wb = XLSX.utils.book_new();
            ws['!cols'] = TEMPLATE_HEAD.map(function (h) { return { wch: Math.max(12, h.length + 2) }; });
            XLSX.utils.book_append_sheet(wb, ws, 'Products');
            var help = [['HOW TO FILL IN THIS SHEET'], ['Required: Product Name and Piece Price (selling price of ONE piece).'], ['Barcode: format the column as Text so long numbers are not changed to 6.15E+12.'],
                ['Purchase Price + Purchase Unit: what you pay for a Piece, Pack or Carton. The cost per piece is worked out for you.'], ['Pack / Carton columns are optional. Fill name, pieces and price only for units you sell.'],
                ['Opening Stock + Stock Unit: how many you have now, and whether you counted Pieces, Packs or Cartons.'], ['Minimum Stock: low-stock alert level, in pieces.'], ['Expiry Date: 2027-06-30 or 30/06/2027.'], ['Taxable: Yes or No (No = VAT exempt).']];
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(help), 'Instructions');
            XLSX.writeFile(wb, 'wise-decision-supermarket-products-template.xlsx');
        }).catch(function () { downloadTemplate('csv'); toast('Excel library unavailable: downloaded the CSV template instead.', true); });
    }
    function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
    function autoMap(headers) {
        var map = {}, used = {}, nh = headers.map(norm);
        FIELDS.forEach(function (f) { f[3].some(function (syn) { var i = nh.indexOf(syn); if (i >= 0 && !used[i] && map[f[0]] === undefined) { map[f[0]] = i; used[i] = true; return true; } return false; }); });
        FIELDS.forEach(function (f) {
            if (map[f[0]] !== undefined) return;
            f[3].some(function (syn) { for (var i = 0; i < nh.length; i++) { if (!used[i] && nh[i] && nh[i].indexOf(syn) !== -1 && syn.length > 3) { map[f[0]] = i; used[i] = true; return true; } } return false; });
        });
        return map;
    }
    function pn(s) { s = String(s == null ? '' : s).replace(/[₦,\s]/g, ''); if (s === '') return NaN; return Number(s); }
    function pd(s) {
        s = String(s || '').trim(); if (!s) return '';
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
        var m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(s);
        if (m) { var d = +m[1], mo = +m[2], y = +m[3]; if (mo > 12 && d <= 12) { var t = d; d = mo; mo = t; } if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0'); }
        if (/^\d{5}$/.test(s)) { var dt = new Date(Math.round((Number(s) - 25569) * 86400000)); if (!isNaN(dt.getTime())) return dt.toISOString().slice(0, 10); }
        return null;
    }
    function unitFactor(name, units) {
        var n = String(name || '').toLowerCase().trim(); if (!n) return 1;
        var hit = units.filter(function (u) { return u.name.toLowerCase() === n; })[0]; if (hit) return hit.factor;
        if (n === 'piece' || n === 'pieces' || n === 'pc' || n === 'pcs' || n === 'unit' || n === 'item') return 1;
        return null;
    }
    function loadExisting() {
        return base().child('inventory/' + br()).once('value').then(function (s) {
            var ex = { byBc: {}, byName: {}, count: 0 };
            s.forEach(function (c) {
                var it = c.val(); if (!it || typeof it !== 'object') return; ex.count++;
                var nm = String(it.name || it.productName || '').toLowerCase().trim(); if (nm) ex.byName[nm] = { id: c.key, name: it.name || it.productName };
                if (it.barcode) ex.byBc[normCode(it.barcode)] = { id: c.key, name: it.name || it.productName };
                (Array.isArray(it.units) ? it.units : []).forEach(function (u) { if (u && u.barcode) ex.byBc[normCode(u.barcode)] = { id: c.key, name: it.name || it.productName }; });
            });
            I.existing = ex;
        });
    }
    function validateAll() {
        var ex = I.existing || { byBc: {}, byName: {} }, seenB = {}, seenN = {};
        I.parsed = I.rows.map(function (arr, idx) {
            var rowNo = idx + 2, errs = [], g = function (k) { var c = I.map[k]; return (c === undefined || c < 0) ? '' : String(arr[c] == null ? '' : arr[c]).trim(); };
            var name = g('name'), bc = g('barcode'), match = null;
            if (!name) errs.push('Product name is missing');
            var pp = pn(g('piecePrice')); if (isNaN(pp) || pp <= 0) errs.push('Selling price per piece is missing or not a number');
            var baseNm = g('baseUnit') || 'Piece', units = [{ name: baseNm, factor: 1, price: isNaN(pp) ? 0 : pp, barcode: bc }];
            [['pack', 'Pack'], ['carton', 'Carton']].forEach(function (u) {
                var k = u[0], size = pn(g(k + 'Size')), pr = pn(g(k + 'Price')), any = g(k + 'Size') || g(k + 'Price') || g(k + 'Barcode');
                if (!any) return;
                if (isNaN(size) || size < 2 || size !== Math.floor(size)) { errs.push(u[1] + ': pieces must be a whole number of 2 or more'); return; }
                if (isNaN(pr) || pr <= 0) { errs.push(u[1] + ': selling price is missing'); return; }
                units.push({ name: g(k + 'Name') || u[1], factor: size, price: pr, barcode: g(k + 'Barcode') });
            });
            var fs = {}; units.forEach(function (u) { if (fs[u.factor]) errs.push('Two units have the same number of pieces (' + u.factor + ')'); fs[u.factor] = 1; });
            var cost = NaN, pu = g('purchaseUnit'), ppr = pn(g('purchasePrice'));
            if (g('purchasePrice') !== '') {
                if (isNaN(ppr) || ppr < 0) errs.push('Purchase price is not a number');
                else { var pf = unitFactor(pu, units); if (pf === null) errs.push('Purchase unit "' + pu + '" does not match Piece or one of this row\'s units'); else cost = ppr / pf; }
            }
            var stock = 0, sq = pn(g('stock'));
            if (g('stock') !== '') {
                if (isNaN(sq) || sq < 0) errs.push('Opening stock is not a valid number');
                else { var sf = unitFactor(g('stockUnit'), units); if (sf === null) errs.push('Stock unit "' + g('stockUnit') + '" does not match this row\'s units'); else stock = r2(sq * sf); }
            }
            var minS = null; if (g('minStock') !== '') { var mv = pn(g('minStock')); if (isNaN(mv) || mv < 0) errs.push('Minimum stock is not a valid number'); else minS = mv; }
            var expiry = pd(g('expiry')); if (expiry === null) { errs.push('Expiry date "' + g('expiry') + '" is not a valid date'); expiry = ''; }
            var tx = g('taxable').toLowerCase(), taxable = !(tx === 'no' || tx === 'n' || tx === 'false' || tx === '0');
            units.forEach(function (u) { if (u.barcode && /e[+\-]\d+/i.test(u.barcode)) errs.push('Barcode "' + u.barcode + '" looks like scientific notation: format the Barcode column as Text'); });
            // duplicates
            var codes = units.map(function (u) { return u.barcode ? normCode(u.barcode) : ''; });
            codes.forEach(function (c, i) { if (!c) return; if (codes.indexOf(c) !== i) errs.push('The same barcode is used twice in this row'); else if (seenB[c]) errs.push('Duplicate barcode ' + units[i].barcode + ' (also in row ' + seenB[c] + ')'); });
            var nl = name.toLowerCase(); if (nl && seenN[nl]) errs.push('Duplicate product name (also in row ' + seenN[nl] + ')');
            codes.forEach(function (c) { if (c && !seenB[c]) seenB[c] = rowNo; }); if (nl && !seenN[nl]) seenN[nl] = rowNo;
            // existing products
            codes.forEach(function (c, i) { if (!c) return; var h = ex.byBc[c]; if (h) { if (!match) match = h; else if (match.id !== h.id) errs.push('Barcodes in this row belong to two different products'); } });
            if (!match && nl && ex.byName[nl]) match = ex.byName[nl];
            if (match) codes.forEach(function (c) { var h = c && ex.byBc[c]; if (h && h.id !== match.id) errs.push('Barcode already used by "' + h.name + '"'); });
            var status = errs.length ? 'error' : (match ? (I.dupe === 'skip' ? 'skip' : 'update') : 'new');
            return { rowNo: rowNo, raw: arr, status: status, msg: errs.join('; '), name: name, match: match, d: { name: name, category: g('category'), brand: g('brand'), supplier: g('supplier'), sku: g('sku'), units: units, cost: cost, stock: stock, minStock: minS, expiry: expiry, taxable: taxable, barcode: bc } };
        });
    }
    function counts() { var c = { new: 0, update: 0, skip: 0, error: 0 }; I.parsed.forEach(function (p) { c[p.status]++; }); return c; }

    function openImport() { var root = openShell(); if (!root) return; I = { step: 1, file: '', rows: [], headers: [], map: {}, parsed: [], dupe: 'skip', existing: null, busy: false, result: null, onlyProblems: false }; root.innerHTML = '<div class="wdsm2-title"><h2>Import Products</h2><div class="wdsm2-s">Add thousands of products at once from Excel or CSV. Importing into: <b>' + esc(branchName()) + '</b></div></div><div id="wdsm2-ibody"></div>'; bindImport(root); rImport(); }
    function rImport() {
        var b = el('wdsm2-ibody'); if (!b) return;
        if (I.step === 1) {
            b.innerHTML = '<div class="wdsp-box"><div class="h">Step 1. Get the template</div><div class="wdsm2-s">Fill it in (one row per product), then upload it below. You can also upload your own file and match its columns in the next step.</div><div class="wdsm2-row"><button type="button" class="wdsm2-sec" data-im="tx">⬇ Excel template (.xlsx)</button><button type="button" class="wdsm2-sec" data-im="tc">⬇ CSV template</button></div></div>' +
                '<div class="wdsp-box"><div class="h">Step 2. Upload your file</div><input type="file" id="im-file" accept=".xlsx,.xls,.csv,.txt"><div id="im-msg" class="wdsm2-s" style="margin-top:8px"></div></div>';
        } else if (I.step === 2) {
            var opts = function (sel) { return '<option value="-1">(not in my file)</option>' + I.headers.map(function (h, i) { return '<option value="' + i + '"' + (sel === i ? ' selected' : '') + '>' + esc(h || ('Column ' + (i + 1))) + '</option>'; }).join(''); };
            b.innerHTML = '<div class="wdsp-box"><div class="h">Match your columns <span class="wdsm2-s">' + esc(I.file) + ' · ' + I.rows.length + ' rows</span></div><div class="wdsm2-s">We matched what we could. Check each line, change if needed. * = required.</div>' +
                FIELDS.map(function (f) { return '<div class="wdsm2-map"><span>' + esc(f[1]) + (f[2] ? ' *' : '') + '</span><select data-map="' + f[0] + '">' + opts(I.map[f[0]] === undefined ? -1 : I.map[f[0]]) + '</select></div>'; }).join('') +
                '<div class="wdsm2-row" style="margin-top:12px"><button type="button" class="wdsm2-sec" data-im="back1">Back</button><button type="button" class="wdsm2-pri" data-im="check">Check my data</button></div></div>';
        } else if (I.step === 3) {
            var c = counts(), list = I.parsed.filter(function (p) { return !I.onlyProblems || p.status === 'error'; }).slice(0, 150);
            var col = { new: '#15803d', update: '#1d4ed8', skip: '#64748b', error: '#b91c1c' }, lab = { new: 'New', update: 'Update', skip: 'Skip', error: 'Error' };
            b.innerHTML = '<div class="wdsp-box"><div class="h">Preview</div><div class="wdsm2-chips"><span style="background:#dcfce7;color:#166534">' + c.new + ' new</span><span style="background:#dbeafe;color:#1e40af">' + c.update + ' to update</span><span style="background:#e2e8f0;color:#475569">' + c.skip + ' skipped</span><span style="background:#fee2e2;color:#991b1b">' + c.error + ' with errors</span></div>' +
                '<div class="wdsm2-f"><label>Products that already exist (same barcode or name)</label><select id="im-dupe"><option value="skip"' + (I.dupe === 'skip' ? ' selected' : '') + '>Skip them</option><option value="update"' + (I.dupe === 'update' ? ' selected' : '') + '>Update their details and prices (stock is not changed)</option></select></div>' +
                '<label class="wdsm2-ck"><input type="checkbox" id="im-prob"' + (I.onlyProblems ? ' checked' : '') + '> Show only rows with errors</label>' +
                '<div class="wdsp-cart" style="max-height:340px"><table class="wdsp-t"><thead><tr><th>Row</th><th>Product</th><th>Units</th><th class="r">Cost / piece</th><th>Stock</th><th>Result</th></tr></thead><tbody>' + list.map(function (p) {
                    return '<tr><td>' + p.rowNo + '</td><td>' + esc(p.name || '—') + '</td><td>' + esc(p.d.units.map(function (u) { return u.name + (u.factor > 1 ? ' ×' + u.factor : '') + ' ' + money(u.price); }).join(' · ')) + '</td><td class="r">' + (isNaN(p.d.cost) ? '—' : money(p.d.cost)) + '</td><td>' + p.d.stock + '</td><td><b style="color:' + col[p.status] + '">' + lab[p.status] + '</b>' + (p.msg ? '<div class="wdsm2-s" style="color:#b91c1c;white-space:normal;max-width:260px">' + esc(p.msg) + '</div>' : '') + '</td></tr>';
                }).join('') + '</tbody></table></div>' + (I.parsed.length > 150 ? '<div class="wdsm2-s">Showing the first 150 rows only; all rows are imported.</div>' : '') +
                '<div class="wdsm2-row" style="margin-top:12px"><button type="button" class="wdsm2-sec" data-im="back2">Back</button>' + (c.error ? '<button type="button" class="wdsm2-sec" data-im="errs">⬇ Error report</button>' : '') +
                '<button type="button" class="wdsm2-pri" data-im="go"' + (c.new + c.update ? '' : ' disabled') + '>Import ' + (c.new + c.update) + ' product(s)</button></div><div class="wdsm2-s" style="margin-top:6px">Rows with errors are left out. Fix them in your file and import again.</div></div>';
        } else if (I.step === 4) {
            var r = I.result;
            b.innerHTML = '<div class="wdsp-box"><div class="h">' + (I.busy ? 'Importing…' : 'Import finished') + '</div>' + (I.busy ? '<div class="wdsm2-s" id="im-prog">Please keep this page open.</div>' :
                '<div class="wdsm2-chips"><span style="background:#dcfce7;color:#166534">' + r.created + ' added</span><span style="background:#dbeafe;color:#1e40af">' + r.updated + ' updated</span><span style="background:#e2e8f0;color:#475569">' + r.skipped + ' skipped</span><span style="background:#fee2e2;color:#991b1b">' + r.failed.length + ' failed</span></div>' +
                (r.failed.length ? '<div class="wdsm2-s" style="color:#b91c1c">Some rows could not be saved. Download the error report, fix them and import again.</div>' : '') +
                '<div class="wdsm2-row" style="margin-top:12px">' + (r.failed.length ? '<button type="button" class="wdsm2-sec" data-im="errs">⬇ Error report</button>' : '') + '<button type="button" class="wdsm2-sec" data-im="again">Import another file</button><button type="button" class="wdsm2-pri" onclick="switchView(\'inventory-view\')">View products</button></div>') + '</div>';
        }
    }
    function readFile(file) {
        var msg = el('im-msg'); if (msg) msg.textContent = 'Reading file…';
        var done = function (rows) {
            rows = rows.filter(function (r) { return r.some(function (c) { return String(c == null ? '' : c).trim() !== ''; }); });
            if (rows.length < 2) { if (msg) msg.textContent = 'The file has no product rows. Use the first row for headings and one product per row after it.'; return; }
            I.file = file.name; I.headers = rows[0].map(function (h) { return String(h == null ? '' : h).trim(); }); I.rows = rows.slice(1); I.map = autoMap(I.headers); I.step = 2; rImport();
        };
        var fail = function (e) { if (msg) msg.textContent = 'Could not read that file: ' + ((e && e.message) || e); };
        if (/\.(xlsx|xls)$/i.test(file.name)) {
            loadXLSX().then(function () {
                var fr = new FileReader(); fr.onerror = fail;
                fr.onload = function () { try { var wb = XLSX.read(new Uint8Array(fr.result), { type: 'array' }), ws = wb.Sheets[wb.SheetNames[0]]; done(XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' })); } catch (e) { fail(e); } };
                fr.readAsArrayBuffer(file);
            }).catch(fail);
        } else { var fr = new FileReader(); fr.onerror = fail; fr.onload = function () { try { done(parseCsv(String(fr.result))); } catch (e) { fail(e); } }; fr.readAsText(file); }
    }
    function errorReport() {
        var rows = [['Row', 'Product', 'Problem'].concat(I.headers)];
        I.parsed.filter(function (p) { return p.status === 'error'; }).forEach(function (p) { rows.push([p.rowNo, p.name, p.msg].concat(p.raw)); });
        if (I.result) I.result.failed.forEach(function (f) { rows.push([f.rowNo, f.name, 'Not saved: ' + f.msg].concat(f.raw)); });
        download('import-error-report.csv', csvOf(rows));
    }
    function runImport() {
        var todo = I.parsed.filter(function (p) { return p.status === 'new' || p.status === 'update'; }), newCount = todo.filter(function (p) { return p.status === 'new'; }).length;
        I.busy = true; I.step = 4; I.result = { created: 0, updated: 0, skipped: I.parsed.filter(function (p) { return p.status === 'skip'; }).length, failed: [] }; rImport();
        limitOk(newCount).then(function (ok) {
            if (!ok) { I.busy = false; I.step = 3; rImport(); return; }
            var ref = base().child('inventory/' + br()), chunks = [], i;
            for (i = 0; i < todo.length; i += 200) chunks.push(todo.slice(i, i + 200));
            var chain = Promise.resolve(), doneN = 0;
            chunks.forEach(function (ch) {
                chain = chain.then(function () {
                    var u = {}, created = 0, updated = 0;
                    ch.forEach(function (p) {
                        var d = p.d, uni = d.units, pu = uni[0];
                        if (p.status === 'new') {
                            var key = ref.push().key, o = { name: d.name, productName: d.name, category: d.category, brand: d.brand, supplierName: d.supplier, sku: d.sku, barcode: d.barcode, baseUnitName: pu.name, bulkUnitName: '', unitsPerPack: 1, units: uni,
                                price: pu.price, retailPrice: pu.price, wholesalePrice: 0, piecePrice: 0, costPrice: isNaN(d.cost) ? 0 : Math.round(d.cost * 10000) / 10000, stock: d.stock, stockQty: d.stock,
                                lowStockThreshold: d.minStock, expiry: d.expiry, expiryDate: d.expiry, taxable: d.taxable, branchId: br() };
                            u[key] = o; created++;
                        } else {
                            var id = p.match.id, set = function (f, v) { u[id + '/' + f] = v; };
                            set('units', uni); set('baseUnitName', pu.name); set('bulkUnitName', ''); set('unitsPerPack', 1); set('price', pu.price); set('retailPrice', pu.price); set('taxable', d.taxable); set('barcode', d.barcode || null);
                            if (d.category) set('category', d.category); if (d.brand) set('brand', d.brand); if (d.supplier) set('supplierName', d.supplier); if (d.sku) set('sku', d.sku);
                            if (!isNaN(d.cost)) set('costPrice', Math.round(d.cost * 10000) / 10000); if (d.minStock !== null) set('lowStockThreshold', d.minStock); if (d.expiry) { set('expiry', d.expiry); set('expiryDate', d.expiry); }
                            updated++;
                        }
                    });
                    return ref.update(u).then(function () { I.result.created += created; I.result.updated += updated; }).catch(function (e) {
                        ch.forEach(function (p) { I.result.failed.push({ rowNo: p.rowNo, name: p.name, msg: (e && e.message) || 'save failed', raw: p.raw }); });
                    }).then(function () { doneN += ch.length; var pr = el('im-prog'); if (pr) pr.textContent = 'Saved ' + doneN + ' of ' + todo.length + '…'; });
                });
            });
            return chain.then(function () { I.busy = false; I.existing = null; rImport(); });
        }).catch(function (e) { I.busy = false; I.result.failed.push({ rowNo: '', name: '', msg: (e && e.message) || 'error', raw: [] }); rImport(); });
    }
    function bindImport(root) {
        root.addEventListener('click', function (e) {
            var t = e.target.closest ? e.target.closest('[data-im]') : null; if (!t) return; var a = t.getAttribute('data-im');
            if (a === 'tx') downloadTemplate('xlsx'); else if (a === 'tc') downloadTemplate('csv');
            else if (a === 'back1') { I.step = 1; rImport(); } else if (a === 'back2') { I.step = 2; rImport(); }
            else if (a === 'check') {
                if (I.map.name === undefined || I.map.name < 0 || I.map.piecePrice === undefined || I.map.piecePrice < 0) { alert('Product name and Selling price per piece must be matched to a column.'); return; }
                t.disabled = true; t.textContent = 'Checking…';
                loadExisting().then(function () { validateAll(); I.step = 3; rImport(); }).catch(function (er) { t.disabled = false; t.textContent = 'Check my data'; alert('Could not check against your current products: ' + er.message); });
            }
            else if (a === 'errs') errorReport();
            else if (a === 'go') { if (confirm('Import ' + (counts().new + counts().update) + ' product(s) into ' + branchName() + '?')) runImport(); }
            else if (a === 'again') openImport();
        });
        root.addEventListener('change', function (e) {
            var t = e.target;
            if (t.id === 'im-file' && t.files && t.files[0]) readFile(t.files[0]);
            else if (t.getAttribute && t.getAttribute('data-map')) { var v = parseInt(t.value, 10); I.map[t.getAttribute('data-map')] = v; }
            else if (t.id === 'im-dupe') { I.dupe = t.value; validateAll(); rImport(); }
            else if (t.id === 'im-prob') { I.onlyProblems = t.checked; rImport(); }
        });
    }

    // =====================================================================
    // VAT
    // =====================================================================
    function openVat() {
        var root = openShell(); if (!root) return;
        root.innerHTML = '<div class="wdsm2-title"><h2>VAT & Tax</h2></div><div class="wdsp-box"><div class="wdsm2-f"><label>VAT rate (%)</label><input id="vat-rate" type="number" min="0" max="100" step="any" value="' + esc(num(window.wdspVatRate) || '') + '" placeholder="e.g. 7.5"></div>' +
            '<div class="wdsm2-s" style="line-height:1.5">Your selling prices already include VAT. At the checkout, the total does not change; a line shows how much VAT is inside it. Leave empty or 0 to hide it. To exempt a product, put <b>No</b> in the Taxable column when you import it.</div>' +
            '<div style="margin-top:12px"><button type="button" class="wdsm2-pri" id="vat-save">Save</button></div></div>';
        el('vat-save').onclick = function () {
            var v = Math.max(0, Math.min(100, num(el('vat-rate').value)));
            base().child('settings/vatRate').set(v).then(function () { window.wdspVatRate = v; if (window.wdspRefresh) window.wdspRefresh(); toast('VAT rate saved'); }).catch(function (e) { alert('Could not save: ' + e.message); });
        };
    }
    var vatFor = null;
    function loadVat() {
        var s = sid(); if (!s || vatFor === s) return; vatFor = s;
        base().child('settings/vatRate').once('value').then(function (x) { window.wdspVatRate = num(x.val()); if (window.wdspRefresh) window.wdspRefresh(); }).catch(function () { vatFor = null; });
    }

    // =====================================================================
    // NAVIGATION
    // =====================================================================
    var NAV2 = [['sm-receive-view', '📥', 'Receive Stock'], ['sm-import-view', '📄', 'Import Products'], ['sm-vat-view', '🧾', 'VAT & Tax']];
    function ensureNav2() {
        var anchor = document.querySelector('.wdsp-nav[data-v="suppliers-view"]');
        if (!anchor || document.querySelector('.wdsm2-nav')) return;
        var last = anchor;
        NAV2.forEach(function (n) {
            var b = document.createElement('button'); b.type = 'button'; b.className = 'menu-btn wdsp-nav wdsm2-nav'; b.setAttribute('data-v', n[0]);
            b.setAttribute('onclick', "switchView('" + n[0] + "')"); b.textContent = n[1] + '  ' + n[2];
            last.parentNode.insertBefore(b, last.nextSibling); last = b;
        });
    }
    (function hookNav() {
        var o = window.switchView; if (typeof o !== 'function' || o.__s2) return;
        var w = function (v) {
            if (VIEWS[v]) {
                if (!isSM()) return o.call(this, 'main-dashboard-view');
                if (!canManage()) { alert('Access Restricted: only the Admin and Manager can use this.'); return; }
                if (typeof window.wdspStop === 'function') window.wdspStop();
                if (typeof window.wdspSetView === 'function') window.wdspSetView(v);
                if (VIEWS[v] === 'receive') openReceive(); else if (VIEWS[v] === 'import') openImport(); else openVat();
                return;
            }
            return o.apply(this, arguments);
        };
        w.__s2 = true; window.switchView = w;
    })();
    setInterval(function () { try { if (sid() && isSM()) { ensureNav2(); loadVat(); } } catch (e) { /* keep going */ } }, 1200);

    function injectStyle() {
        if (el('wdsm2-style')) return;
        var s = document.createElement('style'); s.id = 'wdsm2-style';
        s.textContent = [
            '#wdsm2-root{max-width:1100px;font-variant-numeric:tabular-nums}#wdsm2-root .wdsp-box{margin-bottom:12px}.wdsm2-title h2{margin:0 0 4px;color:#0b1f4d}.wdsm2-title{margin-bottom:12px}',
            '.wdsm2-s{font-size:12px;color:#64748b}.wdsm2-f{margin-bottom:10px}.wdsm2-f label{display:block;font-size:12px;font-weight:700;color:#475569;margin-bottom:4px}',
            '.wdsm2-f input,.wdsm2-f select,.wdsm2-map select,#wdsm2-root .wdsp-t input,#wdsm2-root .wdsp-t select,.wdsm2-g3 input{width:100%;padding:9px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px;box-sizing:border-box;background:#fff}',
            '.wdsm2-g{display:grid;grid-template-columns:1fr 1fr;gap:10px}.wdsm2-g3{display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:8px}.wdsm2-g4{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}',
            '.wdsm2-pri{width:auto;margin:0;padding:12px 18px;border:none;border-radius:10px;background:#15803d;color:#fff;font-weight:800;font-size:14px;cursor:pointer;display:inline-block}.wdsm2-pri:disabled{opacity:.5}',
            '.wdsm2-sec{width:auto;margin:0;padding:10px 14px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;color:#0f172a;font-weight:700;font-size:13px;cursor:pointer;display:inline-block}',
            '.wdsm2-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.wdsm2-ck{display:flex;gap:8px;align-items:center;font-size:13px;margin:6px 0;color:#334155}.wdsm2-ck input{width:auto}',
            '.wdsm2-map{display:grid;grid-template-columns:1fr 1.2fr;gap:8px;align-items:center;padding:5px 0;border-bottom:1px solid #eef2f7;font-size:13px;font-weight:600}',
            '.wdsm2-chips{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.wdsm2-chips span{padding:6px 12px;border-radius:999px;font-weight:800;font-size:13px}',
            '.wdsm2-tot{display:flex;gap:18px;flex-wrap:wrap;margin:10px 0;font-size:13px;color:#334155}.wdsm2-tot div{display:flex;flex-direction:column}.wdsm2-tot b{font-size:16px;color:#0f172a}.wdsm2-tot .g b{font-size:24px;color:#15803d}',
            '#wdsm2-root .res{padding:8px;border:1px solid #eef2f7;border-radius:8px;margin-top:6px;font-size:13px;cursor:pointer}#wdsm2-root .res:hover{background:#f1f5f9}',
            '#wdsm2-root .wdsp-t input.s{width:70px}#wdsm2-root .wdsp-t input.m{width:110px}#wdsm2-root .wdsp-t td{white-space:nowrap}',
            '.wdsm2-f select{margin-top:0}',
            '@media (max-width:760px){.wdsm2-g,.wdsm2-g4,.wdsm2-g3,.wdsm2-map{grid-template-columns:1fr}}'
        ].join('\n');
        document.head.appendChild(s);
    }

    console.log('Wise Decision supermarket-stage2-patch.js v1 loaded');
})();
