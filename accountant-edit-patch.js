// ==================== ACCOUNTANT EDIT ORDER PATCH v2 ====================
// Accountant only: add products, remove items and change quantities on a pending order.
// Stock is still deducted only when payment is accepted.
(function () {
    'use strict';
    if (window.__wdAccEdit) return;
    window.__wdAccEdit = true;

    var ALLOWED = ['Accountant'];
    var state = null;   // { txId, order, lines, stock }

    function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
    function money(n) { return '₦' + r2(n).toLocaleString(); }
    function $(id) { return document.getElementById(id); }
    function canEdit() { return ALLOWED.indexOf(currentUserRole) !== -1; }
    function orderRef(txId) { return firebase.database().ref('stores/' + currentStoreId + '/pendingOrders/' + txId); }
    function upp(line) { return line.saleUnit === 'Pack' ? (Number(line.unitsPerPack) || 1) : 1; }
    function stockOf(p) { return Number(p.stock !== undefined ? p.stock : (p.stockQty || 0)) || 0; }
    function priceFor(p, unit, tier) {
        if (unit === 'Piece') return getPiecePrice(p, tier);
        var retail = Number(p.price || p.retailPrice) || 0;
        return tier === 'Wholesale' ? (Number(p.wholesalePrice) || retail) : retail;
    }
    function unitName(line, unit) {
        var l = getUnitLabels(line);
        return unit === 'Piece' ? l.baseName : unit === 'Pack' ? l.bulkName : unit;
    }
    function total() { return r2(state.lines.reduce(function (s, l) { return s + l.total; }, 0)); }
    function close() { var m = $('ace-modal'); if (m) m.remove(); state = null; }

    function open(txId) {
        if (!canEdit()) return alert('Only the Accountant can edit an order.');
        orderRef(txId).once('value').then(function (snap) {
            var order = snap.val();
            if (!order || order.status !== 'Pending Verification') return alert('This order has already been paid or cancelled.');
            var branch = order.branchId || 'main';
            return firebase.database().ref('stores/' + currentStoreId + '/inventory/' + branch).once('value').then(function (inv) {
                state = { txId: txId, order: order, lines: JSON.parse(JSON.stringify(order.items || [])), stock: inv.val() || {} };
                build();
            });
        }).catch(function (e) { alert('Could not load the order: ' + e.message); });
    }

    function build() {
        var old = $('ace-modal');
        if (old) old.remove();
        var m = document.createElement('div');
        m.id = 'ace-modal';
        m.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.65); display:flex; justify-content:center; align-items:center; z-index:1200; padding:12px; box-sizing:border-box;';
        var field = 'padding:9px; border:1px solid #cbd5e1; border-radius:8px; font-size:14px; box-sizing:border-box;';
        m.innerHTML = '<div style="background:#fff; color:#0f172a; border-radius:14px; width:100%; max-width:480px; max-height:94vh; overflow-y:auto; padding:16px; box-sizing:border-box;">' +
            '<h3 style="margin:0 0 10px; font-size:17px;">Edit Order ' + escapeHtml(state.txId) + '</h3>' +
            '<input id="ace-search" placeholder="Search to add a product..." autocomplete="off" style="width:100%;' + field + '">' +
            '<div id="ace-found"></div>' +
            '<div id="ace-lines" style="margin-top:8px; max-height:42vh; overflow-y:auto;"></div>' +
            '<input id="ace-reason" maxlength="200" placeholder="Reason (optional)" style="width:100%; margin-top:10px;' + field + '">' +
            '<div style="display:flex; justify-content:space-between; margin:12px 0; font-size:16px; font-weight:bold;"><span>Old ' + money(state.order.totalAmount) + '</span><span>New <span id="ace-total"></span></span></div>' +
            '<div style="display:flex; gap:10px;"><button type="button" id="ace-save" class="menu-btn btn-action-primary" style="margin:0; flex:1; justify-content:center;">Save Changes</button>' +
            '<button type="button" id="ace-cancel" class="menu-btn" style="margin:0; width:auto;">Cancel</button></div></div>';
        document.body.appendChild(m);

        $('ace-cancel').onclick = close;
        $('ace-save').onclick = save;
        $('ace-search').oninput = search;
        $('ace-found').onclick = function (e) {
            var b = e.target.closest('button');
            if (b) add(b.dataset.id);
        };
        $('ace-lines').onclick = function (e) {
            var b = e.target.closest('button');
            if (!b) return;
            var i = Number(b.dataset.i);
            if (b.dataset.by) setQty(i, r2(state.lines[i].qty + Number(b.dataset.by)));
            else { state.lines.splice(i, 1); draw(); }
        };
        $('ace-lines').onchange = function (e) {
            var i = Number(e.target.dataset.i), line = state.lines[i];
            if (e.target.tagName === 'SELECT') {
                var p = state.stock[line.id];
                line.saleUnit = e.target.value;
                line.price = priceFor(p, line.saleUnit, line.customerType);
                setQty(i, line.qty);
            } else setQty(i, parseFloat(e.target.value));
        };
        draw();
    }

    function search() {
        var q = $('ace-search').value.trim().toLowerCase();
        var ids = !q ? [] : Object.keys(state.stock).filter(function (id) {
            var p = state.stock[id];
            return String(p.name || p.productName || '').toLowerCase().indexOf(q) > -1 || String(p.barcode || '') === q;
        }).slice(0, 8);
        $('ace-found').innerHTML = ids.map(function (id) {
            var p = state.stock[id], out = stockOf(p) <= 0;
            return '<button type="button" data-id="' + escapeHtml(id) + '"' + (out ? ' disabled' : '') + ' style="display:block; width:100%; text-align:left; padding:10px; border:0; border-bottom:1px solid #e2e8f0; background:#f8fafc; color:#0f172a;">' +
                escapeHtml(p.name || p.productName || 'Item') + ' · ' + (out ? 'Out of stock' : escapeHtml(formatStockLabel(p))) + '</button>';
        }).join('') || (q ? '<div style="padding:8px; font-size:12px;">No product found.</div>' : '');
    }

    function add(id) {
        var p = state.stock[id];
        var many = (Number(p.unitsPerPack) || 1) > 1;
        var unit = p.soldByWeight ? (p.weightUnit || 'Kg') : many ? 'Piece' : 'Pack';
        var tier = (state.order.items && state.order.items[0] && state.order.items[0].customerType) || 'Retail';
        var at = state.lines.findIndex(function (l) { return l.id === id && l.saleUnit === unit; });
        $('ace-search').value = '';
        $('ace-found').innerHTML = '';
        if (at > -1) return setQty(at, r2(state.lines[at].qty + 1));
        var line = {
            id: id, name: p.name || p.productName || 'Item', qty: 0, saleUnit: unit,
            unitsPerPack: Number(p.unitsPerPack) || 1, piecesNeeded: 0, price: priceFor(p, unit, tier), total: 0,
            customerType: tier, baseUnitName: p.baseUnitName || '', bulkUnitName: p.bulkUnitName || ''
        };
        state.lines.unshift(line);
        setQty(0, 1);
        if (!line.qty) { state.lines.shift(); draw(); }
    }

    function setQty(i, qty) {
        var line = state.lines[i], p = state.stock[line.id];
        if (!(qty > 0)) return draw();   // use Remove to take an item off
        var pieces = r2(qty * upp(line));
        var wanted = state.lines.reduce(function (s, l, n) { return s + (n !== i && l.id === line.id ? Number(l.piecesNeeded) || 0 : 0); }, pieces);
        var before = (state.order.items || []).reduce(function (s, l) { return s + (l.id === line.id ? Number(l.piecesNeeded) || 0 : 0); }, 0);
        if (wanted > Math.max(p ? stockOf(p) : 0, before) + 0.001) {
            alert('Not enough stock for ' + line.name + '.');
            return draw();
        }
        line.qty = qty;
        line.piecesNeeded = pieces;
        line.total = r2(qty * line.price);
        draw();
    }

    function draw() {
        var btn = 'padding:6px 12px; border:1px solid #cbd5e1; border-radius:8px; background:#fff; color:#0f172a;';
        $('ace-lines').innerHTML = state.lines.map(function (l, i) {
            var p = state.stock[l.id], unit = escapeHtml(unitName(l, l.saleUnit));
            if (p && !p.soldByWeight && (Number(p.unitsPerPack) || 1) > 1) {
                unit = '<select data-i="' + i + '" style="' + btn + '">' + ['Piece', 'Pack'].map(function (u) {
                    return '<option value="' + u + '"' + (l.saleUnit === u ? ' selected' : '') + '>' + escapeHtml(unitName(l, u)) + '</option>';
                }).join('') + '</select>';
            }
            return '<div style="padding:10px 0; border-bottom:1px solid #e2e8f0; font-size:13px;">' +
                '<div style="display:flex; justify-content:space-between; gap:8px;"><strong>' + escapeHtml(l.name) + '</strong><strong>' + money(l.total) + '</strong></div>' +
                '<div style="display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-top:6px;">' +
                '<button type="button" data-i="' + i + '" data-by="-1" style="' + btn + '">−</button>' +
                '<input type="number" step="any" data-i="' + i + '" value="' + l.qty + '" style="width:64px; text-align:center;' + btn + '">' +
                '<button type="button" data-i="' + i + '" data-by="1" style="' + btn + '">+</button>' + unit +
                '<span>@ ' + money(l.price) + '</span>' +
                '<button type="button" data-i="' + i + '" style="margin-left:auto;' + btn + ' color:#991b1b;">Remove</button></div></div>';
        }).join('') || '<p style="font-size:13px;">No items. Add one, or close this and cancel the order.</p>';
        $('ace-total').textContent = money(total());
        var changed = JSON.stringify(state.lines) !== JSON.stringify(state.order.items || []);
        $('ace-save').disabled = !changed || !state.lines.length;
        $('ace-save').style.opacity = $('ace-save').disabled ? '0.6' : '1';
    }

    function save() {
        var s = state, newTotal = total(), opened = JSON.stringify(s.order.items || []);
        var reason = $('ace-reason').value.trim();
        var by = $('user-role-label') ? $('user-role-label').textContent : currentUserRole;
        $('ace-save').disabled = true;
        orderRef(s.txId).transaction(function (cur) {
            if (!cur) return cur;
            // refuse if it was paid, cancelled or changed since it was opened
            if (cur.status !== 'Pending Verification' || JSON.stringify(cur.items || []) !== opened) return;
            if (cur.originalItems === undefined) {
                cur.originalItems = cur.items || [];
                cur.originalTotal = Number(cur.totalAmount) || 0;
            }
            cur.items = s.lines;
            cur.totalAmount = newTotal;
            cur.editedBy = by;
            cur.editedAt = new Date().toISOString();
            cur.editReason = reason;
            cur.editCount = (Number(cur.editCount) || 0) + 1;
            return cur;
        }).then(function (res) {
            if (!res.committed || !res.snapshot.val()) return alert('Not saved: the order was paid, cancelled or changed by someone else. Close this and refresh the queue.');
            close();
            loadPendingOrdersQueue();
            alert('Order ' + s.txId + ' updated. New total: ' + money(newTotal));
        }).catch(function (e) { alert('Could not save: ' + e.message); if (state) draw(); });
    }

    function decorate() {
        var body = $('accountant-queue-body');
        if (!body || !canEdit()) return;
        body.querySelectorAll('button[onclick*="viewPendingOrderDetails"]').forEach(function (view) {
            if (view.parentNode.querySelector('.ace-edit-btn')) return;
            var m = /viewPendingOrderDetails\('([^']*)'\)/.exec(view.getAttribute('onclick'));
            if (!m) return;
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'menu-btn ace-edit-btn';
            b.textContent = 'Edit ✏';
            b.style.cssText = 'padding:4px 10px; font-size:11px; width:auto; display:inline-block; background:#fffbeb; color:#b45309; border:1px solid #fde68a;';
            b.onclick = function () { open(m[1]); };
            view.insertAdjacentElement('afterend', b);
        });
    }

    function start() {
        var ws = $('workspace-content');
        if (!ws) return;
        new MutationObserver(decorate).observe(ws, { childList: true, subtree: true });
        decorate();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
    window.wdAccountantEditOrder = open;
})();
