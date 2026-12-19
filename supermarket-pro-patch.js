// ==================== WISE DECISION SUPERMARKET PRO PATCH v1 (Stage 1) ====================
// REPLACES supermarket-patch.js. In app.html swap the old tag for:
//     <script src="supermarket-pro-patch.js?v=1" defer></script>      (keep it LAST)
// Only acts when stores/<id>/storeType === "supermarket". Every other store type is untouched.
//
// STAGE 1 contains
//   1. Dark-blue supermarket sidebar (links to your existing modules under supermarket names)
//   2. Supermarket dashboard (today's sales, baskets, items, average basket, stock health, shortcuts)
//   3. Wide-screen checkout (opens when the sidebar "POS / Fast Checkout" or switchView('pos-view') is used):
//        left = barcode / search / categories / product tiles, centre = cart, right = customer + totals + payment,
//        bottom = Cash, Card, Transfer, Split, Hold, Cancel, Complete.  Stacks vertically on phones.
//        Scanner guns (USB / Bluetooth) and phone-camera scanning.
//   4. Selling units: piece / pack / carton / crate ... each with its own selling price and optional barcode.
//        Added to the Add / Edit Product window ("Selling units & prices").
//
// HOW IT STAYS SAFE
//   * Stock is ONE number in the smallest unit (pieces): product.stock, unitsPerPack = 1. Selling a carton takes 12 off.
//   * product.units = [{name, factor, price, barcode}]  <- the only new product field.
//   * A sale is written as a normal pendingOrders record and finished by your own completeSplitCheckout(), so stock
//     deduction (+ batches), cost-at-sale for profit, customer credit, refunds, receipts and reports all keep working.
//   * Cart lines use the same fields as the old POS (saleUnit / unitsPerPack / piecesNeeded ...), so refunds restock the
//     right number of pieces.
//   * Held sales use the same stores/<id>/heldCarts path as the old POS.
//   * Card and Transfer are both saved as "Transfer / POS" (your database has cash, transfer and credit only).

