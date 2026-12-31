// ==================== WISE DECISION PLAN FEATURE SWITCHES (v3) ====================
// Load LAST. Saves choices in billingSettings/planFeatures/<planId>. Stores with no plan keep everything.
(function () {
    // Keys starting x_ are buttons inside a screen, hidden with the selector in INSIDE
    var INSIDE = {
        x_held: '[onclick*="openHeldCartsModal"],[onclick*="holdCurrentCart"]',
        x_wholesale: '#btn-type-wholesale',
        x_pieces: '#btn-unit-piece',
        x_refunds: '[onclick*="openRefundModal"]',
        x_credit: '#split-credit-container',
        x_pdf: '[onclick*="ReceiptPDF"]'
    };
    var custom = [];
    var FEATURES = [
        ['m_businesshealth', 'Business Health'], ['m_payroll', 'Payroll'], ['m_switchbusiness', 'Switch business'], ['m_addanotherbusiness', 'Add another business'], ['m_staffboard', 'Staff Board'], ['m_customerorders', 'Customer Orders'], ['m_dailysummary', 'Daily Summary'], ['m_calculator', 'Calculator'], ['m_reprintlastreceipt', 'Reprint last receipt'], ['m_findareceipt', 'Find a receipt'], ['m_categories', 'Categories'], ['m_appearance', 'Appearance'], ['m_exportstockcsv', 'Export stock (CSV)'], ['m_exportsalescsv', 'Export sales (CSV)'], 
        ['main-dashboard-view', '📊 Dashboard'], ['pos-view', '🛒 POS Sales'], ['inventory-view', '📦 Inventory'],
        ['accountant-view', '💳 Accountant Dashboard'], ['settings-view', '⚙ Business Settings'],
        ['x_held', '⏸ Held Carts'], ['x_wholesale', '🏷 Wholesale price'], ['x_pieces', '🔹 Sell by piece'],
        ['x_refunds', '↩ Refunds'], ['x_credit', '🧾 Credit sales'], ['x_pdf', '📥 Receipt PDF'],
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
    function clean(t) { return String(t).replace(/[^A-Za-z() ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase(); }

    // Hides menu buttons and More-screen rows whose title is a switched-off feature
    function hideRows() {
        var names = {};
        FEATURES.forEach(function (f) { if (off[f[0]] && !INSIDE[f[0]]) names[clean(f[1])] = true; });
        var hidden = [];
        if (Object.keys(names).length) {
            document.querySelectorAll('button, button *, div, span, b, strong').forEach(function (el) {
                if (el.tagName !== 'BUTTON' && el.childElementCount) return;
                if (!names[clean(el.textContent)] || el.closest('#wdt-modal')) return;
                var row = el.closest('button, [role="button"], [onclick], a');
                if (!row) {
                    row = el.parentElement;
                    for (var i = 0; row && i < 3 && row.textContent.indexOf('›') === -1; i++) row = row.parentElement;
                    if (row && row.textContent.indexOf('›') === -1) row = null;
                }
                if (row && row.textContent.length < 120) hidden.push(row);
            });
        }
        document.querySelectorAll('[data-wdpfrow]').forEach(function (r) {
            if (hidden.indexOf(r) === -1) { r.style.removeProperty('display'); r.removeAttribute('data-wdpfrow'); }
        });
        hidden.forEach(function (r) { r.style.setProperty('display', 'none', 'important'); r.setAttribute('data-wdpfrow', '1'); });
    }

    function paint() {
        var style = document.getElementById('wdpf-style');
        if (!style) {
            style = document.createElement('style');
            style.id = 'wdpf-style';
            document.head.appendChild(style);
        }
        var css = Object.keys(off).map(function (v) {
            if (INSIDE[v]) return INSIDE[v] + '{display:none!important}';
            return '#dashboard-main-wrapper [onclick*="\'' + v + '\'"]{display:none!important}';
        }).join('');
        hideRows();
        // Buttons you named yourself, matched by the words on them
        document.querySelectorAll('#dashboard-main-wrapper button').forEach(function (b) {
            var words = b.textContent.toLowerCase();
            var hide = custom.some(function (n) { return words.indexOf(n.toLowerCase()) !== -1; }) && !/logout|subscription/.test(words);
            if (hide) { b.style.setProperty('display', 'none', 'important'); b.dataset.wdpf = '1'; }
            else if (b.dataset.wdpf) { b.style.removeProperty('display'); delete b.dataset.wdpf; }
        });
        if (style.textContent !== css) style.textContent = css;
    }

    async function load() {
        var id = storeId();
        if (!id) { off = {}; custom = []; loadedFor = null; paint(); return; }
        paint();
        if (id === loadedFor && Date.now() - loadedAt < 60000) return;
        if (id !== loadedFor) {
            custom = [];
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
            custom = set.custom || [];
            try { localStorage.setItem('wdpf_' + id, JSON.stringify(off)); } catch (e) {}
            paint();
        } catch (e) { /* offline: keep the remembered choices */ }
    }

    // Hide rows as soon as the More screen opens
    var waiting = false;
    new MutationObserver(function () {
        if (waiting) return;
        waiting = true;
        setTimeout(function () { waiting = false; if (storeId()) paint(); }, 100);
    }).observe(document.body, { childList: true, subtree: true });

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
            '<div style="margin-top:12px; font-weight:700;">Hide other buttons</div>' +
            '<input id="wdpf-custom" type="text" placeholder="Words on the button, separated by commas" value="' + wdtEsc((set.custom || []).join(', ')) + '" style="width:100%; min-height:44px; box-sizing:border-box;">' +
            '<button id="wdpf-save" class="menu-btn btn-action-primary" style="margin-top:12px; justify-content:center;">Save</button>');
        document.getElementById('wdpf-plan').onchange = function () { draw(this.value); };
        document.getElementById('wdpf-save').onclick = async function () {
            var next = {};
            next.custom = document.getElementById('wdpf-custom').value.split(',').map(function (t) { return t.trim(); }).filter(function (t) { return t.length > 2; });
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
