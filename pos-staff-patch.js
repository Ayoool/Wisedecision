// ==================== WISE DECISION POS + STAFF PATCH (v3) ====================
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

    // ---------- Photo (shrunk before saving) ----------
    function photoHtml(prefix, current) {
        return '<div class="form-group"><label>Passport photo *</label>' +
            (current ? '<img src="' + esc(current) + '" alt="Staff photo" style="display:block; width:90px; border-radius:8px; margin-bottom:6px;">' : '') +
            '<input id="' + prefix + 'photo" type="file" accept="image/*"></div>';
    }
    // Resolves to a small JPEG, or '' when no file was chosen
    function readPhoto(prefix) {
        var el = document.getElementById(prefix + 'photo');
        var file = el && el.files && el.files[0];
        if (!file) return Promise.resolve('');
        return new Promise(function (resolve, reject) {
            var url = URL.createObjectURL(file);
            loadImage(url).then(function (img) {
                if (!img) return reject(new Error('That file is not a picture.'));
                var c = document.createElement('canvas');
                c.width = 300; c.height = 360;
                cover(c.getContext('2d'), img, 0, 0, 300, 360);
                URL.revokeObjectURL(url);
                resolve(c.toDataURL('image/jpeg', 0.85));
            });
        });
    }
    function loadImage(src) {
        return new Promise(function (resolve) {
            if (!src) return resolve(null);
            var img = new Image();
            img.onload = function () { resolve(img); };
            img.onerror = function () { resolve(null); };
            img.src = src;
        });
    }
    function cover(g, img, x, y, w, h) {
        var k = Math.max(w / img.width, h / img.height), sw = w / k, sh = h / k;
        g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
    }

    // ---------- ID card ----------
    function path(p) { return firebase.database().ref(p).once('value').then(function (s) { return s.val(); }); }

    function idCard(id) {
        var sid = currentStoreId, base = 'stores/' + sid + '/';
        Promise.all([path(base + 'staff/' + id), path('staffDetails/' + sid + '/' + id),
                     path(base + 'businessName'), path(base + 'phone'), path(base + 'address'), path(base + 'logo')])
        .then(function (r) {
            var s = r[0], d = r[1] || {};
            if (!s) return;
            if (!d.photo) { alert('Add a photo first: tap Details on this staff member.'); return; }
            if (d.suspended) { alert('This staff member is suspended.'); return; }
            var logo = String(r[5] || '').indexOf('data:image') === 0 ? r[5] : '';
            return Promise.all([loadImage(d.photo), loadImage(logo)]).then(function (img) {
                var c = document.createElement('canvas');
                c.width = 638; c.height = 1012;                       // standard ID card at 300 dpi
                var g = c.getContext('2d');
                g.fillStyle = '#fff'; g.fillRect(0, 0, 638, 1012);
                g.fillStyle = '#0369a1'; g.fillRect(0, 0, 638, 190); g.fillRect(0, 912, 638, 100);
                g.textAlign = 'center';
                function text(t, y, size, color, bold) {
                    g.fillStyle = color;
                    g.font = (bold ? 'bold ' : '') + size + 'px Arial';
                    g.fillText(String(t || ''), 319, y, 590);
                }
                if (img[1]) { g.fillStyle = '#fff'; g.fillRect(269, 20, 100, 84); g.drawImage(img[1], 274, 24, 90, 76); }
                text(r[2] || sid, img[1] ? 155 : 115, 38, '#fff', true);
                cover(g, img[0], 169, 220, 300, 360);
                text(s.name, 645, 42, '#0f172a', true);
                text(s.role, 695, 30, '#0369a1', true);
                text('Staff ID: ' + id.slice(-8).toUpperCase(), 760, 28, '#334155');
                text('Branch: ' + branchNameOf(s.branchId || 'main'), 802, 28, '#334155');
                text(d.phone, 844, 28, '#334155');
                text(r[4], 955, 22, '#fff');
                text(r[3] ? 'If found, call ' + r[3] : '', 990, 22, '#fff');
                showCard(c.toDataURL('image/png'), s.name);
            });
        }).catch(function (e) { alert('Could not make the ID card: ' + e.message); });
    }

    function showCard(png, name) {
        var m = openModal('ID card', '<img src="' + png + '" alt="ID card" style="width:100%; max-width:260px; display:block; margin:0 auto 12px; border:1px solid #cbd5e1;">' +
            '<a href="' + png + '" download="ID-' + esc(String(name).replace(/\W+/g, '-')) + '.png" style="display:block; text-align:center; margin-bottom:12px;">Download picture</a>',
            'Print', function () {
                var f = document.createElement('iframe');
                f.style.cssText = 'position:fixed; width:0; height:0; border:0;';
                document.body.appendChild(f);
                var doc = f.contentWindow.document;
                doc.open();
                doc.write('<style>@page{margin:8mm}body{margin:0}img{width:54mm}</style><img src="' + png + '">');
                doc.close();
                setTimeout(function () { f.contentWindow.focus(); f.contentWindow.print(); }, 300);
                setTimeout(function () { f.remove(); }, 60000);
            });
        return m;
    }

    // ---------- Suspend, restore and remove ----------
    // Access comes from stores/<id>/members, so taking the entry away blocks the login.
    function takeAccess(id) {
        var ref = firebase.database().ref('stores/' + currentStoreId + '/members');
        return ref.once('value').then(function (snap) {
            var taken = {}, updates = {};
            snap.forEach(function (c) {
                var m = c.val();
                if ((c.key === id || m.who === id) && m.role !== 'Admin') { taken[c.key] = m; updates[c.key] = null; }
            });
            return ref.update(updates).then(function () { return taken; });
        });
    }

    function toggleSuspend(id, button) {
        if (currentUserRole !== 'Admin') { alert('Only the Admin can suspend staff.'); return; }
        var sid = currentStoreId;
        var priv = firebase.database().ref('staffDetails/' + sid + '/' + id);
        priv.once('value').then(function (snap) {
            var d = snap.val() || {};
            if (d.suspended) {
                if (!confirm('Restore this staff member? They will be able to log in again.')) return;
                var back = d.access ? firebase.database().ref('stores/' + sid + '/members').update(d.access) : Promise.resolve();
                return back.then(function () { return priv.update({ suspended: false, access: null }); })
                    .then(function () { button.textContent = 'Suspend'; });
            }
            if (!confirm('Suspend this staff member? They cannot log in until you restore them.')) return;
            return takeAccess(id).then(function (taken) {
                return priv.update({ suspended: true, access: taken });
            }).then(function () { button.textContent = 'Restore'; });
        }).catch(function (e) { alert('Could not change status: ' + e.message); });
    }

    function removeStaff(id) {
        if (currentUserRole !== 'Admin') { alert('Only the Admin can remove staff.'); return; }
        if (!confirm('Remove this staff member permanently?')) return;
        var sid = currentStoreId;
        takeAccess(id).then(function () {
            return firebase.database().ref('staffDetails/' + sid + '/' + id).remove();
        }).then(function () {
            return firebase.database().ref('stores/' + sid + '/staff/' + id).remove();
        }).catch(function (e) { alert('Could not remove staff: ' + e.message); });
    }
    removeStaff.__wdae = true;   // stops the older wrapper replacing this one

    // Signs out a staff member who is suspended or removed while logged in
    function watchAccess() {
        setInterval(function () {
            var user = firebase.auth && firebase.auth().currentUser;
            var sid = currentStoreId;
            if (!user || !sid || sid === 'SUPER_ADMIN' || currentUserRole === 'Admin' || currentUserRole === 'SuperAdmin') return;
            path('stores/' + sid + '/members/' + user.uid).then(function (m) {
                if (m || currentStoreId !== sid) return;
                logout();
                firebase.auth().signOut();
                alert('Your access to this store has been turned off. Speak to the store Admin.');
            }).catch(function () {});
        }, 30000);
    }

    // ---------- Staff details ----------
    function showStaff(id) {
        var ref = firebase.database().ref('stores/' + currentStoreId + '/staff/' + id);
        var priv = firebase.database().ref('staffDetails/' + currentStoreId + '/' + id);
        if (currentUserRole !== 'Admin') { alert('Only the Admin can see staff details.'); return; }
        Promise.all([ref.once('value'), priv.once('value')]).then(function (r) {
            var s = r[0].val();
            if (!s) return;
            var saved = r[1].val() || {};
            var head = '<p style="font-size:13px;">' + esc(s.email || 'No email') + ' · ' + esc(s.role) + '</p>';
            openModal(s.name || 'Staff', head + photoHtml('wde-', saved.photo) + fieldsHtml('wde-', saved), 'Save details', function (m) {
                if (currentUserRole !== 'Admin') { alert('Only the Admin can edit staff details.'); return; }
                var values = readFields('wde-');
                if (!values) return;
                readPhoto('wde-').then(function (photo) {
                    if (photo) values.photo = photo;
                    else if (!saved.photo) throw new Error('Please add a photo.');
                    return priv.update(values);
                }).then(function () { m.remove(); })
                    .catch(function (e) { alert('Could not save: ' + e.message); });
            });
        }).catch(function (e) { alert('Could not load details: ' + e.message); });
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
                        firebase.database().ref('staffDetails/' + sid + '/' + c.key).set(details).then(function () {
                            STAFF_FIELDS.forEach(function (f) {
                                var el = document.getElementById('wds-' + f[0]);
                                if (el) el.value = '';
                            });
                            var pic = document.getElementById('wds-photo');
                            if (pic) pic.value = '';
                            showForm(false);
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
            var self = this, args = arguments;
            var pic = document.getElementById('wds-photo');
            if (!pic || !pic.files.length) { alert('Please add the staff member\'s photo.'); return; }
            return readPhoto('wds-').then(function (photo) {
                details.photo = photo;
                attachWhenCreated(email, details, new Date().toISOString());
                return prev.apply(self, args);
            }).catch(function (e) { alert(e.message); });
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

    function showForm(show) {
        var card = document.getElementById('wds-card'), open = document.getElementById('wds-open');
        if (!card || !open) return;
        card.style.display = show ? '' : 'none';
        open.textContent = show ? 'Close form' : '+ Add staff';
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
            add.insertAdjacentHTML('beforebegin', photoHtml('wds-') + fieldsHtml('wds-'));
            var card = add.parentNode;
            card.id = 'wds-card';
            var open = document.createElement('button');
            open.id = 'wds-open';
            open.type = 'button';
            open.className = 'menu-btn btn-action-primary';
            open.style.cssText = 'width:auto; margin:12px 0;';
            open.onclick = function () { showForm(card.style.display === 'none'); };
            card.parentNode.insertBefore(open, card);
            showForm(false);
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

            function extra(label, action) {
                var b = document.createElement('button');
                b.className = 'menu-btn';
                b.style.cssText = d.style.cssText;
                b.textContent = label;
                b.onclick = function () { action(b); };
                del.parentNode.insertBefore(b, del);
                return b;
            }
            extra('ID card', function () { idCard(match[1]); });
            var sus = extra('Suspend', function (b) { toggleSuspend(match[1], b); });
            path('staffDetails/' + currentStoreId + '/' + match[1] + '/suspended')
                .then(function (v) { if (v) sus.textContent = 'Restore'; }).catch(function () {});
        });
    }

    window.addEventListener('load', function () {
        wrapAddStaff();
        window.deleteStaff = removeStaff;
        watchAccess();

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
