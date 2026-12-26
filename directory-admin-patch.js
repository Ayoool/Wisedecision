// Wise Decision Business Directory: Super Admin management (v1)
(function () {
  var all = {}, seen = {};
  var $ = function (id) { return document.getElementById(id); };
  var el = function (tag, text, css) { var e = document.createElement(tag); if (text) e.textContent = text; if (css) e.style.cssText = css; return e; };
  var ref = function (p) { return firebase.database().ref('businessDirectory/listings' + (p ? '/' + p : '')); };
  var isSuper = function () { try { return currentUserRole === 'SuperAdmin'; } catch (e) { return false; } };
  var FIELD = 'padding:10px;border:1px solid #cbd5e1;border-radius:8px;font-size:16px;width:100%;box-sizing:border-box;margin-bottom:8px';
  var BTN = 'padding:8px 14px;margin:6px 6px 0 0;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;color:#0f172a;font-weight:700;cursor:pointer';

  function change(id, values, question) {
    if (!confirm(question)) return;
    values.updatedAt = Date.now();
    ref(id).update(values).then(load).catch(function (e) { alert('Not saved: ' + e.message); });
  }
  function card(id, b) {
    var box = el('div', '', 'border-top:1px solid #e2e8f0;padding:12px 0');
    box.appendChild(el('strong', b.businessName));
    box.appendChild(el('div', [b.category, b.city, b.state].filter(Boolean).join(' · '), 'color:#64748b;font-size:13px'));
    box.appendChild(el('div', b.listingStatus + ' · ' + (b.verificationStatus || 'unverified'), 'font-size:13px;margin-top:4px'));
    box.appendChild(el('div', '👁 ' + (seen[id] || 0) + ' views', 'font-size:13px'));
    function button(text, fn) { var x = el('button', text, BTN); x.type = 'button'; x.onclick = fn; box.appendChild(x); }
    if (b.listingStatus === 'published') button('View page', function () { window.open(new URL('directory/business/' + b.slug + '/', location.href).href, '_blank'); });
    if (b.listingStatus === 'suspended') {
      button('Restore', function () { change(id, { listingStatus: b.statusBeforeSuspend || 'hidden', statusBeforeSuspend: null }, 'Restore ' + b.businessName + '?'); });
    } else {
      button('Suspend', function () { change(id, { listingStatus: 'suspended', statusBeforeSuspend: b.listingStatus }, 'Suspend ' + b.businessName + '?'); });
    }
    var verified = b.verificationStatus === 'verified';
    button(verified ? 'Remove verification' : 'Verify', function () {
      change(id, { verificationStatus: verified ? 'unverified' : 'verified' }, verified ? 'Remove the Verified badge?' : 'Have you checked this business’s identity and documents?');
    });
    return box;
  }
  function show() {
    var q = $('wddir-q').value.toLowerCase(), status = $('wddir-status').value;
    var rows = Object.keys(all).filter(function (id) {
      var b = all[id];
      var text = [id, b.businessName, b.category, b.city, b.state].join(' ').toLowerCase();
      return text.indexOf(q) > -1 && (!status || b.listingStatus === status || b.verificationStatus === status);
    });
    rows.sort(function (a, b) { return (seen[b] || 0) - (seen[a] || 0); });
    $('wddir-list').replaceChildren.apply($('wddir-list'), rows.map(function (id) { return card(id, all[id]); }));
    if (!rows.length) $('wddir-list').textContent = 'No listings match.';
  }
  function load() {
    return ref().once('value').then(function (s) {
      all = s.val() || {};
      return firebase.database().ref('businessDirectory/views').once('value').then(function (x) {
        var views = x.val() || {};
        seen = {};
        Object.keys(views).forEach(function (id) { seen[id] = Object.keys(views[id]).reduce(function (n, d) { return n + views[id][d]; }, 0); });
      }).catch(function () {});
    }).then(function () {
      var v = Object.keys(all).map(function (k) { return all[k]; });
      var count = function (f, x) { return v.filter(function (b) { return b[f] === x; }).length; };
      $('wddir-totals').textContent = 'Total ' + v.length + ' · Published ' + count('listingStatus', 'published') + ' · Hidden ' + count('listingStatus', 'hidden') + ' · Suspended ' + count('listingStatus', 'suspended') + ' · Verified ' + count('verificationStatus', 'verified') + ' · Views ' + Object.keys(seen).reduce(function (n, k) { return n + seen[k]; }, 0);
      show();
    }).catch(function (e) { $('wddir-list').textContent = 'Could not load: ' + e.message; });
  }
  function open() {
    var m = el('div', '', 'position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:1600;display:flex;justify-content:center;align-items:center;padding:14px;box-sizing:border-box');
    var panel = el('div', '', 'background:#fff;color:#0f172a;border-radius:14px;padding:18px;width:100%;max-width:560px;max-height:90vh;overflow-y:auto');
    panel.innerHTML = '<h3 style="margin:0 0 6px">🌍 Business Directory Management</h3><p id="wddir-totals" style="font-size:13px;color:#475569">Loading…</p>' +
      '<input id="wddir-q" type="search" placeholder="Search name, category or location" style="' + FIELD + '">' +
      '<select id="wddir-status" style="' + FIELD + '"><option value="">All listings</option><option>published</option><option>hidden</option><option>suspended</option><option>verified</option></select>' +
      '<p style="font-size:12px;color:#64748b">Changes reach the public site after the next directory build.</p><div id="wddir-list"></div>';
    var close = el('button', 'Close', BTN); close.onclick = function () { m.remove(); };
    panel.appendChild(close); m.appendChild(panel); document.body.appendChild(m);
    $('wddir-q').oninput = show; $('wddir-status').onchange = show;
    load();
  }
  setInterval(function () {
    var btn = $('wddir-btn');
    if (!isSuper()) { if (btn) btn.remove(); return; }
    var pin = document.querySelector('#super-admin-view button[onclick^="changeSuperAdminMasterPin"]');
    if (btn || !pin) return;
    btn = el('button', '🌍 Business Directory', BTN + ';margin:0;background:#0d9488;color:#fff;width:auto');
    btn.id = 'wddir-btn'; btn.type = 'button'; btn.onclick = open;
    pin.parentNode.insertBefore(btn, pin);
  }, 1500);
})();
