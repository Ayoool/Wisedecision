// ==================== WISE DECISION POS + STAFF PATCH (v1) ====================
// Load LAST, with defer.
// 1) "+ New customer" on the POS   2) full staff details   3) same item = one cart line
(function () {
    'use strict';

    var STAFF_FIELDS = [
        // key, label, type, required
        ['phone', 'Phone number', 'tel', true],
        ['gender', 'Gender', 'select:Female,Male', true],
        ['dob', 'Date of birth', 'date', false],
        ['address', 'Home address', 'text', true],
        ['startDate', 'Start date', 'date', false],
        ['kinName', 'Next of kin name', 'text', true],
        ['kinPhone', 'Next of kin phone', 'tel', true],
        ['kinRelation', 'Relationship to next of kin', 'text', false]
    ];
    var INPUT = 'width:100%; box-sizing:border-box; padding:10px; border:1px solid #cbd5e1; border-radius:8px;';

    function esc(s) { return escapeHtml(s); }
    function ws() { return document.getElementById('workspace-content'); }
    function validPhone(p) { var n = String(p).replace(/\D/g, '').length; return n >= 10 && n <= 15; }

    function fieldsHtml(prefix, data) {
        return '<div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:10px; margin-bottom:10px;">' +
            STAFF_FIELDS.map(function (f) {
                var id = prefix + f[0], val = esc((data && data[f[0]]) || '');
                var control;
                if (f[2].indexOf('select:') === 0) {
                    control = '<select id="' + id + '" style="' + INPUT + '"><option value="">Choose</option>' +
                        f[2].slice(7).split(',').map(function (o) {
                            return '<option' + (val === o ? ' selected' : '') + '>' + o + '</option>';
                        }).join('') + '</select>';
                } else {
                    control = '<input id="' + id + '" type="' + f[2] + '" value="' + val + '" style="' + INPUT + '">';
                }
                return '<div class="form-group"><label>' + f[1] + (f[3] ? ' *' : '') + '</label>' + control + '</div>';
            }).join('') + '</div>';
    }

    // Returns the values, or null (after telling the user what is wrong)
    function readFields(prefix) {
        var out = {};
        for (var i = 0; i < STAFF_FIELDS.length; i++) {
            var f = STAFF_FIELDS[i], el = document.getElementById(prefix + f[0]);
            var v = el ? el.value.trim() : '';
            if (f[3] && !v) { alert('Please fill in: ' + f[1]); if (el) el.focus(); return null; }
            if (f[2] === 'tel' && v && !validPhone(v)) { alert(f[1] + ' does not look like a valid number.'); el.focus(); return null; }
            out[f[0]] = v;
        }
        return out;
    }

    function openModal(title, body, saveText, onSave) {
        var m = document.createElement('div');
        m.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.65); display:flex; justify-content:center; align-items:center; z-index:1500; padding:16px; box-sizing:border-box;';
        m.innerHTML = '<div style="background:#fff; color:#0f172a; border-radius:14px; width:100%; max-width:480px; max-height:92vh; overflow-y:auto; padding:20px;">' +
            '<h3 style="margin-top:0;">' + esc(title) + '</h3>' + body +
            '<div style="display:flex; gap:10px;">' +
            '<button class="menu-btn btn-action-primary" data-save style="margin:0; justify-content:center;">' + saveText + '</button>' +
            '<button class="menu-btn btn-logout" data-close style="margin:0;">Cancel</button></div></div>';
        document.body.appendChild(m);
        m.querySelector('[data-close]').onclick = function () { m.remove(); };
        m.querySelector('[data-save]').onclick = function () { onSave(m); };
        return m;
    }

    // ---------- 1. Quick add customer ----------
    function quickCustomer() {
        var typed = (document.getElementById('pos-customer-search') || {}).value || '';
        var isPhone = /^[\d+\s-]+$/.test(typed);
        function row(id, label, type, val) {
            return '<div class="form-group"><label>' + label + '</label><input id="' + id + '" type="' + type + '" value="' + esc(val) + '" style="' + INPUT + '"></div>';
        }
        openModal('New customer',
            row('wdq-name', 'Full name *', 'text', isPhone ? '' : typed) +
            row('wdq-phone', 'Phone number *', 'tel', isPhone ? typed : '') +
            row('wdq-address', 'Address', 'text', ''),
            'Save and select',
            function (m) {
                var name = document.getElementById('wdq-name').value.trim();
                var phone = document.getElementById('wdq-phone').value.trim();
                var address = document.getElementById('wdq-address').value.trim();
                if (!name || !validPhone(phone)) { alert('Enter the customer\'s name and a valid phone number.'); return; }

                var existing = Object.keys(customersCache).find(function (id) {
                    return String(customersCache[id].phone || '').replace(/\D/g, '') === phone.replace(/\D/g, '');
                });
                if (existing) {
                    alert(customersCache[existing].name + ' already has this phone number. Selecting that customer.');
                    m.remove(); selectPosCustomer(existing); return;
                }
                var ref = firebase.database().ref('stores/' + currentStoreId + '/customers').push();
                var data = { name: name, phone: phone, email: '', address: address, creditLimit: 0,
                             balance: 0, totalSpent: 0, visitCount: 0, createdAt: new Date().toISOString() };
                ref.set(data).catch(function (e) { alert('Could not save customer: ' + e.message); });
                customersCache[ref.key] = data;   // usable at once, even offline
                m.remove();
                selectPosCustomer(ref.key);
            });
    }

    // ---------- 2. Staff details ----------
    function showStaff(id) {
        var ref = firebase.database().ref('stores/' + currentStoreId + '/staff/' + id);
        ref.once('value').then(function (snap) {
            var s = snap.val();
            if (!s) return;
            var head = '<p style="font-size:13px;">' + esc(s.email || 'No email') + ' · ' + esc(s.role) + '</p>';
            openModal(s.name || 'Staff', head + fieldsHtml('wde-', s), 'Save details', function (m) {
                if (currentUserRole !== 'Admin') { alert('Only the Admin can edit staff details.'); return; }
                var values = readFields('wde-');
                if (!values) return;
                ref.update(values).then(function () { m.remove(); })
                    .catch(function (e) { alert('Could not save: ' + e.message); });
            });
        });
    }

    // After the normal "Add Staff" creates the record, attach the extra details to it
    function attachWhenCreated(email, details, since) {
        var sid = currentStoreId, tries = 0;
        var timer = setInterval(function () {
            if (++tries > 120 || currentStoreId !== sid) { clearInterval(timer); return; }
            firebase.database().ref('stores/' + sid + '/staff').once('value').then(function (snap) {
                snap.forEach(function (c) {
                    var s = c.val();
                    if (String(s.email || '').toLowerCase() === email && s.createdAt >= since) {
                        clearInterval(timer);
                        c.ref.update(details).then(function () {
                            STAFF_FIELDS.forEach(function (f) {
                                var el = document.getElementById('wds-' + f[0]);
                                if (el) el.value = '';
                            });
                        }).catch(function (e) { alert('Staff added, but the extra details were not saved: ' + e.message); });
                    }
                });
            });
        }, 1000);
    }

    function wrapAddStaff() {
        var prev = window.addStaffMember;
        window.addStaffMember = function () {
            var name = document.getElementById('staff-name-input').value.trim();
            var email = document.getElementById('staff-email-input').value.trim().toLowerCase();
            var pass = document.getElementById('staff-pin-input').value.trim();
            if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || pass.length < 6) {
                alert('Enter the staff name, a valid email and a temporary password of at least 6 characters.');
                return;
            }
            var details = readFields('wds-');
            if (!details) return;
            attachWhenCreated(email, details, new Date().toISOString());
            return prev.apply(this, arguments);
        };
    }

    // ---------- 3. Same item = one line ----------
    // Lines merge only if everything except quantity and totals matches
    // (so Pack vs Piece, different prices or sizes stay separate).
    function lineKey(line) {
        return JSON.stringify(Object.keys(line).sort()
            .filter(function (k) { return ['qty', 'piecesNeeded', 'total'].indexOf(k) < 0; })
            .map(function (k) { return [k, line[k]]; }));
    }

    function mergeCart() {
        var seen = {}, merged = false;
        for (var i = 0; i < currentCart.length; i++) {
            var line = currentCart[i];
            if (!line.id) continue;
            var key = lineKey(line), first = seen[key];
            if (!first) { seen[key] = line; continue; }
            first.qty = Math.round((first.qty + line.qty) * 100) / 100;
            if (first.piecesNeeded !== undefined) first.piecesNeeded = Math.round((first.piecesNeeded + line.piecesNeeded) * 100) / 100;
            first.total = Math.round((first.total + line.total) * 100) / 100;
            currentCart.splice(i--, 1);
            merged = true;
        }
        if (merged) window.renderCart();
    }

    // ---------- Put the new controls on screen ----------
    function decorate() {
        var w = ws();
        if (!w) return;

        var search = w.querySelector('#pos-customer-search');
        if (search && !w.querySelector('#wdq-btn')) {
            var b = document.createElement('button');
            b.id = 'wdq-btn';
            b.type = 'button';
            b.className = 'menu-btn btn-action-primary';
            b.style.cssText = 'width:auto; margin:8px 0 0 0; padding:8px 14px; font-size:13px;';
            b.textContent = '+ New customer';
            b.onclick = quickCustomer;
            search.parentNode.parentNode.insertBefore(b, search.parentNode.nextSibling);
        }

        var add = w.querySelector('button[onclick="addStaffMember()"]');
        if (add && !w.querySelector('#wds-phone')) {
            add.insertAdjacentHTML('beforebegin', fieldsHtml('wds-'));
        }

        w.querySelectorAll('#staff-body button[onclick^="deleteStaff"]').forEach(function (del) {
            if (del.parentNode.querySelector('[data-wds]')) return;
            var match = del.getAttribute('onclick').match(/'([^']+)'/);
            if (!match) return;
            var d = document.createElement('button');
            d.setAttribute('data-wds', '1');
            d.className = 'menu-btn';
            d.style.cssText = 'padding:3px 8px; font-size:11px; width:auto; display:inline-block;';
            d.textContent = 'Details';
            d.onclick = function () { showStaff(match[1]); };
            del.parentNode.insertBefore(d, del);
        });
    }

    window.addEventListener('load', function () {
        wrapAddStaff();

        var prevRender = window.renderCart;
        window.renderCart = function () {
            var result = prevRender.apply(this, arguments);
            setTimeout(mergeCart, 0);   // after the other add-to-cart code has finished
            return result;
        };

        var w = ws();
        if (w) new MutationObserver(decorate).observe(w, { childList: true, subtree: true });
        decorate();
    });
})();
