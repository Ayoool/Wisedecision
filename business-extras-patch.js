// ==================== BUSINESS EXTRAS (v1): extra phone numbers + opening hours, VAT & charges ====================
// Load AFTER settings-modern-patch.js, with defer.
// ==================== EXTRA PHONE NUMBERS (v1) ====================
// Load AFTER settings-modern-patch.js, with defer.
console.log("extra-phones-patch.js v1 loaded");
(function () {
    var cache = '', cacheSid = null, lastRead = 0;
    function $(id) { return document.getElementById(id); }
    function sid() { try { return currentStoreId && currentStoreId !== 'SUPER_ADMIN' ? currentStoreId : null; } catch (e) { return null; } }
    function ref(s) { return firebase.database().ref('stores/' + s + '/profile/extraPhones'); }
    function key(s) { return 'wdxp_' + s; }

    function load(s) {
        if (cacheSid !== s) { cacheSid = s; lastRead = 0; cache = localStorage.getItem(key(s)) || ''; }
        if (Date.now() - lastRead < 60000) return;
        lastRead = Date.now();
        ref(s).once('value').then(function (snap) {
            if (cacheSid !== s) return;
            cache = snap.val() || '';
            localStorage.setItem(key(s), cache);
        }).catch(function () {});
    }

    function save() {
        var s = sid(), box = $('wdsm-xp'), msg = $('wdsm-xp-msg');
        if (!s) return;
        var list = box.value.split(/[,;\n]+/).map(function (x) { return x.trim(); }).filter(Boolean);
        if (list.some(function (x) { return x.replace(/\D/g, '').length < 10; })) {
            msg.style.color = '#dc2626'; msg.textContent = 'One of the numbers is too short.'; return;
        }
        cache = list.join(', '); box.value = cache;
        localStorage.setItem(key(s), cache);
        msg.style.color = '#b45309'; msg.textContent = 'Saving...';
        ref(s).set(cache || null)
            .then(function () { msg.style.color = '#16a34a'; msg.textContent = '✅ Saved'; })
            .catch(function () { msg.textContent = '⚠ Saved on this device only (cloud refused it)'; });
    }

    function addField() {
        var card = $('wdsm-basic-card');
        if (!card || $('wdsm-xp')) return;
        var d = document.createElement('div');
        d.innerHTML = '<label class="wdsm-label">Other phone numbers (shown on receipts)</label>' +
            '<input class="wdsm-input" id="wdsm-xp" type="text" inputmode="tel" placeholder="e.g. 08031234567, 09021234567">' +
            '<button class="wdsm-btn" id="wdsm-xp-save" type="button">Save other numbers</button>' +
            '<div id="wdsm-xp-msg" style="margin-top:8px;font:600 13px system-ui,sans-serif;"></div>';
        var addr = $('wdsm-ba');
        card.insertBefore(d, addr ? addr.previousElementSibling : null);
        $('wdsm-xp').value = cache;
        $('wdsm-xp-save').onclick = save;
    }

    function receipts() {
        var show = typeof window.wdPref !== 'function' || window.wdPref('showPhone');
        document.querySelectorAll('[id$="store-phone"]').forEach(function (el) {
            if (!el.closest('[id*="receipt"]')) return;
            var line = el.nextElementSibling;
            if (!line || !line.classList.contains('wdxp-line')) line = null;
            if (!cache || !show) { if (line) line.remove(); return; }
            if (!line) { line = document.createElement('div'); line.className = 'wdxp-line'; el.after(line); }
            var text = 'Other lines: ' + cache;
            if (line.textContent !== text) line.textContent = text;
        });
    }

    setInterval(function () {
        var s = sid();
        if (!s) return;
        load(s); addField(); receipts();
    }, 1000);
})();