(function () {
    'use strict';
    if (window.__wdSP) return;
    window.__wdSP = true;

    var TYPE = 'supermarket', DAY = 86400000;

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
    function todayStr() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    function normCode(c) { c = String(c == null ? '' : c).trim().toUpperCase().replace(/\s+/g, ''); if (/^\d+$/.test(c)) c = c.replace(/^0+/, ''); return c; }
    function who() { var e = el('user-role-label'); return (e && e.textContent) || role() || 'Staff'; }

    function toast(msg, bad) {
        var t = el('wdsp-toast');
        if (!t) { t = document.createElement('div'); t.id = 'wdsp-toast'; document.body.appendChild(t); }
        t.className = bad ? 'bad' : '';
        t.textContent = msg; t.style.display = 'block';
        clearTimeout(t._h); t._h = setTimeout(function () { t.style.display = 'none'; }, 2600);
    }
    function beep(ok) {
        try {
            var C = window.AudioContext || window.webkitAudioContext;
            if (C) { var x = beep.c || (beep.c = new C()), o = x.createOscillator(), g = x.createGain(); o.connect(g); g.connect(x.destination); o.frequency.value = ok ? 1000 : 280; g.gain.value = 0.07; o.start(); o.stop(x.currentTime + (ok ? 0.08 : 0.25)); }
            if (navigator.vibrate) navigator.vibrate(ok ? 30 : [70, 50, 70]);
        } catch (e) { /* sound is optional */ }
    }

    // ---------- is this store a supermarket? ----------
    var types = {}, typeTry = {};
    function loadType() {
        var s = sid();
        if (!s || s === 'SUPER_ADMIN' || typeof firebase === 'undefined') return Promise.resolve('');
        if (types[s] !== undefined) return Promise.resolve(types[s]);
        if (typeTry[s] && Date.now() - typeTry[s] < 5000) return Promise.resolve('');
        typeTry[s] = Date.now();
        return firebase.database().ref('stores/' + s + '/storeType').once('value').then(function (x) {
            types[s] = String(x.val() || '').toLowerCase().trim(); return types[s];
        }).catch(function () { return ''; });
    }
    function isSM() { var s = sid(); return !!s && s !== 'SUPER_ADMIN' && types[s] === TYPE; }
    window.wdIsSupermarket = isSM;

    // ---------- selling units ----------
    function baseName(it) { return (it.baseUnitName && String(it.baseUnitName).trim()) || 'Piece'; }
    function unitsOf(it) {
        var u = Array.isArray(it.units) ? it.units.filter(function (x) { return x && num(x.factor) >= 1 && String(x.name || '').trim(); }) : [];
        if (u.length) {
            u = u.map(function (x) { return { name: String(x.name).trim(), factor: num(x.factor), price: num(x.price), barcode: x.barcode ? String(x.barcode) : '' }; });
            if (!u.some(function (x) { return x.factor === 1; })) u.push({ name: baseName(it), factor: 1, price: num(it.piecePrice) || num(it.price), barcode: '' });
        } else if (it.soldByWeight) {
            u = [{ name: it.weightUnit || 'Kg', factor: 1, price: num(it.price || it.retailPrice), barcode: '', weight: true }];
        } else {
            var upp = num(it.unitsPerPack) || 1, price = num(it.price || it.retailPrice);
            if (upp > 1) {
                u = [{ name: baseName(it), factor: 1, price: num(it.piecePrice) > 0 ? num(it.piecePrice) : r2(price / upp), barcode: '' },
                     { name: (it.bulkUnitName && String(it.bulkUnitName).trim()) || 'Pack', factor: upp, price: price, barcode: '' }];
            } else u = [{ name: baseName(it), factor: 1, price: price, barcode: '' }];
        }
        u.sort(function (a, b) { return a.factor - b.factor; });
        return u;
    }
    function breakdown(it, pieces) {
        var us = unitsOf(it).slice().sort(function (a, b) { return b.factor - a.factor; }), left = r2(pieces), parts = [];
        us.forEach(function (x) { if (x.factor > 1 && left >= x.factor) { var n = Math.floor(left / x.factor); parts.push(n + ' ' + x.name + (n > 1 ? 's' : '')); left = r2(left - n * x.factor); } });
        var b = us.filter(function (x) { return x.factor === 1; })[0];
        if (left > 0 || !parts.length) parts.push(left + ' ' + (b ? b.name : 'pc') + ((left !== 1 && !(b && b.weight)) ? 's' : ''));
        return parts.join(' + ');
    }
    // pieces that can really be sold: expired batches never count
    function avail(it) {
        var st = stockOf(it), bt = window.__wdbt;
        var bl = (bt && it.batches) ? bt.batchList(it).filter(function (b) { return b.qty > 0; }) : [];
        if (!bl.length) return st;
        var t = todayStr();
        return bl.filter(function (b) { return !(b.expiry && b.expiry < t); }).reduce(function (s, b) { return s + b.qty; }, 0);
    }

    // ---------- checkout state ----------
    var P = { on: false, items: {}, bc: {}, ref: null, branch: null, ready: false, q: '', cat: 'all', method: 'cash', tender: '', paying: false,
              receiptPending: false, change: 0, splitTx: null, view: '', timer: null, clock: null };

    function detach() {
        if (P.ref) { try { P.ref.off(); } catch (e) { /* ignore */ } P.ref = null; }
    }
    function stopCheckout() {
        P.on = false; detach(); closeCam();
        if (P.clock) { clearInterval(P.clock); P.clock = null; }
        document.body.classList.remove('wdsp-wide');
    }

    function loadProducts() {
        detach();
        var b = br(); P.branch = b; P.items = {}; P.bc = {}; P.ready = false;
        if (!inventoryCache[b]) inventoryCache[b] = {};
        var ref = base().child('inventory/' + b); P.ref = ref;
        var up = function (s) { var v = s.val(); if (v && typeof v === 'object') { P.items[s.key] = v; inventoryCache[b][s.key] = v; sched(); } };
        ref.on('child_added', up); ref.on('child_changed', up);
        ref.on('child_removed', function (s) { delete P.items[s.key]; if (inventoryCache[b]) delete inventoryCache[b][s.key]; sched(); });
        ref.once('value').then(function () { P.ready = true; sched(); });
    }
    function sched() { if (P.timer) return; P.timer = setTimeout(function () { P.timer = null; if (P.on) { buildIndex(); rTiles(); rCart(); } }, 90); }
    function buildIndex() {
        var m = {};
        Object.keys(P.items).forEach(function (id) {
            var it = P.items[id], us = unitsOf(it), k;
            if (it.barcode) { k = normCode(it.barcode); var pi = 0; us.forEach(function (u, i) { if (u.factor === 1) pi = i; }); if (k) m[k] = { id: id, ui: pi }; }
            us.forEach(function (u, i) { if (u.barcode) { k = normCode(u.barcode); if (k) m[k] = { id: id, ui: i }; } });
        });
        P.bc = m;
    }

    // ---------- cart ----------
    function cartPieces(id, skip) { return currentCart.reduce(function (s, l, i) { return (l.id === id && i !== skip) ? s + (num(l.piecesNeeded) || 0) : s; }, 0); }
    function cartTotal() { return r2(currentCart.reduce(function (s, l) { return s + num(l.total); }, 0)); }
    function setLine(l, it, u, qty, disc) {
        var eff = r2(u.price * (1 - disc / 100));
        l.listPrice = u.price; l.discountPct = disc; l.price = eff; l.qty = qty;
        l.unitName = u.name; l.unitFactor = u.factor;
        l.saleUnit = u.weight ? u.name : (u.factor === 1 ? 'Piece' : 'Pack');
        l.unitsPerPack = u.factor; l.piecesNeeded = r2(qty * u.factor); l.total = r2(qty * eff);
        l.baseUnitName = u.factor === 1 ? u.name : baseName(it); l.bulkUnitName = u.factor === 1 ? '' : u.name;
        l.customerType = 'Retail';
    }
    function lowMsg(it, id, need, skip) {
        var left = Math.max(0, avail(it) - cartPieces(id, skip));
        toast('Only ' + breakdown(it, left) + ' left of ' + (it.name || it.productName), true); beep(false);
    }
    function addLine(id, ui, qty) {
        var it = P.items[id]; if (!it) return false;
        var us = unitsOf(it), u = us[ui] || us[0]; qty = qty || 1;
        if (cartPieces(id) + u.factor * qty > avail(it) + 1e-9) { lowMsg(it, id); return false; }
        var ex = null;
        currentCart.forEach(function (l) { if (!ex && l.id === id && l.unitName === u.name && (!num(l.discountPct) || l.promoAuto)) ex = l; });
        if (ex) setLine(ex, it, u, r2(ex.qty + qty), num(ex.discountPct));
        else {
            var l = { id: id, name: it.name || it.productName || 'Item' }, pr = (typeof window.wdspPromoFor === 'function') ? window.wdspPromoFor(id, it, u) : null;
            setLine(l, it, u, qty, pr ? pr.pct : 0);
            if (pr) { l.promoAuto = true; l.promoName = pr.name; }
            currentCart.push(l);
        }
        rCart(); return true;
    }
    function onScan(code) {
        code = String(code || '').trim(); if (!code) return false;
        var hit = P.bc[normCode(code)];
        if (!hit) {
            beep(false);
            if (typeof window.wdspUnknown === 'function' && window.wdspUnknown(code)) return false;   // Stage 2: offer to register it
            toast('Barcode not found: ' + code, true); return false;
        }
        var ok = addLine(hit.id, hit.ui, 1); if (ok) beep(true); return ok;
    }

    // ---------- drawing ----------
    var SHELL =
        '<div id="wdsp-root" class="wdsp-pos">' +
        '<div class="wdsp-top"><div class="b"><b id="wdsp-store"></b><span id="wdsp-branch"></span></div>' +
        '<div class="m"><span>Cashier: <b id="wdsp-cashier"></b></span><span>Next receipt: <b id="wdsp-txn">…</b></span><span id="wdsp-clock"></span></div>' +
        '<button type="button" data-act="wide" title="Hide or show the menu">⛶</button></div>' +
        '<div class="wdsp-grid">' +
        '<section class="wdsp-l"><div class="wdsp-sc"><input id="wdsp-scan" placeholder="Scan a barcode here" autocomplete="off"><button type="button" data-act="cam">📷 Camera</button></div>' +
        '<div class="wdsp-sc"><input id="wdsp-q" placeholder="Search product name or code" autocomplete="off"></div>' +
        '<div id="wdsp-chips" class="wdsp-chips"></div><div id="wdsp-tiles" class="wdsp-tiles"></div></section>' +
        '<section class="wdsp-m"><div class="wdsp-h">Shopping cart <span id="wdsp-cnt"></span></div><div id="wdsp-cart" class="wdsp-cart"></div></section>' +
        '<section class="wdsp-r"><div id="wdsp-cust" class="wdsp-box"></div><div id="wdsp-sum" class="wdsp-box"></div><div id="wdsp-pay" class="wdsp-box"></div></section>' +
        '</div>' +
        '<div class="wdsp-bar"><div class="bt"><span>Total</span><b id="wdsp-bt">₦0</b></div>' +
        '<button type="button" data-act="method" data-m="cash">Cash</button><button type="button" data-act="method" data-m="card">Card</button>' +
        '<button type="button" data-act="method" data-m="transfer">Transfer</button><button type="button" data-act="method" data-m="split">Split</button>' +
        '<button type="button" class="hold" data-act="hold">Hold sale</button><button type="button" class="held" data-act="held">Held</button>' +
        '<button type="button" class="cancel" data-act="cancel">Cancel sale</button><button type="button" class="done" id="wdsp-done" data-act="complete">Complete sale</button></div></div>';

    function startCheckout() {
        var ws = el('workspace-content'); if (!ws) return;
        document.querySelectorAll('.view-section').forEach(function (x) { x.classList.remove('active'); });
        var w = el('dashboard-main-wrapper'); if (w) { w.classList.add('active'); w.style.display = 'block'; }
        stopCheckout(); ensureStyle();
        P.on = true; P.q = ''; P.cat = 'all'; P.method = 'cash'; P.tender = '';
        ws.innerHTML = SHELL;
        el('wdsp-store').textContent = ((el('dashboard-store-title') || {}).textContent || '').trim() || 'Supermarket';
        el('wdsp-branch').textContent = typeof branchNameOf === 'function' ? branchNameOf(br()) + ' branch' : '';
        el('wdsp-cashier').textContent = who();
        var c = function () { var e = el('wdsp-clock'); if (e) e.textContent = new Date().toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); };
        c(); P.clock = setInterval(c, 30000);
        base().child('counters/lastTxNumber').once('value').then(function (s) { var e = el('wdsp-txn'); if (e) e.textContent = 'WD-' + String((s.val() || 0) + 1).padStart(6, '0'); }).catch(function () { var e = el('wdsp-txn'); if (e) e.textContent = '—'; });
        var cb = document.querySelector('#split-modal-buttons-container .btn-logout');
        if (cb && !cb.__sp) { cb.__sp = true; cb.addEventListener('click', function () { if (P.splitTx) { base().child('pendingOrders/' + P.splitTx).remove().catch(function () {}); P.splitTx = null; P.receiptPending = false; } }); }
        bindRoot(); loadProducts(); rTiles(); rCart(); rCust();
        setTimeout(function () { var s = el('wdsp-scan'); if (s && window.innerWidth > 1000) s.focus(); }, 100);
    }

    function rTiles() {
        var box = el('wdsp-tiles'); if (!box) return;
        var ids = Object.keys(P.items), cats = {}, q = P.q.toLowerCase().trim();
        ids.forEach(function (id) { var c = P.items[id].category || 'Uncategorised'; cats[c] = (cats[c] || 0) + 1; });
        var chips = '<button type="button" class="' + (P.cat === 'all' ? 'on' : '') + '" data-act="cat" data-c="all">All</button>' +
            Object.keys(cats).sort().map(function (c) { return '<button type="button" class="' + (P.cat === c ? 'on' : '') + '" data-act="cat" data-c="' + esc(c) + '">' + esc(c) + '</button>'; }).join('');
        el('wdsp-chips').innerHTML = chips;
        if (!P.ready && !ids.length) { box.innerHTML = '<div class="wdsp-empty">Loading products…</div>'; return; }
        var list = ids.filter(function (id) {
            var it = P.items[id];
            if (P.cat !== 'all' && (it.category || 'Uncategorised') !== P.cat) return false;
            if (!q) return true;
            return String(it.name || it.productName || '').toLowerCase().indexOf(q) !== -1 || String(it.barcode || '').indexOf(q) !== -1 || String(it.sku || '').toLowerCase().indexOf(q) !== -1;
        }).sort(function (a, b) { return String(P.items[a].name || P.items[a].productName || '').localeCompare(String(P.items[b].name || P.items[b].productName || '')); });
        if (!list.length) { box.innerHTML = '<div class="wdsp-empty">' + (ids.length ? 'No product matches. Try another name or category.' : 'No products yet. Add products under Products & Inventory.') + '</div>'; return; }
        var html = list.slice(0, 60).map(function (id) {
            var it = P.items[id], us = unitsOf(it), a = avail(it), out = a <= 0, thr = (it.lowStockThreshold !== null && it.lowStockThreshold !== undefined) ? Number(it.lowStockThreshold) : 5, low = !out && a <= thr;
            return '<div class="wdsp-tile' + (out ? ' out' : '') + '" data-act="add" data-id="' + esc(id) + '" data-u="0"><div class="n">' + esc(it.name || it.productName || 'Item') + '</div>' +
                '<div class="p">' + money(us[0].price) + '<small> per ' + esc(us[0].name) + '</small></div><div class="st ' + (out ? 'bad' : (low ? 'warn' : '')) + '">' + (out ? 'Out of stock' : breakdown(it, a)) + '</div>' +
                (us.length > 1 ? '<div class="chips">' + us.slice(1).map(function (u, i) { return '<button type="button" data-act="add" data-id="' + esc(id) + '" data-u="' + (i + 1) + '">' + esc(u.name) + ' ' + money(u.price) + '</button>'; }).join('') + '</div>' : '') + '</div>';
        }).join('');
        if (list.length > 60) html += '<div class="wdsp-empty">Showing 60 of ' + list.length + '. Search or pick a category to narrow down.</div>';
        box.innerHTML = html;
    }

    function lineUnit(l) { return l.unitName || (l.saleUnit === 'Piece' ? (l.baseUnitName || 'Piece') : (l.bulkUnitName || l.saleUnit)); }
    function rCart() {
        var box = el('wdsp-cart'); if (!box) return;
        el('wdsp-cnt').textContent = currentCart.length ? '(' + currentCart.length + ' line' + (currentCart.length > 1 ? 's' : '') + ')' : '';
        if (!currentCart.length) box.innerHTML = '<div class="wdsp-empty">The cart is empty. Scan a barcode or tap a product.</div>';
        else box.innerHTML = '<table class="wdsp-t"><thead><tr><th>#</th><th>Item</th><th>Qty</th><th class="r">Unit price</th><th>Disc %</th><th class="r">Subtotal</th><th></th></tr></thead><tbody>' +
            currentCart.map(function (l, i) {
                var it = P.items[l.id], us = it ? unitsOf(it) : [], cur = lineUnit(l);
                var sel = us.length > 1 ? '<select data-act="unit" data-i="' + i + '">' + us.map(function (u, k) { return '<option value="' + k + '"' + (u.name === cur ? ' selected' : '') + '>' + esc(u.name) + (u.factor > 1 ? ' (' + u.factor + ')' : '') + '</option>'; }).join('') + '</select>' : '<span class="u">' + esc(cur) + '</span>';
                return '<tr><td>' + (i + 1) + '</td><td><b>' + esc(l.name) + '</b>' + (l.promoName ? '<div class="wdsp-promo">🏷 ' + esc(l.promoName) + '</div>' : '') + '<div>' + sel + '</div></td>' +
                    '<td class="q"><button type="button" data-act="dec" data-i="' + i + '">−</button><input type="number" step="any" min="0" data-act="qty" data-i="' + i + '" value="' + l.qty + '"><button type="button" data-act="inc" data-i="' + i + '">+</button></td>' +
                    '<td class="r">' + money(l.price) + (num(l.discountPct) ? '<div class="was">' + money(l.listPrice) + '</div>' : '') + '</td>' +
                    '<td><input type="number" class="d" min="0" max="100" step="any" data-act="disc" data-i="' + i + '" value="' + (num(l.discountPct) || '') + '" placeholder="0"></td>' +
                    '<td class="r"><b>' + money(l.total) + '</b></td><td><button type="button" class="x" data-act="del" data-i="' + i + '">✕</button></td></tr>';
            }).join('') + '</tbody></table>';
        rSum();
    }

    function policy() {
        if (typeof wdpPolicy === 'function' && typeof wdpMode !== 'undefined') return wdpPolicy(wdpMode, role());
        var r = role(); return { showPay: r === 'Admin' || r === 'Accountant' || r === 'Manager', showSend: r !== 'Accountant' };
    }
    function vatRow() {
        var vr = num(window.wdspVatRate); if (vr <= 0) return '';
        var vat = currentCart.reduce(function (a, l) { var it = P.items[l.id]; return (it && it.taxable === false) ? a : a + num(l.total) * vr / (100 + vr); }, 0);
        return '<div class="row"><span>VAT included (' + vr + '%)</span><b>' + money(vat) + '</b></div>';
    }
    function rSum() {
        var s = el('wdsp-sum'); if (!s) return;
        var total = cartTotal(), list = r2(currentCart.reduce(function (a, l) { return a + num(l.listPrice || l.price) * num(l.qty); }, 0)), pcs = r2(currentCart.reduce(function (a, l) { return a + num(l.piecesNeeded); }, 0));
        s.innerHTML = '<div class="h">Payment summary</div><div class="row"><span>Items (pieces)</span><b>' + pcs + '</b></div><div class="row"><span>Subtotal</span><b>' + money(list) + '</b></div>' +
            '<div class="row"><span>Discount</span><b>' + money(Math.max(0, list - total)) + '</b></div>' + vatRow() + '<div class="grand"><span>Total to pay</span><b>' + money(total) + '</b></div>';
        el('wdsp-bt').textContent = money(total);
        var d = el('wdsp-done'); if (d) d.textContent = policy().showPay ? 'Complete sale' : 'Send to cashier';
        document.querySelectorAll('.wdsp-bar [data-act="method"]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-m') === P.method); });
        rPay(total);
    }
    function rPay(total) {
        var p = el('wdsp-pay'); if (!p) return;
        var m = P.method, names = { cash: 'Cash', card: 'Card', transfer: 'Bank transfer', split: 'Split payment' };
        var h = '<div class="h">Payment method: ' + names[m] + '</div>';
        if (!policy().showPay) h += '<div class="note">This order goes to the cashier, who takes the payment.</div>';
        else if (m === 'cash') {
            var q = []; [Math.ceil(total / 500) * 500, Math.ceil(total / 1000) * 1000, Math.ceil(total / 2000) * 2000, Math.ceil(total / 5000) * 5000, Math.ceil(total / 10000) * 10000].forEach(function (v) { if (v >= total && q.indexOf(v) === -1) q.push(v); });
            h += '<label>Amount received</label><input id="wdsp-tender" type="number" min="0" step="any" value="' + esc(P.tender) + '" placeholder="' + (total || 0) + '"><div class="quick"><button type="button" data-act="tender" data-v="' + total + '">Exact</button>' +
                q.slice(0, 4).map(function (v) { return '<button type="button" data-act="tender" data-v="' + v + '">' + v.toLocaleString() + '</button>'; }).join('') + '</div><div id="wdsp-change" class="chg"></div>';
        } else if (m === 'split') h += '<div class="note">Tap Complete sale, then enter the cash, transfer and credit amounts.</div>';
        else h += '<div class="note">Confirm the ' + (m === 'card' ? 'card' : 'transfer') + ' payment was received, then tap Complete sale. It is recorded as Transfer / POS.</div>';
        p.innerHTML = h; rChange();
    }
    function rChange() {
        var c = el('wdsp-change'); if (!c) return;
        var total = cartTotal(), t = num(P.tender);
        if (P.tender === '' || !total) { c.textContent = ''; return; }
        c.className = 'chg ' + (t + 0.005 >= total ? 'ok' : 'bad');
        c.textContent = t + 0.005 >= total ? 'Change: ' + money(t - total) : 'Short by ' + money(total - t);
    }
    function rCust() {
        var b = el('wdsp-cust'); if (!b) return;
        var c = typeof currentSelectedCustomer !== 'undefined' ? currentSelectedCustomer : null;
        b.innerHTML = '<div class="h">Customer</div>' + (c ? '<div class="sel"><span><b>' + esc(c.name) + '</b>' + (c.balance > 0 ? ' <i class="bad">owes ' + money(c.balance) + '</i>' : '') + '</span><button type="button" data-act="custclear">✕</button></div>'
            : '<input id="wdsp-cs" placeholder="Walk-in customer. Search name or phone" autocomplete="off"><div id="wdsp-cr"></div>');
    }

    // ---------- events ----------
    function lineAct(act, i, val) {
        var l = currentCart[i]; if (!l) return;
        var it = P.items[l.id], us = it ? unitsOf(it) : [], u = us.filter(function (x) { return x.name === lineUnit(l); })[0] || us[0];
        if (!it || !u) { if (act === 'del') { currentCart.splice(i, 1); rCart(); } return; }
        var qty = l.qty, disc = num(l.discountPct), step = u.weight ? 0.5 : 1;
        if (act === 'unit') {
            u = us[parseInt(val, 10)] || u;
            if (l.promoAuto && typeof window.wdspPromoFor === 'function') { var pr2 = window.wdspPromoFor(l.id, it, u); disc = pr2 ? pr2.pct : 0; l.promoName = pr2 ? pr2.name : ''; if (!pr2) l.promoAuto = false; }
        }
        else if (act === 'inc') qty = r2(qty + step);
        else if (act === 'dec') qty = r2(qty - step);
        else if (act === 'qty') qty = r2(num(val));
        else if (act === 'disc') { disc = Math.min(100, Math.max(0, num(val))); l.promoAuto = false; l.promoName = ''; }
        if (qty <= 0) { currentCart.splice(i, 1); rCart(); return; }
        if (cartPieces(l.id, i) + u.factor * qty > avail(it) + 1e-9) { lowMsg(it, l.id, 0, i); rCart(); return; }
        setLine(l, it, u, qty, disc); rCart();
    }
    var csT = null;
    function bindRoot() {
        var root = el('wdsp-root'); if (!root) return;
        root.addEventListener('click', function (e) {
            var t = e.target.closest ? e.target.closest('[data-act]') : null; if (!t) return;
            var a = t.getAttribute('data-act'), i = parseInt(t.getAttribute('data-i'), 10);
            if (a === 'add') addLine(t.getAttribute('data-id'), parseInt(t.getAttribute('data-u'), 10) || 0, 1) && beep(true);
            else if (a === 'cat') { P.cat = t.getAttribute('data-c'); rTiles(); }
            else if (a === 'inc' || a === 'dec' || a === 'del') lineAct(a, i);
            else if (a === 'method') { P.method = t.getAttribute('data-m'); P.tender = ''; rSum(); }
            else if (a === 'tender') { P.tender = t.getAttribute('data-v'); var ti = el('wdsp-tender'); if (ti) ti.value = P.tender; rChange(); }
            else if (a === 'cam') openCam();
            else if (a === 'wide') document.body.classList.toggle('wdsp-wide');
            else if (a === 'hold') holdSale();
            else if (a === 'held') heldModal();
            else if (a === 'cancel') { if (currentCart.length && confirm('Cancel this sale and empty the cart?')) { currentCart = []; clearCust(); rCart(); rCust(); } }
            else if (a === 'complete') complete();
            else if (a === 'cust') { selectPosCustomer(t.getAttribute('data-id')); rCust(); rSum(); }
            else if (a === 'custclear') { clearCust(); rCust(); }
        });
        root.addEventListener('change', function (e) {
            var t = e.target, a = t.getAttribute && t.getAttribute('data-act'); if (!a) return;
            lineAct(a, parseInt(t.getAttribute('data-i'), 10), t.value);
        });
        root.addEventListener('input', function (e) {
            var t = e.target;
            if (t.id === 'wdsp-q') { P.q = t.value; clearTimeout(t._h); t._h = setTimeout(rTiles, 150); }
            else if (t.id === 'wdsp-tender') { P.tender = t.value; rChange(); }
            else if (t.id === 'wdsp-cs') { clearTimeout(csT); csT = setTimeout(custSearch, 150); }
        });
        root.addEventListener('keydown', function (e) {
            if (e.target.id === 'wdsp-scan' && e.key === 'Enter') { e.preventDefault(); onScan(e.target.value); e.target.value = ''; }
            if (e.target.id === 'wdsp-q' && e.key === 'Enter' && P.q) { var ids = Object.keys(P.items).filter(function (id) { return String(P.items[id].barcode || '') === P.q.trim(); }); if (ids.length) { onScan(P.q); e.target.value = ''; P.q = ''; rTiles(); } }
        });
    }
    function clearCust() { try { clearPosCustomer(); } catch (e) { /* ignore */ } }
    function custSearch() {
        var q = ((el('wdsp-cs') || {}).value || '').toLowerCase().trim(), box = el('wdsp-cr'); if (!box) return;
        if (!q) { box.innerHTML = ''; return; }
        var m = Object.keys(customersCache || {}).filter(function (id) { var c = customersCache[id]; return (c.name || '').toLowerCase().indexOf(q) !== -1 || (c.phone || '').indexOf(q) !== -1; }).slice(0, 6);
        box.innerHTML = m.length ? m.map(function (id) { var c = customersCache[id]; return '<div class="res" data-act="cust" data-id="' + esc(id) + '"><b>' + esc(c.name) + '</b> ' + esc(c.phone || '') + '</div>'; }).join('') : '<div class="res">No customer found.</div>';
    }

    // global keys: F2 = scan box, F9 = complete, and a scanner gun typing while nothing is focused
    document.addEventListener('keydown', function (e) {
        if (!P.on) return;
        var a = document.activeElement, typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
        if (e.key === 'F2') { e.preventDefault(); var s = el('wdsp-scan'); if (s) s.focus(); }
        else if (e.key === 'F9') { e.preventDefault(); complete(); }
        else if (!typing && !e.ctrlKey && !e.altKey && !e.metaKey && e.key && e.key.length === 1 && !document.querySelector('#split-modal[style*="flex"], .wdsp-modal, .wdsp-cam')) { var sc = el('wdsp-scan'); if (sc) sc.focus(); }
    });

    // ---------- payment ----------
    function buildOrder(txId) {
        var c = typeof currentSelectedCustomer !== 'undefined' ? currentSelectedCustomer : null, who_ = who();
        return { txId: txId, items: currentCart.map(function (l) { return Object.assign({}, l); }), totalAmount: cartTotal(), staff: who_, soldBy: who_, date: new Date().toISOString(),
                 status: 'Pending Verification', branchId: br(), customerId: c ? c.id : null, customerName: c ? c.name : 'Walk-In Customer', saleMode: 'supermarket' };
    }
    function busy(on) { var d = el('wdsp-done'); if (d) d.disabled = !!on; }
    function complete() {
        if (!currentCart.length) { toast('The cart is empty', true); return; }
        if (P.paying) return;
        if (!policy().showPay) { sendToCashier(); return; }
        var total = cartTotal();
        if (P.method === 'split') { payNow('split'); return; }
        if (P.method === 'cash' && P.tender !== '') {
            if (num(P.tender) + 0.005 < total) { toast('The amount received is less than the total', true); return; }
            P.change = r2(num(P.tender) - total);
        } else P.change = 0;
        payNow(P.method);
    }
    function sendToCashier() {
        P.paying = true; busy(true);
        generateNextTransactionId().then(function (txId) {
            var o = buildOrder(txId);
            saveRecordLocallyOrCloud('offline_pending_orders', o, 'stores/' + sid() + '/pendingOrders/' + txId, function () {
                currentCart = []; clearCust(); rCart(); rCust(); toast('Order ' + txId + ' sent to the cashier'); P.paying = false; busy(false);
            });
        }).catch(function (e) { P.paying = false; busy(false); alert('Could not send the order: ' + (e && e.message)); });
    }
    function payNow(method) {
        P.paying = true; busy(true);
        generateNextTransactionId().then(function (txId) {
            var o = buildOrder(txId);
            return base().child('pendingOrders/' + txId).set(o).then(function () {
                currentActiveOrder = { txId: txId, totalAmount: o.totalAmount, customerId: o.customerId, customerName: o.customerName, branchId: o.branchId };
                P.receiptPending = true;
                if (method === 'split') { P.splitTx = txId; return openSplitModal(txId, o.totalAmount); }
                var set = function (id, v) { var e = el(id); if (e) e.value = v; };
                set('split-cash', method === 'cash' ? o.totalAmount : 0); set('split-transfer', method === 'cash' ? 0 : o.totalAmount); set('split-credit', 0);
                return completeSplitCheckout();
            });
        }).catch(function (e) { P.receiptPending = false; alert('Could not complete the sale: ' + (e && e.message || e)); })
          .then(function () { P.paying = false; busy(false); if (method !== 'split') P.receiptPending = false; });
    }
    (function hookReceipt() {
        var o = window.renderReceiptView;
        if (typeof o !== 'function' || o.__sp) return;
        var w = function (data, reprint) {
            var r = o.apply(this, arguments);
            if (P.receiptPending && !reprint) {
                P.receiptPending = false; P.splitTx = null; currentCart = []; clearCust(); P.tender = '';
                var ch = P.change; P.change = 0;
                if (ch > 0) setTimeout(function () {
                    var ws = el('workspace-content'); if (!ws) return;
                    var d = document.createElement('div'); d.className = 'wdsp-change-banner'; d.textContent = 'CHANGE DUE: ' + money(ch);
                    ws.insertBefore(d, ws.firstChild);
                    var bd = ws.querySelector('#receipt-payment-breakdown'); if (bd) bd.textContent += ' | Change: ' + money(ch);
                }, 170);
            }
            return r;
        };
        w.__sp = true; window.renderReceiptView = w;
    })();
    (function hookCart() {
        var o = window.renderCart;
        if (typeof o !== 'function' || o.__sp) return;
        var w = function () { var r = o.apply(this, arguments); if (P.on) { rCart(); rCust(); } return r; };
        w.__sp = true; window.renderCart = w;
    })();

    // ---------- hold / resume (same heldCarts path as the old POS) ----------
    function holdSale() {
        if (!currentCart.length) { toast('The cart is empty', true); return; }
        var c = typeof currentSelectedCustomer !== 'undefined' ? currentSelectedCustomer : null;
        var label = prompt('Label for this held sale (optional):', c ? c.name : ''); if (label === null) return;
        base().child('heldCarts').push({ items: currentCart, customerType: 'Retail', saleUnit: 'Pack', customer: c ? Object.assign({}, c) : null,
            label: (label && label.trim()) || (c ? c.name : 'Held sale'), heldBy: who(), heldAt: new Date().toISOString(), branchId: br() })
            .then(function () { currentCart = []; clearCust(); rCart(); rCust(); toast('Sale held. Tap Held to resume it.'); })
            .catch(function (e) { alert('Could not hold the sale: ' + e.message); });
    }
    function modal(html) {
        var m = el('wdsp-modal'); if (m) m.remove();
        m = document.createElement('div'); m.id = 'wdsp-modal'; m.className = 'wdsp-modal';
        m.innerHTML = '<div>' + html + '</div>'; document.body.appendChild(m);
        m.addEventListener('click', function (e) { if (e.target === m || (e.target.getAttribute && e.target.getAttribute('data-close'))) m.remove(); });
        return m;
    }
    function heldModal() {
        var m = modal('<div class="wdsp-h">Held sales <button type="button" data-close="1">Close</button></div><div id="wdsp-hl">Loading…</div>');
        base().child('heldCarts').once('value').then(function (s) {
            var rows = []; s.forEach(function (c) { var h = c.val(); if (h && (h.branchId || 'main') === br()) rows.push(Object.assign({ id: c.key }, h)); });
            rows.sort(function (a, b) { return String(b.heldAt).localeCompare(String(a.heldAt)); });
            var box = m.querySelector('#wdsp-hl');
            box.innerHTML = rows.length ? rows.map(function (h) {
                var tot = (Array.isArray(h.items) ? h.items : []).reduce(function (a, l) { return a + num(l.total); }, 0);
                return '<div class="hrow"><div><b>' + esc(h.label || 'Held sale') + '</b><div class="sub">' + (Array.isArray(h.items) ? h.items.length : 0) + ' line(s) · ' + money(tot) + ' · ' + esc(new Date(h.heldAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) + ' · ' + esc(h.heldBy || '') + '</div></div>' +
                    '<div><button type="button" data-res="' + esc(h.id) + '">Resume</button> <button type="button" class="x" data-del="' + esc(h.id) + '">Discard</button></div></div>';
            }).join('') : '<div class="wdsp-empty">No held sales for this branch.</div>';
            box.addEventListener('click', function (e) {
                var r = e.target.getAttribute('data-res'), d = e.target.getAttribute('data-del');
                if (r) {
                    if (currentCart.length && !confirm('Resuming replaces the sale in your cart. Continue?')) return;
                    var h = rows.filter(function (x) { return x.id === r; })[0]; if (!h) return;
                    base().child('heldCarts/' + r).remove().then(function () { currentCart = Array.isArray(h.items) ? h.items : []; currentSelectedCustomer = h.customer || null; m.remove(); rCart(); rCust(); }).catch(function (er) { alert('Could not resume: ' + er.message); });
                } else if (d && confirm('Discard this held sale for good?')) base().child('heldCarts/' + d).remove().then(function () { heldModal(); });
            });
        }).catch(function (e) { m.querySelector('#wdsp-hl').textContent = 'Could not load: ' + e.message; });
    }

    // ---------- camera scanning ----------
    var cam = null, zxP = null;
    function loadZX() {
        if (window.ZXing) return Promise.resolve();
        if (zxP) return zxP;
        zxP = new Promise(function (res, rej) {
            var s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
            s.onload = function () { window.ZXing ? res() : rej(new Error('scanner library missing')); };
            s.onerror = function () { zxP = null; rej(new Error('Could not load the scanner library. Check your internet connection.')); };
            document.head.appendChild(s);
        });
        return zxP;
    }
    function closeCam() {
        if (!cam) return;
        if (cam.timer) clearInterval(cam.timer);
        if (cam.reader) { try { cam.reader.reset(); } catch (e) { /* ignore */ } }
        if (cam.stream) { try { cam.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ } }
        if (cam.ov && cam.ov.parentNode) cam.ov.parentNode.removeChild(cam.ov);
        cam = null;
    }
    function openCam() {
        closeCam();
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('This browser cannot open the camera here. Use the scan box.', true); return; }
        var ov = document.createElement('div'); ov.className = 'wdsp-cam';
        ov.innerHTML = '<video playsinline muted autoplay></video><div class="bar"><b>Scan items</b><button type="button">Done</button></div><div class="fr"></div><div class="stt">Starting camera…</div>';
        document.body.appendChild(ov);
        var v = ov.querySelector('video'), stt = ov.querySelector('.stt'); cam = { ov: ov, last: '', at: 0 };
        ov.querySelector('button').onclick = closeCam;
        var got = function (code) {
            var n = Date.now(); if (cam && code === cam.last && n - cam.at < 1500) { if (cam) cam.at = n; return; }
            if (!cam) return; cam.last = code; cam.at = n;
            var ok = onScan(code); stt.textContent = (ok ? 'Added ' : 'Not found ') + code + ' · cart: ' + currentCart.length + ' line(s)';
        };
        var fail = function (e) { stt.textContent = (e && e.name === 'NotAllowedError') ? 'Camera blocked. Allow camera access for this site, then try again.' : 'Camera could not start: ' + ((e && e.message) || e); };
        if ('BarcodeDetector' in window) {
            var det = new window.BarcodeDetector();
            navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }).then(function (s) {
                if (!cam) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
                cam.stream = s; v.srcObject = s; return v.play();
            }).then(function () {
                if (!cam) return; stt.textContent = 'Point at a barcode. Hold it flat and steady.';
                cam.timer = setInterval(function () { if (v.readyState < 2) return; det.detect(v).then(function (r) { if (r && r.length) got(r[0].rawValue); }).catch(function () { /* keep trying */ }); }, 250);
            }).catch(fail);
        } else {
            loadZX().then(function () {
                if (!cam) return; cam.reader = new ZXing.BrowserMultiFormatReader();
                return cam.reader.decodeFromVideoDevice(undefined, v, function (r) { if (r) got(r.getText()); });
            }).then(function () { if (cam) stt.textContent = 'Point at a barcode. Hold it flat and steady.'; }).catch(fail);
        }
    }

    // ---------- sidebar ----------
    var NAV = [['main-dashboard-view', '📊', 'Dashboard'], ['pos-view', '🛒', 'POS / Fast Checkout'], ['inventory-view', '📦', 'Products & Inventory'], ['suppliers-view', '🚚', 'Stock Receiving & Suppliers'],
        ['stock-alerts-view', '⚠️', 'Low Stock & Expiry'], ['customers-view', '👥', 'Customers'], ['accountant-view', '💳', 'Verify Payments'], ['reports-view', '🧾', 'Sales & Transactions'],
        ['business-health-view', '💚', 'Profit & Reports'], ['expenses-view', '💸', 'Expenses'], ['transfers-view', '🔄', 'Stock Transfers'], ['branches-view', '🏢', 'Branches'],
        ['staff-view', '👤', 'Staff'], ['payroll-view', '💰', 'Payroll'], ['settings-view', '⚙️', 'Settings']];
    function ensureNav() {
        var side = document.querySelector('#dashboard-main-wrapper .sidebar'); if (!side) return;
        if (!side.querySelector('.wdsp-nav')) {
            var anchor = el('wdp-sidebar-btn') || side.querySelector('button[onclick*="logout"]');
            NAV.forEach(function (n) {
                var b = document.createElement('button'); b.type = 'button'; b.className = 'menu-btn wdsp-nav'; b.setAttribute('data-v', n[0]);
                b.setAttribute('onclick', "switchView('" + n[0] + "')"); b.textContent = n[1] + '  ' + n[2];
                if (anchor && anchor.parentNode === side) side.insertBefore(b, anchor); else side.appendChild(b);
            });
        }
        side.querySelectorAll('.wdsp-nav').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === P.view); });
    }
    function removeNav() {
        document.querySelectorAll('.wdsp-nav').forEach(function (b) { b.remove(); });
        document.body.classList.remove('wdsp', 'wdsp-wide');
    }

    // ---------- product window: selling units ----------
    var EDITOR = '<div id="wdsp-units" class="wdsp-ub"><div class="t">Selling units & prices</div>' +
        '<div class="s">Stock is counted in the smallest unit. Add the packs or cartons you also sell, with their own prices.</div>' +
        '<div class="wdsp-ur hd"><span>Unit name</span><span>Pieces in it</span><span>Selling price (₦)</span><span>Barcode (optional)</span><span></span></div>' +
        '<div id="wdsp-urows"></div><button type="button" id="wdsp-uadd">+ Add unit (pack, carton, crate...)</button>' +
        '<div class="wdsp-pc">Bought by the <select id="wdsp-pu"></select> at ₦ <input id="wdsp-pcost" type="number" min="0" step="any" placeholder="purchase price"> = cost per piece ₦<b id="wdsp-cpp">0</b></div>' +
        '<div id="wdsp-margin" class="s"></div></div>';
    function urow(u, first) {
        return '<div class="wdsp-ur"><input class="un" placeholder="e.g. ' + (first ? 'Bottle' : 'Carton') + '" value="' + esc(u.name || '') + '">' +
            '<input class="uf" type="number" min="' + (first ? 1 : 2) + '" step="1" value="' + (first ? 1 : (u.factor || '')) + '"' + (first ? ' readonly' : '') + '>' +
            '<input class="up" type="number" min="0" step="any" value="' + (u.price === undefined || u.price === 0 ? '' : u.price) + '"><input class="ub" value="' + esc(u.barcode || '') + '">' +
            (first ? '<span></span>' : '<button type="button" class="ux">✕</button>') + '</div>';
    }
    function fillEditor(units) {
        var box = el('wdsp-urows'); if (!box) return;
        units = units && units.length ? units : [{ name: 'Piece', factor: 1, price: 0 }];
        box.innerHTML = units.map(function (u, i) { return urow(u, i === 0); }).join(''); syncEditor();
    }
    function readUnits() {
        var rows = document.querySelectorAll('#wdsp-urows .wdsp-ur'), out = [], seen = {}, err = '';
        rows.forEach(function (r, i) {
            var n = r.querySelector('.un').value.trim(), f = i === 0 ? 1 : num(r.querySelector('.uf').value), p = num(r.querySelector('.up').value), b = r.querySelector('.ub').value.trim();
            if (!n) { err = err || 'Every unit needs a name.'; return; }
            if (i > 0 && (f < 2 || f !== Math.floor(f))) { err = err || '"' + n + '": pieces in it must be a whole number of 2 or more.'; return; }
            if (seen[f]) { err = err || 'Two units have the same number of pieces (' + f + ').'; return; }
            if (p < 0) { err = err || 'Prices cannot be negative.'; return; }
            seen[f] = true; out.push({ name: n, factor: f, price: p, barcode: b });
        });
        if (!err && out.length && out[0].price <= 0) err = 'Enter the selling price of one ' + out[0].name + '.';
        return { units: out, error: err };
    }
    function syncEditor() {
        var r = readUnits(), pu = el('wdsp-pu'); if (!pu) return;
        var keep = pu.value;
        pu.innerHTML = r.units.map(function (u) { return '<option value="' + u.factor + '">' + esc(u.name) + (u.factor > 1 ? ' of ' + u.factor : '') + '</option>'; }).join('') || '<option value="1">Piece</option>';
        if (keep && r.units.some(function (u) { return String(u.factor) === keep; })) pu.value = keep;
        var pc = num((el('wdsp-pcost') || {}).value), cpp = pc > 0 ? Math.round(pc / (num(pu.value) || 1) * 10000) / 10000 : num((el('inv-cost-price') || {}).value);
        if (pc > 0 && el('inv-cost-price')) el('inv-cost-price').value = cpp;
        el('wdsp-cpp').textContent = cpp ? cpp.toLocaleString(undefined, { maximumFractionDigits: 4 }) : '0';
        el('wdsp-margin').innerHTML = cpp ? r.units.map(function (u) { var c = cpp * u.factor, pr = u.price - c; return esc(u.name) + ': ' + money(u.price) + ' sold, ' + money(c) + ' cost, profit <b style="color:' + (pr < 0 ? '#b91c1c' : '#166534') + '">' + money(pr) + '</b>' + (u.price ? ' (' + Math.round(pr / u.price * 100) + '%)' : ''); }).join('<br>') : 'Enter the cost to see your profit on each unit.';
    }
    function tagForm() {
        var f = el('product-form-modal'); if (!f) return;
        var hide = function (n) { if (n) n.classList.add('wdsp-hide'); };
        ['inv-wholesale-price', 'inv-price'].forEach(function (id) { var e = el(id); hide(e && e.closest('.form-group')); });
        hide(el('sell-in-pieces-block'));
        var bu = el('inv-base-unit-name'); hide(bu && bu.parentElement);
        var l = el('inv-cost-price-label'); if (l) l.textContent = 'Cost price per piece (₦)';
        var s = el('inv-stock-label'); if (s) s.textContent = 'Stock now (in pieces)';
        var t = el('inv-low-stock-threshold-label'); if (t) t.textContent = 'Low stock alert level, in pieces (optional, default 5)';
        if (!el('wdsp-units')) {
            var anchor = el('stock-simple-group'); if (!anchor) return;
            var d = document.createElement('div'); d.innerHTML = EDITOR; anchor.parentNode.insertBefore(d.firstChild, anchor);
            fillEditor(null);
            var ed = el('wdsp-units');
            ed.addEventListener('input', syncEditor); ed.addEventListener('change', syncEditor);
            ed.addEventListener('click', function (e) {
                if (e.target.id === 'wdsp-uadd') { el('wdsp-urows').insertAdjacentHTML('beforeend', urow({}, false)); syncEditor(); }
                else if (e.target.classList.contains('ux')) { e.target.closest('.wdsp-ur').remove(); syncEditor(); }
            });
        }
    }
    function wrapFn(name, after) {
        var o = window[name]; if (typeof o !== 'function' || o.__sp) return;
        var w = function () { var r = o.apply(this, arguments); try { if (isSM()) after.apply(null, arguments); } catch (e) { console.warn('[supermarket-pro]', e); } return r; };
        w.__sp = true; window[name] = w;
    }
    wrapFn('openAddProductModal', function () { tagForm(); fillEditor(null); var p = el('wdsp-pcost'); if (p) p.value = ''; });
    wrapFn('resetInventoryForm', function () { if (el('wdsp-units')) { fillEditor(null); var p = el('wdsp-pcost'); if (p) p.value = ''; } });
    wrapFn('editProduct', function (b, id) {
        tagForm(); var it = (inventoryCache[b] || {})[id]; if (!it) return;
        fillEditor(unitsOf(it)); var p = el('wdsp-pcost'); if (p) p.value = ''; syncEditor();
    });
    (function wrapSave() {
        var o = window.saveProduct; if (typeof o !== 'function' || o.__sp) return;
        var w = function () {
            if (!isSM() || !el('wdsp-units')) return o.apply(this, arguments);
            var r = readUnits(); if (r.error) { alert(r.error); return; }
            var pu = el('wdsp-pu'), pc = num(el('wdsp-pcost').value);
            if (pc > 0) el('inv-cost-price').value = Math.round(pc / (num(pu.value) || 1) * 10000) / 10000;
            el('inv-price').value = r.units[0].price; el('inv-wholesale-price').value = ''; el('inv-units-per-pack').value = '';
            var editId = el('edit-product-id').value, eb = el('edit-product-branch').value || currentInventoryBranchFilter, name = el('inv-name').value.trim(), branch = currentInventoryBranchFilter;
            var data = { units: r.units, baseUnitName: r.units[0].name, bulkUnitName: '', unitsPerPack: 1 };
            var res = o.apply(this, arguments);
            if (editId) base().child('inventory/' + eb + '/' + editId).update(data).catch(function (e) { console.warn('[supermarket-pro] units not saved', e); });
            else attachNew(branch, name, data);
            return res;
        };
        w.__sp = true; window.saveProduct = w;
    })();
    function attachNew(branch, name, data) {
        var want = name.toLowerCase().replace(/\s+/g, ' ').trim(), tries = 0;
        (function tick() {
            tries++;
            var items = inventoryCache[branch] || {}, hit = null;
            Object.keys(items).forEach(function (id) { var it = items[id]; if (it && !it.units && String(it.name || it.productName || '').toLowerCase().replace(/\s+/g, ' ').trim() === want) hit = id; });
            if (hit) { base().child('inventory/' + branch + '/' + hit).update(data).catch(function () { /* retry not needed */ }); return; }
            if (tries < 16) setTimeout(tick, 600);
        })();
    }

    function decorateInv(ws) {
        var body = el('inventory-body'); if (!body || !ws.contains(body)) return;
        var t = body.closest('table'); if (!t) return;
        if (!t.classList.contains('wdsp-inv')) {
            t.classList.add('wdsp-inv');
            var th = t.querySelectorAll('thead th');
            if (th[2]) th[2].textContent = 'Cost (per piece)'; if (th[3]) th[3].textContent = 'Selling price (piece)';
        }
        body.querySelectorAll('tr[id^="inv-row-"]').forEach(function (tr) {
            if (tr.getAttribute('data-sp')) return;
            var m = /^inv-row-(.*?)-(-[^-].*|[^-]+)$/.exec(tr.id), tds = tr.children;
            var it = null;
            Object.keys(inventoryCache).forEach(function (b) { var pid = tr.id.slice(('inv-row-' + b + '-').length); if (tr.id.indexOf('inv-row-' + b + '-') === 0 && inventoryCache[b][pid]) it = inventoryCache[b][pid]; });
            if (!it || tds.length < 8) return;
            tr.setAttribute('data-sp', '1');
            var us = unitsOf(it);
            if (us.length > 1) tds[0].insertAdjacentHTML('beforeend', '<div class="wdsp-us">' + us.map(function (u) { return esc(u.name) + (u.factor > 1 ? ' ×' + u.factor : '') + ' ' + money(u.price); }).join(' · ') + '</div>');
            if (us.length > 1) tds[6].insertAdjacentHTML('beforeend', '<div class="wdsp-us">= ' + esc(breakdown(it, stockOf(it))) + '</div>');
        });
    }

    // ---------- dashboard ----------
    function mountDash(ws) {
        ensureStyle();
        var h = document.createElement('div'); h.id = 'wdsp-home'; ws.appendChild(h);
        Array.prototype.forEach.call(ws.children, function (c) { if (c !== h) c.style.display = 'none'; });
        h.innerHTML = '<div class="wdsp-box">Loading today\'s numbers…</div>';
        var b = br(), d0 = new Date(); d0.setHours(0, 0, 0, 0);
        Promise.all([base().child('transactions').orderByChild('date').startAt(d0.toISOString()).once('value'), base().child('inventory/' + b).once('value')]).then(function (r) {
            if (!el('wdsp-home')) return;
            var sales = 0, n = 0, items = 0, out = 0, low = 0, exp = 0, val = 0, cnt = 0, now = Date.now();
            r[0].forEach(function (c) { var t = c.val(); if (!t || (t.branchId || 'main') !== b) return; sales += num(t.totalAmount); n++; (Array.isArray(t.items) ? t.items : []).forEach(function (i) { items += num(i.piecesNeeded !== undefined ? i.piecesNeeded : i.qty); }); });
            r[1].forEach(function (c) {
                var p = c.val(); if (!p || typeof p !== 'object') return; cnt++;
                var st = stockOf(p), thr = (p.lowStockThreshold !== null && p.lowStockThreshold !== undefined) ? Number(p.lowStockThreshold) : 5;
                val += Math.max(0, st) * (num(p.costPrice) / (num(p.unitsPerPack) || 1));
                if (st <= 0) out++; else if (st <= thr) low++;
                var ex = p.expiry || p.expiryDate; if (ex && st > 0) { var m = new Date(ex).getTime(); if (!isNaN(m) && m - now <= 30 * DAY) exp++; }
            });
            var k = function (l, v, n2, c) { return '<div class="k"><div class="l">' + l + '</div><div class="v"' + (c ? ' style="color:' + c + '"' : '') + '>' + v + '</div><div class="n">' + (n2 || '&nbsp;') + '</div></div>'; };
            h.innerHTML = '<div class="wdsp-dh"><div><div class="sub">' + esc(new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })) + '</div><h2>' + esc((el('dashboard-store-title') || {}).textContent || 'Supermarket') + '</h2>' +
                '<div class="sub">' + esc(typeof branchNameOf === 'function' ? branchNameOf(b) : b) + ' branch</div></div><button type="button" class="go" onclick="switchView(\'pos-view\')">Open checkout</button></div>' +
                '<div class="wdsp-kp">' + k('Sales today', money(sales), n + ' baskets') + k('Average basket', money(n ? sales / n : 0), items ? r2(items) + ' items sold' : 'No items sold yet') +
                k('Out of stock', out, 'of ' + cnt + ' products', out ? '#b91c1c' : '#15803d') + k('Running low', low, 'at or below alert level', low ? '#b45309' : '#15803d') +
                k('Expiring in 30 days', exp, 'including expired', exp ? '#b45309' : '#15803d') + k('Stock value (cost)', money(val), cnt + ' products') + '</div>' +
                '<div class="wdsp-box"><div class="h">Quick links</div><div class="ql"><button type="button" onclick="switchView(\'inventory-view\')">Add or edit products</button><button type="button" onclick="switchView(\'suppliers-view\')">Receive stock</button>' +
                '<button type="button" onclick="switchView(\'stock-alerts-view\')">Stock alerts</button><button type="button" onclick="switchView(\'reports-view\')">Today\'s transactions</button><button type="button" onclick="switchView(\'business-health-view\')">Profit and reports</button></div></div>';
        }).catch(function (e) { var hh = el('wdsp-home'); if (hh) hh.innerHTML = '<div class="wdsp-box">Could not load the dashboard (' + esc(e && e.message) + ').</div>'; });
    }

    // ---------- run ----------
    function check() {
        if (!sid()) { document.body.classList.remove('wdsp'); return; }
        loadType().then(function () {
            var on = isSM();
            if (!on) { if (document.querySelector('.wdsp-nav')) removeNav(); return; }
            ensureStyle(); document.body.classList.add('wdsp'); ensureNav(); tagForm();
            var ws = el('workspace-content'); if (!ws) return;
            decorateInv(ws);
            if (!P.on && P.view === 'pos-view' && ws.querySelector('#pos-product-select')) { startCheckout(); return; }
            if (el('dash-today-sales') && ws.contains(el('dash-today-sales')) && !el('wdsp-home')) mountDash(ws);
            // other patches (e.g. dashboard-home-patch) draw their own dashboard after ours: keep it hidden
            if (el('wdsp-home') && el('wdsp-home').parentNode === ws) Array.prototype.forEach.call(ws.children, function (c) { if (c.id !== 'wdsp-home' && c.style.display !== 'none') c.style.display = 'none'; });
        });
    }
    var tm = null;
    function schedCheck() { if (tm) return; tm = setTimeout(function () { tm = null; try { check(); } catch (e) { console.warn('[supermarket-pro]', e); } }, 60); }

    (function hookNav() {
        var o = window.switchView; if (typeof o !== 'function' || o.__sp) return;
        var w = function (viewId) {
            P.view = viewId;
            if (viewId === 'pos-view' && isSM()) { startCheckout(); ensureNav(); return; }
            if (P.on) stopCheckout();
            var r = o.apply(this, arguments);
            schedCheck(); return r;
        };
        w.__sp = true; window.switchView = w;
    })();
    ['logout'].forEach(function (n) {
        var o = window[n]; if (typeof o !== 'function' || o.__sp) return;
        var w = function () { stopCheckout(); removeNav(); P.view = ''; return o.apply(this, arguments); };
        w.__sp = true; window[n] = w;
    });
    (function hookBranch() {
        var o = window.switchCurrentBranch; if (typeof o !== 'function' || o.__sp) return;
        var w = function () { var r = o.apply(this, arguments); if (P.on) startCheckout(); return r; };
        w.__sp = true; window.switchCurrentBranch = w;
    })();
    (function hookSidebar() {
        var o = window.adjustSidebarForRole; if (typeof o !== 'function' || o.__sp) return;
        var w = function () { var r = o.apply(this, arguments); schedCheck(); return r; };
        w.__sp = true; window.adjustSidebarForRole = w;
    })();
    function startObs() {
        var ws = el('workspace-content'); if (!ws) return false;
        new MutationObserver(schedCheck).observe(ws, { childList: true, subtree: true });
        schedCheck(); return true;
    }
    if (!startObs()) document.addEventListener('DOMContentLoaded', startObs);

    // ---------- styles ----------
    function ensureStyle() {
        if (el('wdsp-style')) return;
        var s = document.createElement('style'); s.id = 'wdsp-style';
        s.textContent = [
            /* sidebar: dark blue */
            'body.wdsp .sidebar{background:linear-gradient(180deg,#0b1f4d 0%,#0a1a3f 100%)!important;border-right:none!important;box-shadow:4px 0 18px rgba(2,8,23,.25)}',
            'body.wdsp .sidebar .brand-title{color:#fff!important}body.wdsp .sidebar .subtitle{color:#93c5fd!important}',
            'body.wdsp .sidebar button:not(.wdsp-nav):not([onclick*="logout"]):not(#wdp-sidebar-btn){display:none!important}',
            'body.wdsp .sidebar .wdsp-nav{background:transparent;border:none;border-left:3px solid transparent;border-radius:8px;color:#cbd5e1;padding:11px 12px;margin-bottom:2px;font-weight:600;box-shadow:none;text-align:left}',
            'body.wdsp .sidebar .wdsp-nav:hover{background:rgba(255,255,255,.08);color:#fff;transform:none;filter:none}',
            'body.wdsp .sidebar .wdsp-nav.on{background:#1d4ed8;border-left-color:#93c5fd;color:#fff}',
            'body.wdsp .sidebar #wdp-sidebar-btn{background:rgba(255,255,255,.08)!important;color:#e2e8f0!important;border:none!important}',
            'body.wdsp .sidebar .btn-logout{background:rgba(220,38,38,.18)!important;color:#fecaca!important;border:none!important}',
            'body.wdsp-wide .sidebar{display:none!important}',
            'body.wdsp .main-content-area{background:#eef2f7}',
            'body.wdsp .wdsp-hide{display:none!important}',
            'body.wdsp .wdsp-inv thead th:nth-child(5),body.wdsp .wdsp-inv thead th:nth-child(6),body.wdsp .wdsp-inv tbody tr td:nth-child(5):not(:only-child),body.wdsp .wdsp-inv tbody tr td:nth-child(6):not(:only-child){display:none!important}',
            '.wdsp-us{font-size:11px;color:#475569;margin-top:3px;font-weight:600}',
            /* checkout */
            '.wdsp-pos{display:flex;flex-direction:column;gap:10px;height:calc(100vh - 50px);min-height:580px;font-variant-numeric:tabular-nums}',
            '.wdsp-top{display:flex;align-items:center;gap:16px;background:#0b1f4d;color:#fff;border-radius:12px;padding:10px 16px;flex-wrap:wrap}',
            '.wdsp-top .b{display:flex;flex-direction:column;flex:1;min-width:160px}.wdsp-top .b b{font-size:17px}.wdsp-top .b span{font-size:12px;color:#93c5fd}',
            '.wdsp-top .m{display:flex;gap:18px;font-size:13px;color:#cbd5e1;flex-wrap:wrap}.wdsp-top .m b{color:#fff}',
            '.wdsp-top>button{width:auto;margin:0;padding:6px 12px;border:none;border-radius:8px;background:rgba(255,255,255,.14);color:#fff;font-size:16px;cursor:pointer}',
            '.wdsp-grid{flex:1;min-height:0;display:grid;grid-template-columns:minmax(260px,1fr) minmax(360px,1.5fr) minmax(270px,.9fr);gap:10px}',
            '.wdsp-grid>section{background:#fff;border:1px solid #dbe3ee;border-radius:12px;display:flex;flex-direction:column;min-height:0;overflow:hidden}',
            '.wdsp-r{background:transparent!important;border:none!important;gap:10px;overflow:auto!important}',
            '.wdsp-sc{display:flex;gap:6px;padding:10px 10px 0}.wdsp-sc input{flex:1;min-width:0;padding:11px 12px;border:2px solid #cbd5e1;border-radius:10px;font-size:15px;background:#fff}',
            '.wdsp-sc input:focus{outline:none;border-color:#1d4ed8;box-shadow:0 0 0 3px rgba(29,78,216,.15)}',
            '.wdsp-sc button{width:auto;margin:0;padding:0 14px;border:none;border-radius:10px;background:#1d4ed8;color:#fff;font-weight:700;cursor:pointer;white-space:nowrap}',
            '.wdsp-chips{display:flex;gap:6px;overflow-x:auto;padding:10px;-webkit-overflow-scrolling:touch}',
            '.wdsp-chips button{flex:none;width:auto;margin:0;padding:6px 12px;border:1px solid #cbd5e1;border-radius:999px;background:#f8fafc;color:#334155;font-size:12px;font-weight:600;cursor:pointer}',
            '.wdsp-chips button.on{background:#0b1f4d;border-color:#0b1f4d;color:#fff}',
            '.wdsp-tiles{flex:1;overflow-y:auto;padding:0 10px 10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px;align-content:start}',
            '.wdsp-tile{border:1px solid #dbe3ee;border-radius:10px;padding:9px;cursor:pointer;background:#fff}.wdsp-tile:hover{border-color:#1d4ed8;background:#f5f8ff}',
            '.wdsp-tile.out{opacity:.5}.wdsp-tile .n{font-weight:700;font-size:13px;line-height:1.25;color:#0f172a}.wdsp-tile .p{font-size:16px;font-weight:800;color:#0b1f4d;margin-top:4px}.wdsp-tile .p small{font-size:11px;font-weight:600;color:#64748b}',
            '.wdsp-tile .st{font-size:11px;color:#475569;margin-top:2px}.wdsp-tile .st.bad{color:#b91c1c;font-weight:700}.wdsp-tile .st.warn{color:#b45309;font-weight:700}',
            '.wdsp-tile .chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}.wdsp-tile .chips button{width:auto;margin:0;padding:4px 8px;font-size:11px;font-weight:700;border:1px solid #1d4ed8;background:#eff6ff;color:#1d4ed8;border-radius:6px;cursor:pointer}',
            '.wdsp-h{padding:12px 14px;font-weight:800;font-size:15px;border-bottom:1px solid #e2e8f0;color:#0f172a;display:flex;justify-content:space-between;align-items:center;gap:8px}.wdsp-h span{font-weight:600;color:#64748b;font-size:12px}',
            '.wdsp-cart{flex:1;overflow:auto}.wdsp-empty{padding:26px 14px;text-align:center;color:#64748b;font-size:13px;grid-column:1/-1}',
            'table.wdsp-t{width:100%;border-collapse:collapse;margin:0}.wdsp-t th{background:#eef2f7;color:#334155;font-size:12px;padding:8px 6px;position:sticky;top:0;text-align:left}',
            '.wdsp-t td{padding:8px 6px;border-bottom:1px solid #eef2f7;font-size:13px;vertical-align:middle}.wdsp-t .r{text-align:right;white-space:nowrap}.wdsp-t .was{font-size:11px;color:#94a3b8;text-decoration:line-through}',
            '.wdsp-t select{margin-top:3px;padding:4px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;background:#fff;max-width:150px}.wdsp-t .u{font-size:12px;color:#64748b}',
            '.wdsp-t .q{white-space:nowrap}.wdsp-t .q button{width:28px;height:28px;margin:0;padding:0;border:1px solid #cbd5e1;background:#f8fafc;border-radius:6px;font-size:16px;cursor:pointer;display:inline-block;text-align:center}',
            '.wdsp-t .q input{width:54px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;text-align:center;font-size:13px}.wdsp-t input.d{width:52px;padding:5px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px}',
            '.wdsp-t .x{width:28px;height:28px;margin:0;padding:0;border:none;background:#fee2e2;color:#b91c1c;border-radius:6px;cursor:pointer;display:inline-block}',
            '.wdsp-box{background:#fff;border:1px solid #dbe3ee;border-radius:12px;padding:12px}.wdsp-box .h{font-weight:800;font-size:14px;margin-bottom:8px;color:#0f172a}',
            '.wdsp-box input{width:100%;padding:10px;border:2px solid #cbd5e1;border-radius:9px;font-size:14px;box-sizing:border-box}.wdsp-box label{display:block;font-size:12px;font-weight:700;color:#475569;margin-bottom:4px}',
            '.wdsp-box .sel{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13px}.wdsp-box .sel button{width:auto;margin:0;padding:3px 9px;border:none;background:#fee2e2;color:#b91c1c;border-radius:6px;cursor:pointer}',
            '.wdsp-box .res{padding:8px;border-bottom:1px solid #eef2f7;font-size:13px;cursor:pointer}.wdsp-box .res:hover{background:#f1f5f9}.bad{color:#b91c1c}',
            '.wdsp-box .row{display:flex;justify-content:space-between;font-size:13px;padding:4px 0;color:#334155}',
            '.wdsp-box .grand{display:flex;justify-content:space-between;align-items:baseline;margin-top:8px;padding:12px;background:#0b1f4d;color:#fff;border-radius:10px}.wdsp-box .grand span{font-size:13px;color:#bfdbfe}.wdsp-box .grand b{font-size:30px;letter-spacing:-.5px}',
            '.wdsp-box .note{font-size:12px;color:#475569;line-height:1.45}.wdsp-box .quick{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
            '.wdsp-box .quick button{width:auto;margin:0;padding:6px 11px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;font-weight:700;font-size:12px;cursor:pointer}',
            '.wdsp-box .chg{margin-top:8px;font-size:18px;font-weight:800}.wdsp-box .chg.ok{color:#15803d}.wdsp-box .chg.bad{color:#b91c1c}',
            '.wdsp-bar{display:flex;gap:8px;align-items:stretch}.wdsp-bar .bt{display:none}',
            '.wdsp-bar button{flex:1;margin:0;padding:15px 8px;border:2px solid #cbd5e1;border-radius:10px;background:#fff;color:#0f172a;font-weight:800;font-size:14px;cursor:pointer;width:auto;justify-content:center}',
            '.wdsp-bar button.on{background:#1d4ed8;border-color:#1d4ed8;color:#fff}.wdsp-bar .hold,.wdsp-bar .held{border-color:#f59e0b;color:#92400e;background:#fffbeb}',
            '.wdsp-bar .cancel{border-color:#fca5a5;color:#b91c1c;background:#fef2f2}.wdsp-bar .done{flex:1.6;background:#15803d;border-color:#15803d;color:#fff;font-size:16px}.wdsp-bar .done:disabled{opacity:.6}',
            '#wdsp-toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:3500;padding:10px 16px;border-radius:10px;background:#166534;color:#fff;font-weight:700;font-size:13px;display:none;max-width:90%;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,.3)}#wdsp-toast.bad{background:#b91c1c}',
            '.wdsp-change-banner{background:#15803d;color:#fff;font-size:28px;font-weight:900;text-align:center;padding:16px;border-radius:12px;margin-bottom:12px}',
            '.wdsp-modal{position:fixed;inset:0;background:rgba(2,8,23,.6);z-index:3000;display:flex;align-items:center;justify-content:center;padding:14px}.wdsp-modal>div{background:#fff;border-radius:14px;width:100%;max-width:520px;max-height:88vh;overflow:auto;padding:16px}',
            '.wdsp-modal .hrow{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:10px 0;border-bottom:1px solid #eef2f7}.wdsp-modal .sub{font-size:12px;color:#64748b}',
            '.wdsp-modal button{width:auto;margin:0;padding:6px 12px;border:1px solid #1d4ed8;background:#eff6ff;color:#1d4ed8;border-radius:8px;font-weight:700;cursor:pointer;display:inline-block}.wdsp-modal button.x{border-color:#fca5a5;background:#fef2f2;color:#b91c1c}',
            '.wdsp-cam{position:fixed;inset:0;background:#000;z-index:3200}.wdsp-cam video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}',
            '.wdsp-cam .bar{position:relative;z-index:2;display:flex;justify-content:space-between;align-items:center;padding:14px 16px;color:#fff;background:linear-gradient(#000c,#0000)}.wdsp-cam .bar button{width:auto;margin:0;padding:8px 16px;border:none;border-radius:8px;background:#fff;font-weight:700}',
            '.wdsp-cam .fr{position:absolute;left:50%;top:42%;width:84%;max-width:380px;height:130px;transform:translate(-50%,-50%);border:3px solid #22c55e;border-radius:14px;box-shadow:0 0 0 9999px rgba(0,0,0,.35)}',
            '.wdsp-cam .stt{position:absolute;left:0;right:0;bottom:0;padding:16px;color:#e2e8f0;text-align:center;font-weight:700;font-size:14px;background:linear-gradient(#0000,#000d)}',
            /* dashboard */
            '#workspace-content:has(> #wdsp-home) > :not(#wdsp-home){display:none!important}',
            '#wdsp-home .wdsp-dh{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:14px}#wdsp-home h2{margin:2px 0;font-size:26px;color:#0b1f4d}#wdsp-home .sub{font-size:12px;color:#64748b}',
            '#wdsp-home .go{width:auto;margin:0;padding:12px 22px;border:none;border-radius:10px;background:#1d4ed8;color:#fff;font-weight:800;font-size:14px;cursor:pointer;display:inline-block}',
            '.wdsp-kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:14px}.wdsp-kp .k{background:#fff;border:1px solid #dbe3ee;border-radius:12px;padding:14px;border-top:3px solid #1d4ed8}',
            '.wdsp-kp .l{font-size:12px;font-weight:700;color:#64748b}.wdsp-kp .v{font-size:26px;font-weight:900;color:#0b1f4d;margin-top:4px}.wdsp-kp .n{font-size:12px;color:#64748b;margin-top:2px}',
            '#wdsp-home .ql{display:flex;gap:8px;flex-wrap:wrap}#wdsp-home .ql button{width:auto;margin:0;padding:10px 14px;border:1px solid #cbd5e1;background:#f8fafc;border-radius:9px;font-weight:700;cursor:pointer;display:inline-block}',
            '.wdsp-promo{font-size:11px;color:#b45309;font-weight:700}',
            /* units editor */
            '.wdsp-ub{border:1px solid #bfdbfe;background:#f5f9ff;border-radius:10px;padding:10px;margin-bottom:12px}.wdsp-ub .t{font-weight:800;font-size:13px;color:#0b1f4d}.wdsp-ub .s{font-size:11px;color:#475569;margin:3px 0 6px;line-height:1.5}',
            '.wdsp-ur{display:grid;grid-template-columns:1.1fr .7fr 1fr 1fr 28px;gap:5px;margin-bottom:5px;align-items:center}.wdsp-ur.hd{font-size:10px;font-weight:700;color:#475569}',
            '.wdsp-ur input{width:100%;min-width:0;padding:7px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px;box-sizing:border-box}.wdsp-ur input[readonly]{background:#e2e8f0}',
            '.wdsp-ur .ux{width:28px;height:28px;margin:0;padding:0;border:none;background:#fee2e2;color:#b91c1c;border-radius:6px;cursor:pointer;display:inline-block}',
            '#wdsp-uadd{width:auto;margin:4px 0 8px;padding:6px 10px;font-size:12px;font-weight:700;border:1px dashed #1d4ed8;background:#fff;color:#1d4ed8;border-radius:8px;cursor:pointer;display:inline-block}',
            '.wdsp-pc{font-size:12px;color:#334155;display:flex;gap:6px;align-items:center;flex-wrap:wrap}.wdsp-pc select,.wdsp-pc input{padding:5px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;width:auto}.wdsp-pc input{width:110px}',
            /* tablets and phones: stack the three sections */
            '@media (max-width:1000px){',
            '.wdsp-pos{height:auto;min-height:0;padding-bottom:150px}.wdsp-grid{grid-template-columns:1fr}.wdsp-l{max-height:62vh}.wdsp-m{min-height:200px}.wdsp-cart{max-height:50vh}',
            '.wdsp-tiles{grid-template-columns:repeat(auto-fill,minmax(130px,1fr))}.wdsp-top .m{gap:10px;font-size:12px}',
            '.wdsp-bar{position:fixed;left:0;right:0;bottom:0;z-index:850;background:#fff;border-top:2px solid #0b1f4d;padding:8px 8px calc(8px + env(safe-area-inset-bottom,0px));display:grid;grid-template-columns:repeat(4,1fr);gap:6px;box-shadow:0 -6px 20px rgba(2,8,23,.2)}',
            '.wdsp-bar .bt{display:flex;grid-column:1/-1;justify-content:space-between;align-items:baseline;color:#0b1f4d;font-weight:700}.wdsp-bar .bt b{font-size:26px}',
            '.wdsp-bar button{padding:13px 4px;font-size:12px}.wdsp-bar .done{grid-column:span 2;font-size:15px}.wdsp-bar .cancel{grid-column:span 1}',
            '.wdsp-ur{grid-template-columns:1fr 1fr 1fr 28px}.wdsp-ur .ub,.wdsp-ur.hd span:nth-child(4){display:none}',
            '}'
        ].join('\n');
        document.head.appendChild(s);
    }

    // hooks used by supermarket-stage2-patch.js
    window.wdspUnitsOf = unitsOf; window.wdspBreakdown = breakdown; window.wdspCloseCam = closeCam;
    window.wdspStop = function () { if (P.on) stopCheckout(); };
    window.wdspRefresh = function () { if (P.on) rSum(); };
    window.wdspSetView = function (v) { P.view = v; ensureNav(); };
    window.wdspAddWhenReady = function (id, ui) { var n = 0; (function t() { if (P.items[id]) { addLine(id, ui || 0, 1); return; } if (++n < 20) setTimeout(t, 150); })(); };

    console.log('Wise Decision supermarket-pro-patch.js v3 (Stage 1 + hooks for Stage 2 and 3) loaded');
})();
