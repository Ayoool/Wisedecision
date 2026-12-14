// ==================== SUPPLIES HISTORY FIX PATCH (v1) ====================
// Load LAST (after script.js and every other patch, e.g. perf-patch.js), with defer.
// Replaces loadSuppliesHistory so the Purchase Order History lists ALL supply records (newest first),
// not just the latest one.
console.log("Wise Decision supplies-history-fix-patch.js — v1 loaded");

window.loadSuppliesHistory = function () {
    if (typeof currentStoreId === 'undefined' || !currentStoreId) return;

    firebase.database().ref('stores/' + currentStoreId + '/supplies').limitToLast(1000).once('value').then(function (snapshot) {
        var tbody = document.getElementById('supplies-history-body');
        if (!tbody) return;

        var rows = [];
        snapshot.forEach(function (child) {
            var v = child.val();
            if (!v) return;
            if (!v.supplyId) v.supplyId = child.key;
            rows.push(v);
        });
        rows.sort(function (a, b) {
            var ta = new Date(a.date || 0).getTime() || 0, tb = new Date(b.date || 0).getTime() || 0;
            return tb - ta;
        });

        var html = rows.map(function (s) {
            var itemCount = Array.isArray(s.items) ? s.items.length : (s.items ? Object.keys(s.items).length : 0);
            var safeId = escapeJsAttr(s.supplyId || '');
            var d = s.date ? new Date(s.date) : null;
            return '<tr>' +
                '<td><strong>' + escapeHtml(s.supplyId || '') + '</strong></td>' +
                '<td>' + (d && !isNaN(d.getTime()) ? d.toLocaleString() : 'N/A') + '</td>' +
                '<td>' + (escapeHtml(s.supplierName) || 'N/A') + '</td>' +
                '<td>' + escapeHtml(branchNameOf(s.branchId)) + '</td>' +
                '<td>' + itemCount + ' item' + (itemCount === 1 ? '' : 's') + '</td>' +
                '<td>₦' + (Number(s.totalCost) || 0).toLocaleString() + '</td>' +
                '<td>' + (escapeHtml(s.recordedBy) || '') + '</td>' +
                '<td><button class="menu-btn btn-dash" style="padding: 4px 10px; font-size:11px; width:auto; display:inline-block;" onclick="viewSupplyDetails(\'' + safeId + '\')">View</button></td>' +
                '</tr>';
        });

        tbody.innerHTML = rows.length === 0
            ? '<tr><td colspan="8" style="text-align:center; color:var(--text-muted); padding:20px;">No supply records yet. Click "+ Record New Supply" to log stock received from a supplier.</td></tr>'
            : html.join('');

        var note = document.getElementById('supplies-history-count-note');
        if (!note && tbody.parentElement) {
            note = document.createElement('div');
            note.id = 'supplies-history-count-note';
            note.style.cssText = 'font-size:12px; color:#64748b; margin:6px 2px;';
            tbody.parentElement.parentElement.insertBefore(note, tbody.parentElement);
        }
        if (note) note.textContent = rows.length + ' supply record' + (rows.length === 1 ? '' : 's') + ' (newest first)';
    }).catch(function (err) {
        console.error('loadSuppliesHistory error:', err);
        var tbody = document.getElementById('supplies-history-body');
        if (tbody) tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:#991b1b; padding:20px;">Could not load supply history: ' + escapeHtml(err.message) + '</td></tr>';
    });
};
