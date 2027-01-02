// ==================== WISE DECISION PLAN LIMIT PATCH (v4) ====================
// Load LAST (defer), after payments-patch.js, bulk-product-patch.js and every other patch.
//  * Blocks NEW products (Add Product, Bulk, Record Supply, Receive Transfer) and NEW staff at the plan limit.
//  * Stores can only stay on their plan or move up. The Super Admin can still change any plan.
//  * The limit comes from billing/<store>/plan. If no plan is recorded there, stores/<store>/planLimits is used.
(function () {
    'use strict';
    console.log('plan-limit-patch.js v4 loaded');

    function el(id) { return document.getElementById(id); }
    function num(n) { return Number(n) || 0; }
    function read(path) {
        return wdpTimeout(firebase.database().ref(path).once('value'), 8000).then(function (s) { return s.val(); });
    }

    // ---------- Upgrade prompt ----------
    function askUpgrade(what) {
        try { if (window.wdnavHide) wdnavHide(); } catch (e) {}
        var msg = 'You are at your limit. You can\u2019t add ' + (what === 'staff' ? 'another staff' : 'another product') +
            '.\nUpgrade your plan to add more.';
        if (currentUserRole !== 'Admin') { alert(msg + '\nPlease ask the store owner to upgrade.'); return; }
        if (confirm(msg + '\n\nTap OK to upgrade now.')) {
            var bulk = el('wdbp-modal'); if (bulk) bulk.remove();
            if (typeof closeProductModal === 'function') closeProductModal();
            if (typeof closeRecordSupplyModal === 'function') closeRecordSupplyModal();
            wdpOpenRenew(currentStoreId);
        }
    }

    // true = allowed to add `adding` new products or staff
    async function canAdd(kind, adding) {
        var key = kind === 'staff' ? 'maxStaff' : 'maxProducts';
        var sid = currentStoreId;
        if (!sid || sid === 'SUPER_ADMIN' || adding < 1) return true;
        try {
            var planId = await read('billing/' + sid + '/plan');
            var plan = planId ? await read('billingSettings/plans/' + planId) : null;
            if (plan) wdnLimits = wdpLimitsOf(planId, plan);         // so the older check uses the new plan too
            else plan = await read('stores/' + sid + '/planLimits');
            var max = plan ? num(plan[key]) : 0;
            if (max <= 0) return true;                               // no plan, or unlimited
            var have = kind === 'staff'
                ? Object.keys((await read('stores/' + sid + '/staff')) || {}).length
                : await wdpTimeout(wdnCountProducts(sid), 20000);
            if (have + adding <= max) return true;
            askUpgrade(kind);
            return false;
        } catch (e) {
            console.warn('plan check failed', e);
            alert('Could not check your plan limit. Check your internet connection and try again.');
            return false;                                           // never let it through unchecked
        }
    }

    // ---------- Guard every place that creates products ----------
    function guard(name, kind, countNew) {
        var prev = window[name];
        if (typeof prev !== 'function' || prev.__wdl) return;
        var busy = false;
        var w = async function () {
            if (busy) return;
            busy = true;
            try {
                var adding;
                try { adding = await countNew.apply(null, arguments); }
                catch (e) { alert('Could not check your plan limit. Check your internet connection and try again.'); return; }
                if (await canAdd(kind, adding)) return await prev.apply(this, arguments);
            } finally { busy = false; }
        };
        w.__wdl = true;
        w.__wdn = true;   // stops storeplans-patch.js wrapping it again every few seconds
        window[name] = w;
    }

    // how many of these names do not exist yet in the branch
    async function countMissing(branch, names) {
        var items = (await read('stores/' + currentStoreId + '/inventory/' + branch)) || {};
        var seen = {}, count = 0;
        Object.keys(items).forEach(function (k) { seen[String(items[k].name || items[k].productName || '').toLowerCase().trim()] = true; });
        names.forEach(function (name) {
            var n = String(name || '').toLowerCase().trim();
            if (n && !seen[n]) { seen[n] = true; count++; }
        });
        return count;
    }

    function newFromSupply() {
        var sel = el('supply-branch-select');
        return countMissing(sel ? sel.value : currentBranch,
            Array.prototype.map.call(document.querySelectorAll('#supply-items-container .supply-item-name'), function (i) { return i.value; }));
    }

    async function newFromTransfer(transferId) {
        var t = await read('stores/' + currentStoreId + '/transfers/' + transferId);
        if (!t || t.status !== 'In Transit') return 0;
        return countMissing(t.toBranch, (t.items || []).map(function (i) { return i.name; }));
    }

    // ---------- No downgrades ----------
    function isLower(c, pid) {
        var cur = c && c.billing && c.plans[c.billing.plan], p = c && c.plans[pid];
        if (!cur || !p) return false;
        var smaller = ['maxProducts', 'maxStaff', 'maxBranches'].some(function (k) {
            return (num(p[k]) || Infinity) < (num(cur[k]) || Infinity);
        });
        return num(p.monthlyFee) < num(cur.monthlyFee) || smaller;
    }
    var NO_DOWN = 'You cannot move to a lower plan. Please contact Wise Decision support.';

    function cleanRenewScreen() {
        var c = wdpCtx, sel = el('wdp-plan');
        if (!c) return;
        if (sel) {
            Array.prototype.slice.call(sel.options).forEach(function (o) { if (o.value && isLower(c, o.value)) o.remove(); });
            wdpRecalc();
        }
        var amt = el('wdp-amount');
        if (amt) amt.readOnly = num(amt.value) > 0;   // store cannot type a smaller amount
    }

    function after(name, fn) {
        var prev = window[name];
        if (typeof prev !== 'function') return;
        window[name] = function () { var r = prev.apply(this, arguments); fn(); return r; };
    }
    function blockLower(name, getPlanId) {
        var prev = window[name];
        if (typeof prev !== 'function') return;
        window[name] = function () {
            var pid = getPlanId.apply(null, arguments);
            if (pid && isLower(wdpCtx, pid)) { alert(NO_DOWN); return; }
            return prev.apply(this, arguments);
        };
    }
    function chosenPlan() { var s = el('wdp-plan'); return s ? s.value : ''; }

    function install() {
        guard('saveProduct', 'products', function () { var e = el('edit-product-id'); return e && e.value ? 0 : 1; });
        guard('saveSupply', 'products', newFromSupply);
        guard('confirmTransferReceipt', 'products', newFromTransfer);
        guard('addStaffMember', 'staff', function () { return 1; });
        guard('wdbpSave', 'products', function () {
            return Array.prototype.filter.call(document.querySelectorAll('#wdbp-rows .wdbp-name'), function (i) { return i.value.trim(); }).length;
        });

        after('wdpRenderRenew', cleanRenewScreen);
        after('wdcOpenPicker', function () {
            document.querySelectorAll('#wdp-modal button[data-up]').forEach(function (b) {
                if (isLower(wdpCtx, b.dataset.id)) b.parentElement.remove();
            });
        });
        blockLower('wdpSubmit', chosenPlan);
        blockLower('wdpSubmitManual', chosenPlan);
        blockLower('wdcSend', function (pid) { return pid; });
    }

    window.addEventListener('load', function () { setTimeout(install, 1500); });
})();
