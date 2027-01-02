// WISE DECISION STOCK HOLD PATCH v1. Load LAST, with defer.
// Unpaid orders (last 24 hours) hold their stock. Payment is blocked if stock is no longer enough.
(function () {
    'use strict';
    var HOLD_HOURS = 24, busy = false;

    function read(path) { return firebase.database().ref('stores/' + currentStoreId + '/' + path).once('value').then(function (s) { return s.val() || {}; }); }
    function pieces(l) { return Number(l.piecesNeeded !== undefined ? l.piecesNeeded : l.qty) || 0; }
    function sum(lines) {
        var t = {};
        (lines || []).forEach(function (l) { if (l.id) t[l.id] = (t[l.id] || 0) + pieces(l); });
        return t;
    }

    // Returns a message for every product that is short. holds = true also subtracts other unpaid orders.
    function shortages(lines, branch, holds, skipTx) {
        return Promise.all([read('inventory/' + branch), holds ? read('pendingOrders') : {}]).then(function (r) {
            var inv = r[0], held = {}, cutoff = Date.now() - HOLD_HOURS * 3600000;
            Object.keys(r[1]).forEach(function (tx) {
                var o = r[1][tx];
                if (tx === skipTx || o.status !== 'Pending Verification' || (o.branchId || 'main') !== branch || new Date(o.date).getTime() < cutoff) return;
                var t = sum(o.items);
                Object.keys(t).forEach(function (id) { held[id] = (held[id] || 0) + t[id]; });
            });
            var need = sum(lines);
            return Object.keys(need).map(function (id) {
                var p = inv[id];
                var name = (lines.find(function (l) { return l.id === id; }) || {}).name || 'Item';
                if (!p) return name + ': no longer in inventory';
                var stock = Number(p.stock !== undefined ? p.stock : p.stockQty) || 0;
                var free = Math.max(0, Math.round((stock - (held[id] || 0)) * 100) / 100);
                if (need[id] <= free + 0.001) return '';
                return name + ': only ' + formatStockLabel(Object.assign({}, p, { stock: free })) + ' available' +
                    (held[id] ? ' (others are waiting for payment)' : '');
            }).filter(Boolean);
        });
    }

    // Runs the original action only when there is enough stock
    function guard(name, describe) {
        var prev = window[name];
        if (typeof prev !== 'function') return;
        window[name] = function () {
            var self = this, args = arguments;
            if (!navigator.onLine) return prev.apply(self, args);   // offline sales still work, unchecked
            if (busy) return;
            busy = true;
            describe().then(function (short) {
                busy = false;
                if (short.length) return alert('Not enough stock:\n\n' + short.join('\n') + '\n\nReduce or remove the item.');
                return prev.apply(self, args);
            }).catch(function (e) {
                busy = false;
                alert('Could not check stock: ' + e.message + '\nPlease try again.');
            });
        };
    }

    function cartCheck() {
        if (!currentCart.length) return Promise.resolve([]);
        return shortages(currentCart.slice(), currentBranch, true);
    }

    window.addEventListener('load', function () {
        guard('submitOrderForAccountant', function () {
            // the Accountant's button goes straight to payment, which is checked below
            return currentUserRole === 'Accountant' ? Promise.resolve([]) : cartCheck();
        });
        guard('processDirectPosPayment', cartCheck);
        guard('completeSplitCheckout', function () {
            if (!currentActiveOrder) return Promise.resolve([]);
            return read('pendingOrders/' + currentActiveOrder.txId).then(function (order) {
                // paying: compare with the stock actually left
                return shortages(order.items || [], order.branchId || 'main', false);
            });
        });
    });
})();