;
// ==================== OPENING HOURS + VAT & CHARGES (v1) ====================
// Load AFTER settings-modern-patch.js, with defer.
// VAT and charges are treated as INCLUDED in your prices: the sale total does not change.
console.log("hours-vat-patch.js v1 loaded");
(function () {
    var DEF = { open: '', close: '', vat: 0, charge: 0 };
    var data = Object.assign({}, DEF), cacheSid = null, lastRead = 0;
    function $(id) { return document.getElementById(id); }
    function sid() { try { return currentStoreId && currentStoreId !== 'SUPER_ADMIN' ? currentStoreId : null; } catch (e) { return null; } }
    function ref(s) { return firebase.database().ref('stores/' + s + '/profile/business'); }
    function key(s) { return 'wdhv_' + s; }

    function load(s) {
        if (cacheSid !== s) {
            cacheSid = s; lastRead = 0;
            var saved = {};
            try { saved = JSON.parse(localStorage.getItem(key(s)) || '{}'); } catch (e) {}
            data = Object.assign({}, DEF, saved);
        }
        if (Date.now() - lastRead < 60000) return;
        lastRead = Date.now();
        ref(s).once('value').then(function (snap) {
            if (cacheSid !== s || !snap.val()) return;
            data = Object.assign({}, DEF, snap.val());
            localStorage.setItem(key(s), JSON.stringify(data));
            fill();
        }).catch(function () {});
    }

    function fill() {
        ['open', 'close', 'vat', 'charge'].forEach(function (k) {
            var el = $('wdsm-hv-' + k);
            if (el && document.activeElement !== el) el.value = data[k];
        });
    }

    function save() {
        var s = sid(), msg = $('wdsm-hv-msg');
        if (!s) return;
        var vat = Number($('wdsm-hv-vat').value || 0), charge = Number($('wdsm-hv-charge').value || 0);
        if (!(vat >= 0 && vat <= 100 && charge >= 0 && charge <= 100)) {
            msg.style.color = '#dc2626'; msg.textContent = 'Percentages must be from 0 to 100.'; return;
        }
        data = { open: $('wdsm-hv-open').value, close: $('wdsm-hv-close').value, vat: vat, charge: charge };
        localStorage.setItem(key(s), JSON.stringify(data));
        msg.style.color = '#b45309'; msg.textContent = 'Saving...';
        ref(s).set(data)
            .then(function () { msg.style.color = '#16a34a'; msg.textContent = '✅ Saved'; })
            .catch(function () { msg.textContent = '⚠ Saved on this device only (cloud refused it)'; });
    }

    function addCard() {
        var after = $('wdsm-low-card');
        if (!after || $('wdsm-hv-card')) return;
        var c = document.createElement('div');
        c.id = 'wdsm-hv-card';
        c.setAttribute('data-wdsm-tab', 'business');
        c.innerHTML =
            '<h3 class="wdsm-title">🕘 Opening Hours</h3>' +
            '<div class="wdsm-row"><div><label class="wdsm-label">Opening time</label><input class="wdsm-input" id="wdsm-hv-open" type="time"></div>' +
            '<div><label class="wdsm-label">Closing time</label><input class="wdsm-input" id="wdsm-hv-close" type="time"></div></div>' +
            '<h3 class="wdsm-title" style="margin-top:22px;">🧮 VAT & Charges</h3><p class="wdsm-sub">Already included in your prices. Shown on receipts.</p>' +
            '<div class="wdsm-row"><div><label class="wdsm-label">VAT (%)</label><input class="wdsm-input" id="wdsm-hv-vat" type="number" min="0" max="100" step="0.1"></div>' +
            '<div><label class="wdsm-label">Service charge (%)</label><input class="wdsm-input" id="wdsm-hv-charge" type="number" min="0" max="100" step="0.1"></div></div>' +
            '<button class="wdsm-btn" id="wdsm-hv-save" type="button">Save hours, VAT & charges</button>' +
            '<div id="wdsm-hv-msg" style="margin-top:8px;font:600 13px system-ui,sans-serif;"></div>';
        after.after(c);
        fill();
        $('wdsm-hv-save').onclick = save;
    }

    // The sale total printed on a receipt, or null if it cannot be identified.
    function totalOf(box) {
        var els = box.querySelectorAll('[id*="total"]');
        for (var i = 0; i < els.length; i++) {
            if (/sub/i.test(els[i].id)) continue;
            var m = (els[i].textContent || '').replace(/,/g, '').match(/\d+(\.\d+)?/);
            if (m) return Number(m[0]);
        }
        return null;
    }

    function receipts() {
        document.querySelectorAll('#printable-receipt-box').forEach(function (box) {
            var total = totalOf(box);
            var all = 100 + Number(data.vat) + Number(data.charge);
            function row(name, rate) {
                var amt = Number(rate) === 0 ? 0 : (total === null ? null : total * rate / all);
                return name + ' (' + rate + '%, included)' + (amt === null ? '' : ': ₦' + amt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
            }
            var text = row('VAT', data.vat) + '\n' + row('Service charge', data.charge);
            var line = box.querySelector('.wdhv-line');
            if (!line) {
                line = document.createElement('div');
                line.className = 'wdhv-line';
                line.style.cssText = 'font-size:11px;white-space:pre-line;text-align:center;margin-top:8px;padding-top:6px;border-top:1px dashed #ccc;color:#000;';
                box.insertBefore(line, box.querySelector('.wdsm-r-foot'));
            }
            if (line.textContent !== text) line.textContent = text;
        });
    }

    setInterval(function () {
        var s = sid();
        if (!s) return;
        load(s); addCard(); receipts();
    }, 700);
})();
