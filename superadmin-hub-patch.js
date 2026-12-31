// ==================== WISE DECISION SUPER ADMIN HUB (v1) ====================
// Activity feed, error reports and support inbox. Load after superadmin-tools-patch.js.
// New database nodes: errorReports/<storeId> and supportMessages/<storeId>.
(function () {
    var errorsSent = 0, seenErrors = {};

    function db(path) { return firebase.database().ref(path); }
    function isStore() {
        return typeof currentStoreId !== 'undefined' && currentStoreId && currentStoreId !== 'SUPER_ADMIN' && currentStoreId !== '__demo__';
    }
    function isSuper() { return typeof currentUserRole !== 'undefined' && currentUserRole === 'SuperAdmin'; }
    function when(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(); }
    function nameOf(id) {
        var all = (window.wdsStores || []).concat(window.wdsBinned || []);
        var s = all.filter(function (x) { return x.id === id; })[0];
        return (s && s.name) || id;
    }
    function card(title, body) {
        return '<div style="border:1px solid #e2e8f0; border-radius:14px; padding:12px; margin-bottom:8px; font-size:13px;"><strong>' +
            wdtEsc(title) + '</strong>' + body + '</div>';
    }
    function small(text) { return '<div style="color:#64748b; font-size:12px;">' + wdtEsc(text) + '</div>'; }
    function fail(title, e) { wdtModal(title, '<div style="color:#b91c1c;">Could not load: ' + wdtEsc(e.message) + '</div>'); }

    // ---------- Error reports (sent from store devices) ----------
    function report(message, where) {
        message = String(message || '').slice(0, 300);
        if (!isStore() || !message || message === 'Script error.' || seenErrors[message] || errorsSent >= 5) return;
        seenErrors[message] = true;
        errorsSent++;
        try {
            db('errorReports/' + currentStoreId).push({
                message: message, where: String(where || '').slice(0, 200),
                device: navigator.userAgent.slice(0, 160), at: new Date().toISOString()
            }).catch(function () {});
        } catch (e) { /* reporting must never break the app */ }
    }
    window.addEventListener('error', function (e) { report(e.message, (e.filename || '') + ':' + (e.lineno || '')); });
    window.addEventListener('unhandledrejection', function (e) { report(e.reason && (e.reason.message || e.reason), 'background task'); });

    // ---------- Lists for Super Admin ----------
    async function flat(node) {
        var all = (await db(node).once('value')).val() || {}, out = [];
        Object.keys(all).forEach(function (sid) {
            Object.keys(all[sid] || {}).forEach(function (k) { out.push(Object.assign({ sid: sid, key: k }, all[sid][k])); });
        });
        return out.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    }

    async function openActivity() {
        wdtModal('🕒 Activity', 'Loading...');
        try {
            var billing = (await db('billing').once('value')).val() || {}, items = [];
            Object.keys(billing).forEach(function (sid) {
                var log = (billing[sid] || {}).log || {};
                Object.keys(log).forEach(function (k) { items.push({ sid: sid, at: log[k].at, text: log[k].text || log[k].type }); });
            });
            (window.wdsStores || []).forEach(function (s) { if (s.createdAt) items.push({ sid: s.id, at: s.createdAt, text: 'New store registered' }); });
            items.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
            wdtModal('🕒 Activity', items.slice(0, 60).map(function (i) {
                return card(nameOf(i.sid), '<div>' + wdtEsc(i.text) + '</div>' + small(when(i.at)));
            }).join('') || 'Nothing yet.');
        } catch (e) { fail('🕒 Activity', e); }
    }

    async function openList(node, title, empty) {
        wdtModal(title, 'Loading...');
        try {
            var items = (await flat(node)).slice(0, 60);
            wdtModal(title, items.map(function (i) {
                return card(nameOf(i.sid), '<div style="white-space:pre-wrap;">' + wdtEsc(i.message) + '</div>' +
                    small([i.by, i.where, i.device, when(i.at)].filter(Boolean).join(' · ')) +
                    '<button class="wdh-done" data-path="' + wdtEsc(node + '/' + i.sid + '/' + i.key) + '" style="margin-top:6px; min-height:40px; padding:0 14px; border:0; border-radius:10px; background:#c9f7de; font-weight:700;">✔ Done (remove)</button>');
            }).join('') || empty);
            document.querySelectorAll('#wdt-modal .wdh-done').forEach(function (b) {
                b.onclick = function () {
                    db(b.dataset.path).remove().then(function () { openList(node, title, empty); }, function (e) { alert('Failed: ' + e.message); });
                };
            });
        } catch (e) { fail(title, e); }
    }

    // ---------- Store side: report a problem ----------
    async function askForHelp() {
        var text = (prompt('Tell Wise Decision what is wrong:') || '').trim();
        if (!text) return;
        try {
            await db('supportMessages/' + currentStoreId).push({ message: text.slice(0, 1000), by: currentUserRole || '', at: new Date().toISOString() });
            alert('✅ Sent. We will get back to you.');
        } catch (e) { alert('Could not send: ' + e.message); }
    }

    function add(parent, id, label, fn, before) {
        if (!parent || document.getElementById(id)) return;
        var b = document.createElement('button');
        b.id = id;
        b.type = 'button';
        b.className = 'menu-btn';
        b.textContent = label;
        b.onclick = fn;
        parent.insertBefore(b, before || null);
    }

    setInterval(function () {
        if (isSuper()) {
            var bar = document.getElementById('wds-extra-toolbar');
            add(bar, 'wdh-activity', '🕒 Activity', openActivity);
            add(bar, 'wdh-errors', '🐞 Errors', function () { openList('errorReports', '🐞 Error reports', 'No errors reported.'); });
            add(bar, 'wdh-support', '💬 Support', function () { openList('supportMessages', '💬 Support inbox', 'No messages.'); });
        } else if (isStore()) {
            var out = document.querySelector('#dashboard-main-wrapper .sidebar .btn-logout');
            if (out) add(out.parentNode, 'wdh-help', '💬 Report a problem', askForHelp, out);
        }
    }, 1500);
})();
