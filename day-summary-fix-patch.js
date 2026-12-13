// ==================== DAY SUMMARY FIX PATCH (v1) ====================
// Load AFTER features-patch.js (with defer). Fixes the Day Summary missing sales:
//   * no longer relies on a Firebase date-range query (it dropped any sale whose date was not an ISO string)
//   * reads the last 2000 records and filters by day here, understanding ISO, timestamps and "13/12/2026, 10:30 am"
//   * total falls back to total / grandTotal / netTotal / amount / sum of items when totalAmount is missing
//   * warns on screen if some records have no readable date
console.log("Wise Decision day-summary-fix-patch.js — v1 loaded");

function wdfToDate(v) {
    if (v == null || v === '') return null;
    var d;
    if (typeof v === 'number') { if (v < 1e11) v = v * 1000; d = new Date(v); return isNaN(d.getTime()) ? null : d; }
    if (typeof v === 'object') return wdfToDate(v.timestamp != null ? v.timestamp : (v.seconds != null ? v.seconds * 1000 : null));
    var s = String(v).trim();
    if (/^\d{10,13}$/.test(s)) return wdfToDate(Number(s));
    var m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?)?/i);
    if (m) {
        var a = +m[1], b = +m[2], yr = +m[3], day = a, mon = b;
        if (yr < 100) yr += 2000;
        if (b > 12 && a <= 12) { mon = a; day = b; }
        var h = +m[4] || 0;
        if (m[7]) { var ap = m[7].toLowerCase().charAt(0); if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0; }
        d = new Date(yr, mon - 1, day, h, +(m[5] || 0), +(m[6] || 0));
        if (!isNaN(d.getTime())) return d;
    }
    d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
}

// replaces the strict version in features-patch.js
function wdfInRange(v, startMs, endMs) {
    var d = wdfToDate(v);
    if (!d) return false;
    var t = d.getTime();
    return t >= startMs && t <= endMs;
}

function wdfNormRecord(x, isSale) {
    var o = Object.assign({}, x);
    var raw = x.date != null ? x.date : (x.timestamp != null ? x.timestamp : (x.createdAt != null ? x.createdAt : (x.soldAt != null ? x.soldAt : x.time)));
    var d = wdfToDate(raw);
    o.date = d ? d.toISOString() : '';
    if (isSale && !(wdfNum(o.totalAmount) > 0)) {
        var alt = ['total', 'grandTotal', 'netTotal', 'amount'];
        var v = 0;
        for (var i = 0; i < alt.length && !(v > 0); i++) v = wdfNum(x[alt[i]]);
        if (!(v > 0)) {
            var items = x.items; if (items && !Array.isArray(items)) items = Object.keys(items).map(function (k) { return items[k]; });
            (items || []).forEach(function (it) { if (it && it.id !== '__delivery__') v += wdfNum(it.total) || (wdfNum(it.price) * wdfNum(it.qty)); });
        }
        o.totalAmount = v;
    }
    return o;
}

async function wdfLoadDaySummary() {
    var dateEl = document.getElementById('wdf-sum-date');
    var branchEl = document.getElementById('wdf-sum-branch');
    var content = document.getElementById('wdf-sum-content');
    if (!content) return;

    wdfSumCtx = { date: (dateEl && dateEl.value) || wdfTodayStr(), branch: (branchEl && branchEl.value) || 'all' };
    content.innerHTML = '<div style="text-align:center; color:var(--text-muted); padding:20px;">Loading...</div>';
    wdfSummary = null;

    try {
        var b = wdfDayBounds(wdfSumCtx.date), startMs = b.startMs, endMs = b.endMs;
        var root = firebase.database().ref('stores/' + currentStoreId);
        var q = function (node) { return root.child(node).limitToLast(2000).once('value'); };
        var snaps = await wdfWithTimeout(Promise.all([q('transactions'), q('expenses'), q('refunds')]), 15000);

        var skipped = 0;
        var toList = function (snap, isSale) {
            var a = [];
            snap.forEach(function (c) {
                var v = c.val(); if (!v) return;
                var n = wdfNormRecord(v, isSale);
                if (!n.date) { skipped++; return; }
                a.push(n);
            });
            return a;
        };
        var txs = toList(snaps[0], true).filter(function (t) { return !/refund|void|cancel/i.test(String(t.status || '')) || wdfNum(t.refundedAmount) > 0; });

        wdfSummary = wdfComputeDaySummary({
            startMs: startMs, endMs: endMs, branchId: wdfSumCtx.branch,
            transactions: txs, expenses: toList(snaps[1], false), refunds: toList(snaps[2], false),
            customers: typeof customersCache !== 'undefined' ? customersCache : null
        });

        var warn = skipped ? '<div style="margin-top:10px; font-size:12px; color:#b45309; background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:8px 10px;">⚠️ ' + skipped + ' record' + (skipped === 1 ? ' has' : 's have') + ' no readable date and ' + (skipped === 1 ? 'was' : 'were') + ' not counted.</div>' : '';

        content.innerHTML =
            '<div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px;">' + wdfSummaryHtml(wdfSummary, null) + '</div>' + warn +
            '<div style="margin-top:12px; background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:10px;">' +
            '<label style="display:block; font-size:12px; font-weight:bold; color:#92400e; margin-bottom:4px;">💵 Cash counted in the drawer (₦)</label>' +
            '<input type="number" id="wdf-cash-counted" placeholder="Type the cash you counted" oninput="wdfUpdateCashDiff()" style="width:100%; padding:9px; border:1px solid #fcd34d; border-radius:6px; box-sizing:border-box;">' +
            '<div id="wdf-cash-diff" style="margin-top:6px; font-size:13px;"></div>' +
            '<div style="font-size:10px; color:#92400e; margin-top:4px;">Expenses are treated as paid from cash. Debt payments are included only in the "All Branches" view.</div></div>';
    } catch (e) {
        content.innerHTML = '<div style="color:#b91c1c; padding:12px;">Could not load the summary: ' + wdfEsc(e.message) + '</div>';
    }
}
