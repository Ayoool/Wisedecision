// ==================== ACCOUNTANT EDIT ORDER PATCH v1 ====================
// Load LAST (after idle-logout-patch.js), with defer.
//
// Adds an "Edit" button to every row of the Accountant's Pending Payments queue.
//   - The accountant can REDUCE a quantity or REMOVE an item (never raise a quantity or add an item).
//   - The new total is saved on the pending order, then "Process Payment" uses it.
//   - Stock is not touched here: it is only deducted when payment is accepted.
//   - The save is atomic: it is refused if the order was paid, cancelled or changed by someone else meanwhile.
//   - The first edit keeps a copy of the original items and total (originalItems / originalTotal),
//     and every edit records who did it, when, and the reason (editedBy / editedAt / editReason / editCount).
//
// Who may edit: see ALLOWED below (add 'Cashier' to the list if cashiers should edit too).

(function () {
    'use strict';
    if (window.__wdAccEdit) return;
    window.__wdAccEdit = true;

    var ALLOWED = ['Admin', 'Manager', 'Accountant'];
    var current = null;   // { txId, order } for the open editor

    // ---------- small helpers ----------
    function esc(s) {
        if (typeof escapeHtml === 'function') return escapeHtml(s);
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function r2(n) { return Math.round(n * 100) / 100; }
    function money(n) { return '₦' + r2(Number(n) || 0).toLocaleString(); }
    function canEdit() {
        return typeof currentUserRole !== 'undefined' && ALLOWED.indexOf(currentUserRole) !== -1;
    }
    function whoAmI() {
        var el = document.getElementById('user-role-label');
        if (el && el.textContent) return el.textContent;
        return (typeof currentUserRole !== 'undefined') ? currentUserRole : 'Staff';
    }
    function unitWord(item) {
        try {
            var l = getUnitLabels(item);
            if (item.saleUnit === 'Piece') return l.baseName.toLowerCase();
            if (item.saleUnit === 'Kg' || item.saleUnit === 'g') return item.saleUnit.toLowerCase();
            return l.bulkName.toLowerCase();
        } catch (e) { return ''; }
    }
    function orderRef(txId) {
        return firebase.database().ref('stores/' + currentStoreId + '/pendingOrders/' + txId);
    }

    // ---------- editor window ----------
    function closeEditor() {
        var m = document.getElementById('ace-edit-modal');
        if (m) m.remove();
        current = null;
    }

    function openEdit(txId) {
        if (!canEdit()) {
            alert('Access Restricted: only an Admin, Manager or Accountant can edit an order.');
            return;
        }
        if (typeof currentStoreId === 'undefined' || !currentStoreId) return;

        orderRef(txId).once('value').then(function (snap) {
            if (!snap.exists()) {
                alert('This order is no longer in the pending queue (it may have been paid or cancelled).');
                return;
            }
            var order = snap.val();
            if (order.status !== 'Pending Verification') {
                alert('This order is no longer waiting for payment, so it cannot be edited.');
                return;
            }
            current = { txId: txId, order: order };
            renderEditor(txId, order);
        }).catch(function (e) {
            alert('Could not load the order: ' + (e && e.message));
        });
    }

    function renderEditor(txId, order) {
        var old = document.getElementById('ace-edit-modal');
        if (old) old.remove();

        var items = Array.isArray(order.items) ? order.items : [];
        var rows = items.map(function (it, i) {
            var qty = Number(it.qty) || 0;
            var u = unitWord(it);
            var key = it.id || it.name || '';
            return '' +
                '<div class="ace-row" data-i="' + i + '" style="display:flex; align-items:center; gap:8px; padding:10px 4px; border-bottom:1px solid #f1f5f9;">' +
                    '<div style="flex:1; min-width:0;">' +
                        '<div class="ace-name" style="font-weight:bold; font-size:13px; color:#0f172a;">' + esc(it.name || 'Item') + '</div>' +
                        '<div style="font-size:11px; color:#64748b;">Sold: ' + qty + (u ? ' ' + esc(u) : '') + ' @ ' + money(it.price) + '</div>' +
                        '<div class="ace-line" style="font-size:12px; font-weight:bold; color:#0369a1; margin-top:2px;">' + money(it.total) + '</div>' +
                    '</div>' +
                    '<div style="display:flex; flex-direction:column; align-items:stretch; gap:4px;">' +
                        '<input type="number" class="ace-qty" min="0" max="' + qty + '" step="any" inputmode="decimal" value="' + qty + '"' +
                            ' data-orig="' + qty + '" data-total="' + (Number(it.total) || 0) + '" data-key="' + esc(key) + '"' +
                            ' style="width:84px; padding:7px; border:1px solid #cbd5e1; border-radius:8px; font-size:14px; text-align:center;">' +
                        '<button type="button" class="ace-remove menu-btn" style="margin:0; padding:3px 6px; font-size:11px; width:auto; background:#fef2f2; color:#991b1b; border:1px solid #fecaca;">Remove</button>' +
                    '</div>' +
                '</div>';
        }).join('');

        if (!rows) rows = '<div style="text-align:center; color:#64748b; font-size:12px; padding:14px;">This order has no items to edit.</div>';

        var m = document.createElement('div');
        m.id = 'ace-edit-modal';
        m.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.65); display:flex; justify-content:center; align-items:center; z-index:1200; padding:16px; box-sizing:border-box;';
        m.innerHTML = '' +
            '<div style="background:#fff; color:#0f172a; border-radius:14px; width:100%; max-width:480px; max-height:92vh; overflow-y:auto; padding:18px; box-sizing:border-box; box-shadow:0 20px 45px rgba(15,23,42,0.25);">' +
                '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:6px;">' +
                    '<h3 style="margin:0; font-size:17px;">✏ Edit Order — ' + esc(txId) + '</h3>' +
                    '<button type="button" id="ace-close" class="menu-btn btn-logout" style="width:auto; margin:0; padding:6px 12px;">✕</button>' +
                '</div>' +
                '<div style="font-size:12px; color:#64748b; margin-bottom:10px; line-height:1.5;">' +
                    'Staff: <strong>' + esc(order.staff || order.soldBy || 'Staff') + '</strong> · Customer: <strong>' + esc(order.customerName || 'Walk-In Customer') + '</strong><br>' +
                    'You can reduce a quantity or remove an item. Set a quantity to 0 (or tap Remove) to take the item off the order.' +
                '</div>' +
                '<div id="ace-items" style="border:1px solid #eef2f7; border-radius:10px; padding:4px 8px; max-height:44vh; overflow-y:auto;">' + rows + '</div>' +
                '<div style="margin-top:12px;">' +
                    '<label style="font-size:12px; font-weight:bold; color:#475569;">Reason (optional)</label>' +
                    '<input type="text" id="ace-reason" maxlength="200" placeholder="e.g. Customer did not have enough money" style="width:100%; padding:9px; border:1px solid #cbd5e1; border-radius:8px; margin-top:4px; box-sizing:border-box; font-size:13px;">' +
                '</div>' +
                '<div style="margin-top:12px; background:#f0f9ff; border:1px solid #bae6fd; border-radius:10px; padding:10px 14px; font-size:13px;">' +
                    '<div style="display:flex; justify-content:space-between; color:#64748b;"><span>Old total</span><span id="ace-old-total">' + money(order.totalAmount) + '</span></div>' +
                    '<div style="display:flex; justify-content:space-between; font-weight:bold; font-size:16px; margin-top:4px;"><span>New total</span><span id="ace-new-total" style="color:#0369a1;">' + money(order.totalAmount) + '</span></div>' +
                '</div>' +
                '<div id="ace-msg" style="display:none; margin-top:10px; padding:8px 10px; border-radius:8px; font-size:12px; background:#fef2f2; color:#991b1b; border:1px solid #fecaca;"></div>' +
                '<div style="display:flex; gap:10px; margin-top:14px;">' +
                    '<button type="button" id="ace-save" class="menu-btn btn-action-primary" style="margin:0; flex:1; justify-content:center;">Save Changes</button>' +
                    '<button type="button" id="ace-cancel" class="menu-btn" style="margin:0; width:auto; background:#f1f5f9; border:1px solid #cbd5e1; color:#0f172a;">Cancel</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(m);

        m.querySelectorAll('.ace-qty').forEach(function (inp) {
            inp.addEventListener('input', recalc);
        });
        m.querySelectorAll('.ace-remove').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var row = btn.closest('.ace-row');
                var inp = row.querySelector('.ace-qty');
                inp.value = (parseFloat(inp.value) === 0) ? inp.getAttribute('data-orig') : '0';
                recalc();
            });
        });
        document.getElementById('ace-close').onclick = closeEditor;
        document.getElementById('ace-cancel').onclick = closeEditor;
        document.getElementById('ace-save').onclick = save;
        recalc();
    }

    // Reads the inputs. Returns { edits, invalid, anyKept, changed, newTotal }
    function readInputs() {
        var order = current.order;
        var edits = [];
        var invalid = false, anyKept = false, changed = false, reduction = 0;
        document.querySelectorAll('#ace-edit-modal .ace-qty').forEach(function (inp) {
            var orig = Number(inp.getAttribute('data-orig')) || 0;
            var oldLine = Number(inp.getAttribute('data-total')) || 0;
            var raw = parseFloat(inp.value);
            var v = r2(raw);
            var bad = isNaN(raw) || v < 0 || v > orig;
            if (bad) invalid = true;
            if (!bad && v > 0) anyKept = true;
            if (!bad && v !== orig) changed = true;
            var newLine = (!bad && orig > 0) ? r2(oldLine * v / orig) : oldLine;
            reduction += (oldLine - newLine);
            edits.push({ key: inp.getAttribute('data-key'), orig: orig, qty: v, bad: bad, newLine: newLine, input: inp });
        });
        var newTotal = Math.max(0, r2((Number(order.totalAmount) || 0) - reduction));
        return { edits: edits, invalid: invalid, anyKept: anyKept, changed: changed, newTotal: newTotal };
    }

    function recalc() {
        if (!current) return;
        var s = readInputs();
        s.edits.forEach(function (e) {
            var row = e.input.closest('.ace-row');
            var line = row.querySelector('.ace-line');
            var name = row.querySelector('.ace-name');
            var btn = row.querySelector('.ace-remove');
            e.input.style.borderColor = e.bad ? '#dc2626' : '#cbd5e1';
            if (line) line.textContent = money(e.newLine);
            var removed = !e.bad && e.qty === 0;
            row.style.opacity = removed ? '0.55' : '1';
            if (name) name.style.textDecoration = removed ? 'line-through' : 'none';
            if (btn) btn.textContent = removed ? 'Restore' : 'Remove';
        });
        var nt = document.getElementById('ace-new-total');
        if (nt) nt.textContent = money(s.newTotal);
        var msg = document.getElementById('ace-msg');
        if (msg) {
            if (s.invalid) { msg.style.display = 'block'; msg.textContent = 'A quantity is invalid. It must be between 0 and the quantity originally sold.'; }
            else if (!s.anyKept) { msg.style.display = 'block'; msg.textContent = 'You cannot remove every item. To drop the whole order, close this window and use Cancel on the order.'; }
            else msg.style.display = 'none';
        }
        var save = document.getElementById('ace-save');
        if (save) {
            save.disabled = s.invalid || !s.anyKept || !s.changed;
            save.style.opacity = save.disabled ? '0.6' : '1';
        }
    }

    function save() {
        if (!current) return;
        var s = readInputs();
        if (s.invalid || !s.anyKept) { recalc(); return; }
        if (!s.changed) { closeEditor(); return; }

        var txId = current.txId;
        var before = Number(current.order.totalAmount) || 0;
        var edits = s.edits;
        var reasonEl = document.getElementById('ace-reason');
        var reason = reasonEl ? String(reasonEl.value || '').trim().slice(0, 200) : '';
        var by = whoAmI();
        var nowIso = new Date().toISOString();

        var btn = document.getElementById('ace-save');
        if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

        orderRef(txId).transaction(function (cur) {
            if (!cur) return cur;                                   // not loaded yet: the real value will be retried
            if (cur.status !== 'Pending Verification') return;       // already paid / cancelled -> abort
            var items = Array.isArray(cur.items) ? cur.items : [];
            if (items.length !== edits.length) return;               // order changed -> abort

            var newItems = [];
            var reduction = 0;
            for (var k = 0; k < items.length; k++) {
                var it = items[k], e = edits[k];
                if ((it.id || it.name || '') !== e.key || (Number(it.qty) || 0) !== e.orig) return;   // changed by someone else -> abort
                var oldLine = Number(it.total) || 0;
                if (e.qty <= 0) { reduction += oldLine; continue; }
                var copy = Object.assign({}, it);
                if (e.qty < e.orig) {
                    var ratio = e.qty / e.orig;
                    copy.qty = e.qty;
                    copy.total = r2(oldLine * ratio);
                    if (copy.piecesNeeded !== undefined) copy.piecesNeeded = r2((Number(copy.piecesNeeded) || 0) * ratio);
                    reduction += (oldLine - copy.total);
                }
                newItems.push(copy);
            }
            if (newItems.length === 0) return;

            if (cur.originalItems === undefined) {
                cur.originalItems = items;
                cur.originalTotal = Number(cur.totalAmount) || 0;
            }
            cur.items = newItems;
            cur.totalAmount = Math.max(0, r2((Number(cur.totalAmount) || 0) - reduction));
            cur.editedBy = by;
            cur.editedAt = nowIso;
            cur.editReason = reason;
            cur.editCount = (Number(cur.editCount) || 0) + 1;
            return cur;
        }).then(function (res) {
            if (!res.committed) {
                if (btn) { btn.disabled = false; btn.textContent = 'Save Changes'; }
                alert('Could not save: the order was already paid, cancelled, or changed by someone else.\n\nClose this window, refresh the queue and try again.');
                return;
            }
            var saved = res.snapshot.val() || {};
            try {
                if (typeof window.auditLog === 'function') {
                    window.auditLog('order_edit', txId,
                        'Order ' + txId + ' edited by ' + by + ': ' + money(before) + ' → ' + money(saved.totalAmount) + (reason ? ' (' + reason + ')' : ''),
                        { oldTotal: before, newTotal: saved.totalAmount, reason: reason });
                }
            } catch (e) { /* never block the save */ }
            closeEditor();
            try { if (typeof loadPendingOrdersQueue === 'function') loadPendingOrdersQueue(); } catch (e) {}
            alert('Order ' + txId + ' updated.\n\nNew total: ' + money(saved.totalAmount) + ' (was ' + money(before) + ').\nTap "Process Payment" to collect it.');
        }).catch(function (e) {
            if (btn) { btn.disabled = false; btn.textContent = 'Save Changes'; }
            alert('Could not save the changes: ' + (e && e.message));
        });
    }

    // ---------- put an Edit button on every pending-order row ----------
    function decorate() {
        if (!canEdit()) return;
        var body = document.getElementById('accountant-queue-body');
        if (!body) return;
        body.querySelectorAll('button[onclick*="viewPendingOrderDetails"]').forEach(function (viewBtn) {
            var cell = viewBtn.parentNode;
            if (!cell || cell.querySelector('.ace-edit-btn')) return;
            var m = /viewPendingOrderDetails\('([^']*)'\)/.exec(viewBtn.getAttribute('onclick') || '');
            if (!m) return;
            var txId = m[1];
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'menu-btn ace-edit-btn';
            b.textContent = 'Edit ✏';
            b.style.cssText = 'padding:4px 10px; font-size:11px; width:auto; display:inline-block; background:#fffbeb; color:#b45309; border:1px solid #fde68a;';
            b.onclick = function () { openEdit(txId); };
            viewBtn.insertAdjacentElement('afterend', b);
        });
    }

    var timer = null;
    function schedule() {
        if (timer) return;
        timer = setTimeout(function () { timer = null; try { decorate(); } catch (e) {} }, 80);
    }
    function start() {
        var ws = document.getElementById('workspace-content');
        if (!ws) return false;
        new MutationObserver(schedule).observe(ws, { childList: true, subtree: true });
        schedule();
        return true;
    }
    if (!start()) document.addEventListener('DOMContentLoaded', start);

    window.wdAccountantEditOrder = openEdit;   // handy for testing from the console
    console.log('Wise Decision accountant-edit-patch.js v1 loaded');
})();
