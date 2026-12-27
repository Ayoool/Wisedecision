// ACCOUNTANT DESK PATCH v1 — load LAST, with defer.
// New look for the Accountant screen; hides Inventory for Accountants.
// Payment, edit and cancel still run through the original buttons.
(function () {
  'use strict';
  if (window.__wdDesk) return;
  window.__wdDesk = true;

  var picked = null, sig = '', query = '', itemsFor = '';

  var css = document.createElement('style');
  css.textContent = [
    'body.wdad-acc button[onclick*="inventory-view"]{display:none!important}',
    '.wdad-hide{display:none!important}',
    '#wdad{color:#10243a}',
    '#wdad .sum{display:flex;justify-content:space-between;gap:10px;background:#0b3a5b;color:#fff;border-radius:14px;padding:16px 20px;margin-bottom:12px}',
    '#wdad .sum b{display:block;font-size:28px}',
    '#wdad .desk{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(300px,1fr);gap:14px;align-items:start}',
    '#wdad input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #c5d3e0;border-radius:10px;font-size:15px;margin-bottom:8px}',
    '#wdad .list{max-height:62vh;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;align-content:start;padding:3px}',
    '#wdad .card{display:flex;justify-content:space-between;align-items:center;width:100%;text-align:left;background:#fff;color:#10243a;border:1px solid #dbe5ee;border-radius:10px;padding:12px 14px;margin-bottom:8px;cursor:pointer;font-size:14px}',
    '#wdad .card.sel{border:2px solid #0f8b8d;background:#effafa}',
    '#wdad .card small{display:block;color:#5b6f83}',
    '#wdad .amt{font-size:18px;font-weight:800;white-space:nowrap}',
    '#wdad .pane{background:#fff;border:1px solid #dbe5ee;border-radius:14px;padding:18px;position:sticky;top:10px}',
    '#wdad .line{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid #edf2f7;font-size:14px}',
    '#wdad .total{display:flex;justify-content:space-between;align-items:baseline;margin:14px 0;font-size:16px}',
    '#wdad .total b{font-size:34px;color:#0b3a5b}',
    '#wdad .act{border:1px solid #c5d3e0;background:#fff;color:#0b3a5b;border-radius:10px;padding:12px;font-size:15px;font-weight:700;cursor:pointer;flex:1}',
    '#wdad .pay{width:100%;background:#0f8b8d;border-color:#0f8b8d;color:#fff;font-size:18px;padding:15px;margin-bottom:8px}',
    '#wdad .cancel{color:#b91c1c;border-color:#fecaca}',
    '@media(max-width:800px){#wdad .desk{grid-template-columns:1fr}#wdad .pane{position:static;order:-1}#wdad .list{max-height:none}}'
  ].join('');
  css.textContent += [
    '#wdad .sum{background:none;padding:0}',
    '#wdad .sum>div{flex:1;border-radius:18px;padding:18px 20px;background:linear-gradient(135deg,#0b3a5b,#12618f);box-shadow:0 10px 24px rgba(11,58,91,.22)}',
    '#wdad .sum>div+div{background:linear-gradient(135deg,#0f8b8d,#14b8a6)}',
    '#wdad input{border-radius:999px;padding:13px 18px}',
    '#wdad .card{border:0;border-left:5px solid #f59e0b;border-radius:16px;padding:16px;box-shadow:0 4px 14px rgba(16,36,58,.08)}',
    '#wdad .card{flex-direction:column;align-items:flex-start;gap:12px;margin:0}',
    '#wdad .card .amt{font-size:26px}',
    '#wdad .card.sel{border:0;border-left:5px solid #0f8b8d;box-shadow:0 0 0 2px #0f8b8d}',
    '#wdad .pane{border:0;border-radius:20px;box-shadow:0 14px 34px rgba(16,36,58,.12)}',
    '#wdad .pane h3{margin:0 0 4px;font-size:22px}',
    '#wdad .act{border-radius:14px}',
    '.wdad-view #accountant-completed-section>div{border-radius:18px!important}',
    'body.wdad-pay #split-modal{justify-content:flex-end!important;align-items:stretch!important;padding:0!important}',
    'body.wdad-pay #split-modal>div{box-sizing:border-box;max-width:min(420px,94vw)!important;height:100%;max-height:100%!important;border-radius:22px 0 0 22px!important;padding:24px!important;animation:wdadIn .28s ease-out}',
    '@keyframes wdadIn{from{transform:translateX(100%)}to{transform:none}}',
    '@media(prefers-reduced-motion:reduce){body.wdad-pay #split-modal>div{animation:none}}'
  ].join('');
  document.head.appendChild(css);

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function money(n) { return '₦' + (Number(n) || 0).toLocaleString(); }

  function readRows(body) {
    var out = [];
    body.querySelectorAll('tr').forEach(function (tr) {
      var view = tr.querySelector('button[onclick*="viewPendingOrderDetails"]');
      if (!view || tr.cells.length < 4) return;
      var m = /viewPendingOrderDetails\('([^']*)'\)/.exec(view.getAttribute('onclick'));
      if (!m) return;
      var btns = Array.prototype.slice.call(tr.querySelectorAll('button'));
      function find(re) { return btns.filter(function (b) { return re.test(b.textContent); })[0]; }
      var total = tr.cells[2].textContent.trim();
      out.push({
        id: m[1], staff: tr.cells[1].textContent.trim(), total: total,
        value: Number(total.replace(/[^\d.]/g, '')) || 0,
        view: view, pay: find(/Process/i), cancel: find(/Cancel/i),
        edit: tr.querySelector('.ace-edit-btn')
      });
    });
    return out;
  }

  function loadItems(id, box) {
    if (typeof firebase === 'undefined' || typeof currentStoreId === 'undefined') return;
    firebase.database().ref('stores/' + currentStoreId + '/pendingOrders/' + id).once('value').then(function (s) {
      if (itemsFor !== id || !box.isConnected) return;
      var o = s.val() || {};
      box.textContent = '';
      box.appendChild(el('div', 'line', 'Customer: ' + (o.customerName || 'Walk-In Customer')));
      (o.items || []).forEach(function (it) {
        var line = el('div', 'line');
        line.appendChild(el('span', '', (it.name || 'Item') + ' × ' + it.qty));
        line.appendChild(el('b', '', money(it.total)));
        box.appendChild(line);
      });
    }).catch(function () {
      box.textContent = 'Items could not load. Tap "View details".';
    });
  }

  function drawPane(pane, row) {
    pane.textContent = '';
    if (!row) { pane.appendChild(el('p', '', 'Choose an order to take payment.')); return; }
    pane.appendChild(el('h3', '', row.id));
    pane.appendChild(el('div', '', 'Sold by ' + row.staff));
    var items = el('div', '', 'Loading items…');
    pane.appendChild(items);
    var total = el('div', 'total', 'Total to collect');
    total.appendChild(el('b', '', row.total));
    pane.appendChild(total);
    function button(label, cls, target) {
      var b = el('button', 'act ' + cls, label);
      b.type = 'button';
      b.onclick = function () { target.click(); };
      return b;
    }
    if (row.pay) pane.appendChild(button('Process payment', 'pay', row.pay));
    var more = el('div');
    more.style.cssText = 'display:flex;gap:8px';
    more.appendChild(button('View details', '', row.view));
    if (row.edit) more.appendChild(button('Edit order', '', row.edit));
    if (row.cancel) more.appendChild(button('Cancel order', 'cancel', row.cancel));
    pane.appendChild(more);
    itemsFor = row.id;
    loadItems(row.id, items);
  }

  function draw(host, body) {
    var rows = readRows(body);
    if (!rows.some(function (r) { return r.id === picked; })) picked = rows.length ? rows[0].id : null;

    var sum = host.querySelector('.sum');
    sum.textContent = '';
    [['Orders waiting', rows.length], ['Money waiting', money(rows.reduce(function (t, r) { return t + r.value; }, 0))]].forEach(function (p) {
      var d = el('div', '', p[0]);
      d.appendChild(el('b', '', p[1]));
      sum.appendChild(d);
    });

    var list = host.querySelector('.list');
    list.textContent = '';
    var shown = rows.filter(function (r) { return (r.id + ' ' + r.staff + ' ' + r.value).toLowerCase().indexOf(query) !== -1; });
    shown.forEach(function (r) {
      var c = el('button', 'card' + (r.id === picked ? ' sel' : ''));
      c.type = 'button';
      var left = el('span', '', r.id);
      left.appendChild(el('small', '', r.staff));
      c.appendChild(left);
      c.appendChild(el('span', 'amt', r.total));
      c.onclick = function () {
        picked = r.id;
        draw(host, body);
        if (window.innerWidth <= 800) host.querySelector('.pane').scrollIntoView();
      };
      list.appendChild(c);
    });
    if (!shown.length) list.appendChild(el('p', '', rows.length ? 'No order matches your search.' : (body.textContent.trim() || 'No pending payments.')));

    drawPane(host.querySelector('.pane'), rows.filter(function (r) { return r.id === picked; })[0]);
  }

  function tick() {
    var role = typeof currentUserRole !== 'undefined' ? currentUserRole : '';
    document.body.classList.toggle('wdad-acc', role === 'Accountant');

    var ws = document.getElementById('workspace-content');
    if (!ws) return;
    var body = ws.querySelector('#accountant-queue-body');
    ws.classList.toggle('wdad-view', !!body);
    document.body.classList.toggle('wdad-pay', !!body);
    var section = ws.querySelector('#accountant-pending-section');
    if (!body || !section) return;

    var host = section.querySelector('#wdad');
    if (!host) {
      host = el('div');
      host.id = 'wdad';
      host.innerHTML = '<div class="sum"></div><div class="desk"><div><input type="search" placeholder="Search receipt, staff or amount"><div class="list"></div></div><div class="pane"></div></div>';
      section.appendChild(host);
      body.closest('table').parentNode.classList.add('wdad-hide');
      query = ''; sig = '';
      host.querySelector('input').oninput = function () {
        query = this.value.trim().toLowerCase();
        draw(host, body);
      };
    }
    // redraw only when the original queue changes
    var now = body.textContent + '|' + body.querySelectorAll('button').length;
    if (now !== sig) { sig = now; draw(host, body); }
  }

  setInterval(function () { try { tick(); } catch (e) { console.warn('accountant desk:', e); } }, 400);
})();
