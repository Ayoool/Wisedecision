// ==================== WISE DECISION PLAN FEATURE SWITCHES (v1) ====================
// Load LAST. Saves choices in billingSettings/planFeatures/<planId>. Stores with no plan keep everything.
(function () {
    var FEATURES = [
        ['reports-view', '📈 Reports'], ['expenses-view', '💸 Expenses'], ['staff-view', '👥 Staff'],
        ['customers-view', '📇 Customers'], ['suppliers-view', '🚚 Suppliers'], ['transfers-view', '🔄 Stock Transfers'],
        ['branches-view', '🏢 Branches'], ['stock-alerts-view', '⚠️ Stock Alerts']
    ];
    var off = {}, loadedFor = null, loadedAt = 0, plans = {}, saved = {};

    function db(path) { return firebase.database().ref(path); }
    function read(path) { return db(path).once('value').then(function (s) { return s.val(); }); }
    function storeId() {
        var id = typeof currentStoreId !== 'undefined' ? currentStoreId : null;
        return id && id !== 'SUPER_ADMIN' && id !== '__demo__' ? id : null;
    }

    // ---------- Store side ----------
    function paint() {
        var style = document.getElementById('wdpf-style');
        if (!style) {
            style = document.createElement('style');
            style.id = 'wdpf-style';
            document.head.appendChild(style);
        }
        var css = Object.keys(off).map(function (v) {
            return '#dashboard-main-wrapper [onclick*="\'' + v + '\'"]{display:none!important}';
        }).join('');
        if (style.textContent !== css) style.textContent = css;
    }

    async function load() {
        var id = storeId();
        if (!id) { off = {}; loadedFor = null; paint(); return; }
        if (id === loadedFor && Date.now() - loadedAt < 60000) return;
        if (id !== loadedFor) {
            try { off = JSON.parse(localStorage.getItem('wdpf_' + id) || '{}'); } catch (e) { off = {}; }
            paint();
        }
        loadedFor = id;
        loadedAt = Date.now();
        try {
            var planId = await read('stores/' + id + '/planLimits/planId');
            var set = planId ? (await read('billingSettings/planFeatures/' + planId)) || {} : {};
            if (id !== storeId()) return;
            off = {};
            FEATURES.forEach(function (f) { if (set[f[0]] === false) off[f[0]] = true; });
            try { localStorage.setItem('wdpf_' + id, JSON.stringify(off)); } catch (e) {}
            paint();
        } catch (e) { /* offline: keep the remembered choices */ }
    }

    var open = window.switchView;
    if (typeof open === 'function') {
        window.switchView = function (view) {
            if (storeId() && off[view]) { alert('This feature is not in your plan. Please upgrade to use it.'); return; }
            return open.apply(this, arguments);
        };
    }

    // ---------- Super Admin side ----------
    function draw(planId) {
        var set = saved[planId] || {};
        var picker = Object.keys(plans).map(function (p) {
            return '<option value="' + wdtEsc(p) + '"' + (p === planId ? ' selected' : '') + '>' + wdtEsc(plans[p].name) + '</option>';
        }).join('');
        wdtModal('🎛 Plan features',
            '<select id="wdpf-plan" style="width:100%; min-height:44px; margin-bottom:10px;">' + picker + '</select>' +
            FEATURES.map(function (f) {
                return '<label style="display:flex; justify-content:space-between; align-items:center; min-height:46px; border-bottom:1px solid #edf2f9;">' +
                    '<span>' + f[1] + '</span><input type="checkbox" data-f="' + f[0] + '" style="width:22px; height:22px;"' + (set[f[0]] === false ? '' : ' checked') + '></label>';
            }).join('') +
            '<button id="wdpf-save" class="menu-btn btn-action-primary" style="margin-top:12px; justify-content:center;">Save</button>');
        document.getElementById('wdpf-plan').onchange = function () { draw(this.value); };
        document.getElementById('wdpf-save').onclick = async function () {
            var next = {};
            document.querySelectorAll('#wdt-modal [data-f]').forEach(function (c) { next[c.dataset.f] = c.checked; });
            try {
                await db('billingSettings/planFeatures/' + planId).set(next);
                saved[planId] = next;
                alert('✅ Saved for ' + plans[planId].name + '.');
            } catch (e) { alert('Could not save: ' + e.message); }
        };
    }

    async function openScreen() {
        try {
            plans = (await read('billingSettings/plans')) || {};
            saved = (await read('billingSettings/planFeatures')) || {};
            var first = Object.keys(plans)[0];
            if (!first) { alert('Create a plan first (📋 Plans).'); return; }
            draw(first);
        } catch (e) { alert('Could not load: ' + e.message); }
    }

    setInterval(function () {
        load();
        var bar = document.getElementById('wds-extra-toolbar');
        if (!bar || currentUserRole !== 'SuperAdmin' || document.getElementById('wdpf-btn')) return;
        var b = document.createElement('button');
        b.id = 'wdpf-btn';
        b.type = 'button';
        b.className = 'menu-btn';
        b.textContent = '🎛 Features';
        b.onclick = openScreen;
        bar.appendChild(b);
    }, 1500);
})();
