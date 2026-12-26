// ==================== WISE DECISION POS + STAFF PATCH (v5) ====================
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

    var TEMPLATES = { classic: 'Classic', side: 'Side stripe', dark: 'Dark' };
    var DEFAULT_DESIGN = { style: 'classic', color: '#0369a1', note: '' };

    function loadDesign() {
        return path('stores/' + currentStoreId + '/settings/idCard').then(function (d) {
            return Object.assign({}, DEFAULT_DESIGN, d || {});
        });
    }

    // p = the words and pictures on the card
    function drawCard(design, p) {
        var c = document.createElement('canvas');
        c.width = 638; c.height = 1012;                       // standard ID card at 300 dpi
        var g = c.getContext('2d'), style = design.style, color = design.color;
        var dark = style === 'dark', side = style === 'side';
        var ink = dark ? '#f8fafc' : '#0f172a', soft = dark ? '#cbd5e1' : '#334155';
        var mid = side ? 354 : 319, wide = side ? 530 : 590;

        g.fillStyle = dark ? '#0f172a' : '#fff'; g.fillRect(0, 0, 638, 1012);
        g.fillStyle = color;
        if (side) g.fillRect(0, 0, 70, 1012);
        else if (dark) { g.fillRect(0, 0, 638, 16); g.fillRect(0, 912, 638, 100); }
        else { g.fillRect(0, 0, 638, 190); g.fillRect(0, 912, 638, 100); }

        g.textAlign = 'center';
        function text(t, y, size, fill, bold) {
            g.fillStyle = fill;
            g.font = (bold ? 'bold ' : '') + size + 'px Arial';
            g.fillText(String(t || ''), mid, y, wide);
        }
        if (p.logo) { g.fillStyle = '#fff'; g.fillRect(mid - 50, 20, 100, 84); g.drawImage(p.logo, mid - 45, 24, 90, 76); }
        text(p.business, p.logo ? 160 : 115, 38, style === 'classic' ? '#fff' : ink, true);
        if (p.photo) cover(g, p.photo, mid - 150, 220, 300, 360);
        else { g.fillStyle = '#cbd5e1'; g.fillRect(mid - 150, 220, 300, 360); text('Photo', 410, 32, '#475569'); }
        text(p.name, 645, 42, ink, true);
        text(p.role, 695, 30, dark ? '#f8fafc' : color, true);
        text(p.staffId, 755, 28, soft);
        text(p.branch, 797, 28, soft);
        text(p.phone, 839, 28, soft);
        if (design.note) text(design.note, 887, 22, soft);
        var foot = side ? soft : '#fff';
        text(p.address, 955, 22, foot);
        text(p.found, 990, 22, foot);
        return c.toDataURL('image/png');
    }

    function idCard(id) {
        var sid = currentStoreId, base = 'stores/' + sid + '/';
        Promise.all([path(base + 'staff/' + id), path('staffDetails/' + sid + '/' + id), path(base + 'businessName'),
                     path(base + 'phone'), path(base + 'address'), path(base + 'logo'), loadDesign()])
        .then(function (r) {
            var s = r[0], d = r[1] || {};
            if (!s) return;
            if (!d.photo) { alert('Add a photo first: tap Edit on this staff member.'); return; }
            if (d.suspended) { alert('This staff member is suspended.'); return; }
            var logo = String(r[5] || '').indexOf('data:image') === 0 ? r[5] : '';
            return Promise.all([loadImage(d.photo), loadImage(logo)]).then(function (img) {
                showCard(drawCard(r[6], {
                    business: r[2] || sid, logo: img[1], photo: img[0], name: s.name, role: s.role,
                    staffId: 'Staff ID: ' + id.slice(-8).toUpperCase(),
                    branch: 'Branch: ' + branchNameOf(s.branchId || 'main'),
                    phone: d.phone, address: r[4], found: r[3] ? 'If found, call ' + r[3] : ''
                }), s.name);
            });
        }).catch(function (e) { alert('Could not make the ID card: ' + e.message); });
    }

    function templates() {
        if (currentUserRole !== 'Admin') { alert('Only the Admin can change the ID card design.'); return; }
        var sid = currentStoreId;
        Promise.all([loadDesign(), path('stores/' + sid + '/businessName')]).then(function (r) {
            var design = r[0];
            var body = '<div class="form-group"><label>Template</label><select id="wdt-style" style="' + INPUT + '">' +
                Object.keys(TEMPLATES).map(function (k) {
                    return '<option value="' + k + '"' + (design.style === k ? ' selected' : '') + '>' + TEMPLATES[k] + '</option>';
                }).join('') + '</select></div>' +
                '<div class="form-group"><label>Colour</label><input id="wdt-color" type="color" value="' + esc(design.color) + '" style="width:100%; height:44px;"></div>' +
                '<div class="form-group"><label>Extra line (optional)</label><input id="wdt-note" maxlength="45" value="' + esc(design.note) + '" placeholder="e.g. Valid until December 2027" style="' + INPUT + '"></div>' +
                '<img id="wdt-preview" alt="Card preview" style="display:block; width:200px; margin:0 auto 12px; border:1px solid #cbd5e1;">';
            function chosen() {
                return { style: document.getElementById('wdt-style').value,
                         color: document.getElementById('wdt-color').value,
                         note: document.getElementById('wdt-note').value.trim() };
            }
            var m = openModal('ID card templates', body, 'Use this design', function (box) {
                firebase.database().ref('stores/' + sid + '/settings/idCard').set(chosen())
                    .then(function () { box.remove(); })
                    .catch(function (e) { alert('Could not save: ' + e.message); });
            });
            function preview() {
                document.getElementById('wdt-preview').src = drawCard(chosen(), {
                    business: r[1] || sid, name: 'Staff Name', role: 'Standard Worker', staffId: 'Staff ID: 00000000',
                    branch: 'Branch: Main', phone: '08000000000', address: 'Business address', found: 'If found, call us'
                });
            }
            m.addEventListener('input', preview);
            m.addEventListener('change', preview);
            preview();
        }).catch(function (e) { alert('Could not load templates: ' + e.message); });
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

    function toggleSuspend(id) {
        if (currentUserRole !== 'Admin') { alert('Only the Admin can suspend staff.'); return; }
        var sid = currentStoreId;
        var priv = firebase.database().ref('staffDetails/' + sid + '/' + id);
        priv.once('value').then(function (snap) {
            var d = snap.val() || {};
            if (d.suspended) {
                if (!confirm('Restore this staff member? They will be able to log in again.')) return;
                var back = d.access ? firebase.database().ref('stores/' + sid + '/members').update(d.access) : Promise.resolve();
                return back.then(function () { return priv.update({ suspended: false, access: null }); })
                    .then(loadStaffTable);
            }
            if (!confirm('Suspend this staff member? They cannot log in until you restore them.')) return;
            return takeAccess(id).then(function (taken) {
                return priv.update({ suspended: true, access: taken });
            }).then(loadStaffTable);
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

    // ---------- Edit, and Salary & Bank ----------
    function choices(sourceId, current) {
        var src = document.getElementById(sourceId);
        return Array.prototype.map.call(src ? src.options : [], function (o) {
            return '<option value="' + esc(o.value) + '"' + (o.value === current ? ' selected' : '') + '>' + esc(o.text) + '</option>';
        }).join('');
    }
    function box(label, control) { return '<div class="form-group"><label>' + label + '</label>' + control + '</div>'; }
    function val(id) { return document.getElementById(id).value.trim(); }

    function records(id) {
        var sid = currentStoreId;
        return Promise.all([path('stores/' + sid + '/staff/' + id), path('staffDetails/' + sid + '/' + id)]);
    }

    function showStaff(id) {
        if (currentUserRole !== 'Admin') { alert('Only the Admin can edit staff.'); return; }
        var sid = currentStoreId;
        records(id).then(function (r) {
            var s = r[0], saved = r[1] || {};
            if (!s) return;
            var body = photoHtml('wde-', saved.photo) +
                box('Full name *', '<input id="wde-name" value="' + esc(s.name) + '" style="' + INPUT + '">') +
                box('Role', '<select id="wde-role" style="' + INPUT + '">' + choices('staff-role-input', s.role) + '</select>') +
                box('Branch', '<select id="wde-branch" style="' + INPUT + '">' + choices('staff-branch-input', s.branchId || 'main') + '</select>') +
                fieldsHtml('wde-', saved);
            openModal('Edit staff', body, 'Save changes', function (m) {
                var values = readFields('wde-');
                if (!values) return;
                var main = { name: val('wde-name'), role: val('wde-role') || s.role, branchId: val('wde-branch') || 'main' };
                if (!main.name) { alert('Please enter the name.'); return; }
                readPhoto('wde-').then(function (photo) {
                    if (photo) values.photo = photo;
                    var root = firebase.database().ref();
                    return path('stores/' + sid + '/members').then(function (members) {
                        var up = {};
                        Object.keys(main).forEach(function (k) {
                            up['stores/' + sid + '/staff/' + id + '/' + k] = main[k];
                            // the login entry (live, or set aside while suspended) must match
                            Object.keys(members || {}).forEach(function (key) {
                                var mem = members[key];
                                if ((key === id || mem.who === id) && mem.role !== 'Admin') up['stores/' + sid + '/members/' + key + '/' + k] = main[k];
                            });
                            Object.keys(saved.access || {}).forEach(function (key) {
                                up['staffDetails/' + sid + '/' + id + '/access/' + key + '/' + k] = main[k];
                            });
                        });
                        Object.keys(values).forEach(function (k) { up['staffDetails/' + sid + '/' + id + '/' + k] = values[k]; });
                        return root.update(up);
                    });
                }).then(function () { m.remove(); loadStaffTable(); })
                    .catch(function (e) { alert('Could not save: ' + e.message); });
            });
        }).catch(function (e) { alert('Could not load: ' + e.message); });
    }

    function salary(id) {
        if (currentUserRole !== 'Admin') { alert('Only the Admin can see salary details.'); return; }
        var ref = firebase.database().ref('staffDetails/' + currentStoreId + '/' + id);
        ref.once('value').then(function (snap) {
            var d = snap.val() || {};
            function input(key, label, mode) {
                return box(label, '<input id="wdp-' + key + '" inputmode="' + mode + '" value="' + esc(d[key] || '') + '" style="' + INPUT + '">');
            }
            openModal('Salary & Bank',
                input('salary', 'Monthly salary (₦)', 'decimal') + input('bankName', 'Bank name', 'text') +
                input('accountNumber', 'Account number (10 digits)', 'numeric') + input('accountName', 'Account name', 'text'),
                'Save', function (m) {
                    var out = { salary: val('wdp-salary').replace(/,/g, ''), bankName: val('wdp-bankName'),
                                accountNumber: val('wdp-accountNumber'), accountName: val('wdp-accountName') };
                    if (out.salary && !(Number(out.salary) >= 0)) { alert('Salary must be a number.'); return; }
                    if (out.accountNumber && !/^\d{10}$/.test(out.accountNumber)) { alert('Account number must be 10 digits.'); return; }
                    ref.update(out).then(function () { m.remove(); })
                        .catch(function (e) { alert('Could not save: ' + e.message); });
                });
        }).catch(function (e) { alert('Could not load: ' + e.message); });
    }

    // ---------- The staff list ----------
    function actions(id, name, suspended) {
        var m = document.createElement('div');
        m.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.5); display:flex; align-items:flex-end; justify-content:center; z-index:1400;';
        var items = [['✏️ Edit', showStaff], ['👛 Salary & Bank', salary], ['🪪 Generate ID card', idCard],
                     [suspended ? '▶️ Restore' : '⏸ Suspend', toggleSuspend, '#c2410c'], ['🗑 Delete', removeStaff, '#dc2626']];
        var sheet = document.createElement('div');
        sheet.style.cssText = 'background:#fff; width:100%; max-width:420px; border-radius:16px 16px 0 0; padding:8px 0 24px;';
        sheet.innerHTML = '<div style="padding:14px 20px; font-weight:bold; color:#0f172a; border-bottom:1px solid #e2e8f0;">' + esc(name) + '</div>';
        items.forEach(function (it) {
            var b = document.createElement('button');
            b.type = 'button';
            b.textContent = it[0];
            b.style.cssText = 'display:block; width:100%; text-align:left; background:none; border:0; padding:14px 20px; font-size:16px; color:' + (it[2] || '#0f172a') + ';';
            b.onclick = function () { m.remove(); it[1](id); };
            sheet.appendChild(b);
        });
        m.appendChild(sheet);
        m.onclick = function (e) { if (e.target === m) m.remove(); };
        document.body.appendChild(m);
    }

    function filterStaff() {
        var q = ((document.getElementById('wds-search') || {}).value || '').toLowerCase();
        document.querySelectorAll('#workspace-content #staff-body tr[data-id]').forEach(function (tr) {
            tr.style.display = tr.textContent.toLowerCase().indexOf(q) > -1 ? '' : 'none';
        });
    }

    function buildRow(tr, id) {
        tr.setAttribute('data-id', id);
        var name = tr.cells[0].textContent, role = tr.cells[1].textContent, branch = tr.cells[2].textContent;
        tr.innerHTML = '<td><div style="display:flex; gap:10px; align-items:center;">' +
            '<span data-pic style="flex:none; width:40px; height:40px; border-radius:50%; background:#e2e8f0 center/cover; display:flex; align-items:center; justify-content:center;">👤</span>' +
            '<span style="min-width:0;"><strong>' + esc(name) + '</strong><br><small data-mail style="color:#64748b; word-break:break-all;"></small>' +
            '<br><small style="color:#64748b;">' + esc(role) + ' · ' + esc(branch) + '</small></span></div></td>' +
            '<td data-status></td>' +
            '<td style="text-align:right;"><button type="button" aria-label="Actions" style="background:none; border:0; font-size:22px; padding:6px 10px; color:#0f172a;">⋯</button></td>';
        var suspended = false;
        tr.querySelector('button').onclick = function () { actions(id, name, suspended); };
        records(id).then(function (r) {
            var s = r[0] || {}, d = r[1] || {};
            suspended = !!d.suspended;
            tr.querySelector('[data-mail]').textContent = s.email || '';
            if (d.photo) {
                var pic = tr.querySelector('[data-pic]');
                pic.textContent = '';
                pic.style.backgroundImage = 'url("' + d.photo + '")';
            }
            tr.querySelector('[data-status]').innerHTML = '<span style="padding:4px 10px; border-radius:99px; font-size:12px; font-weight:bold; background:' +
                (suspended ? '#ffedd5; color:#c2410c;">Suspended' : '#dcfce7; color:#166534;">Active') + '</span>';
            filterStaff();
        }).catch(function () {});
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
            var design = document.createElement('button');
            design.type = 'button';
            design.className = 'menu-btn';
            design.style.cssText = 'width:auto; margin:12px 0 12px 10px; background:#fff; border:1px solid #cbd5e1; color:#0f172a;';
            design.textContent = '🪪 ID Card Templates';
            design.onclick = templates;
            card.parentNode.insertBefore(design, card);
            showForm(false);
        }

        var body = w.querySelector('#staff-body');
        if (!body) return;
        var table = body.closest('table');
        var head = table.querySelector('thead tr');
        if (head && !head.hasAttribute('data-wds')) {
            head.setAttribute('data-wds', '1');
            head.innerHTML = '<th>Full name</th><th>Status</th><th></th>';
            var find = document.createElement('input');
            find.id = 'wds-search';
            find.placeholder = 'Search staff...';
            find.style.cssText = INPUT + ' margin-bottom:12px;';
            find.oninput = filterStaff;
            table.parentNode.parentNode.insertBefore(find, table.parentNode);
        }
        body.querySelectorAll('button[onclick^="deleteStaff"]').forEach(function (del) {
            var match = del.getAttribute('onclick').match(/'([^']+)'/);
            if (match) buildRow(del.closest('tr'), match[1]);
        });
        var empty = body.querySelector('td[colspan="4"]');
        if (empty) empty.colSpan = 3;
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
