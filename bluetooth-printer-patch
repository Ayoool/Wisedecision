/* Wise Decision - Bluetooth (BLE) receipt printer, ESC/POS. v2 */
(function () {
  'use strict';
  var BOXES = ['printable-receipt-box', 'printable-debt-receipt-box',
    'printable-refund-receipt-box', 'printable-waybill-box'];
  var SERVICES = [
    '000018f0-0000-1000-8000-00805f9b34fb', '0000ff00-0000-1000-8000-00805f9b34fb',
    '0000ffe0-0000-1000-8000-00805f9b34fb', '0000fee7-0000-1000-8000-00805f9b34fb',
    '0000ae30-0000-1000-8000-00805f9b34fb', '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    'e7810a71-73ae-499d-8c15-faa9aef0c3f2'
  ];
  var device = null, channel = null, queue = Promise.resolve();
  var nativePrint = window.print.bind(window);

  function paper() {
    try { return localStorage.getItem('wdBtPaper') === '80' ? 80 : 58; } catch (e) { return 58; }
  }
  function cols() { return paper() === 80 ? 48 : 32; }

  /* ---------- connection ---------- */
  async function openChannel() {
    var server = await device.gatt.connect();
    var services = await server.getPrimaryServices();
    for (var i = 0; i < services.length; i++) {
      var list = await services[i].getCharacteristics();
      for (var j = 0; j < list.length; j++) {
        var p = list[j].properties;
        if (p.write || p.writeWithoutResponse) { channel = list[j]; return; }
      }
    }
    throw new Error('This device does not look like a supported printer.');
  }

  function saved() {
    try { return localStorage.getItem('wdBtName') || ''; } catch (e) { return ''; }
  }
  function remember(name) {
    try { name ? localStorage.setItem('wdBtName', name) : localStorage.removeItem('wdBtName'); } catch (e) {}
  }
  function use(d) {
    device = d; channel = null;
    d.addEventListener('gattserverdisconnected', function () { channel = null; });
  }
  /* Must start straight from a tap. Shows only the saved printer when known. */
  function choose(name) {
    var options = name ? { filters: [{ name: name }], optionalServices: SERVICES }
                       : { acceptAllDevices: true, optionalServices: SERVICES };
    return navigator.bluetooth.requestDevice(options);
  }
  /* Where the browser allows it, reconnect with no tap at all */
  function restore() {
    if (!navigator.bluetooth || !navigator.bluetooth.getDevices || !saved()) return;
    navigator.bluetooth.getDevices().then(function (list) {
      list.forEach(function (d) { if (!device && d.name === saved()) use(d); });
    }).catch(function () {});
  }

  async function connect() {
    if (!navigator.bluetooth) {
      alert('This browser cannot connect to Bluetooth printers. Use Chrome or Edge on Android or a laptop.');
      return;
    }
    try {
      use(await choose());
      await openChannel();
      remember(device.name);
      await send(testBytes()); /* the test slip confirms it works */
    } catch (e) {
      if (e.name === 'NotFoundError') return; /* user closed the list */
      device = null; channel = null;
      alert('Could not connect: ' + e.message);
    }
  }

  async function send(bytes) {
    if (!channel || !device.gatt.connected) await openChannel();
    for (var i = 0; i < bytes.length; i += 100) {
      var part = new Uint8Array(bytes.slice(i, i + 100));
      if (channel.properties.write) await channel.writeValueWithResponse(part);
      else {
        await channel.writeValueWithoutResponse(part);
        await new Promise(function (r) { setTimeout(r, 30); });
      }
    }
  }

  /* ---------- receipt to ESC/POS ---------- */
  function clean(s) {
    return String(s || '').replace(/₦/g, 'N').replace(/[–—]/g, '-')
      .replace(/×/g, 'x').replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim();
  }
  function wrap(s, width) {
    var out = [], line = '';
    s.split(' ').forEach(function (w) {
      while (w.length > width) { if (line) { out.push(line); line = ''; } out.push(w.slice(0, width)); w = w.slice(width); }
      if (!line) line = w;
      else if (line.length + 1 + w.length <= width) line += ' ' + w;
      else { out.push(line); line = w; }
    });
    if (line) out.push(line);
    return out;
  }

  function build(box) {
    var out = [0x1B, 0x40]; /* reset */
    var width = cols();
    function raw(s) { for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i)); out.push(10); }
    function align(n) { out.push(0x1B, 0x61, n); }
    function text(s, center) {
      s = clean(s); if (!s) return;
      align(center ? 1 : 0); wrap(s, width).forEach(raw); align(0);
    }
    function pair(left, right) {
      left = clean(left); right = clean(right);
      if (!right) return text(left);
      if (left.length + right.length + 1 <= width) {
        raw(left + ' '.repeat(width - left.length - right.length) + right);
      } else {
        text(left);
        wrap(right, width).forEach(function (l) { raw(' '.repeat(width - l.length) + l); });
      }
    }
    function picture(el) {
      try {
        var w0 = el.naturalWidth || el.width, h0 = el.naturalHeight || el.height;
        if (!w0 || !h0) return;
        var max = paper() === 80 ? 240 : 192;
        var scale = Math.min(max / w0, max / h0, 1);
        var w = Math.floor(w0 * scale / 8) * 8, h = Math.floor(h0 * scale);
        if (!w || !h) return;
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        var g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
        g.imageSmoothingEnabled = false; g.drawImage(el, 0, 0, w, h);
        var d = g.getImageData(0, 0, w, h).data;
        var img = [0x1D, 0x76, 0x30, 0, w / 8, 0, h & 255, h >> 8];
        for (var y = 0; y < h; y++) for (var x = 0; x < w; x += 8) {
          var b = 0;
          for (var k = 0; k < 8; k++) {
            var i = (y * w + x + k) * 4;
            if (d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1 < 140) b |= 128 >> k;
          }
          img.push(b);
        }
        align(1); img.forEach(function (v) { out.push(v); }); align(0);
      } catch (e) { /* image from another site: skip it */ }
    }
    function walk(el) {
      var st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return;
      var tag = el.tagName;
      if (tag === 'BUTTON' || tag === 'SCRIPT' || tag === 'STYLE') return;
      if (tag === 'IMG' || tag === 'CANVAS') return picture(el);
      if (tag === 'HR') return raw('-'.repeat(width));
      if (tag === 'TR') {
        var cells = [].map.call(el.cells, function (c) { return clean(c.textContent); });
        if (cells.length === 1) return text(cells[0]);
        return pair(cells[0], cells.slice(1).filter(Boolean).join('  '));
      }
      var kids = [].slice.call(el.children);
      if (st.display === 'flex' && kids.length === 2) return pair(kids[0].textContent, kids[1].textContent);
      var center = st.textAlign === 'center', buffer = '';
      function flush() { text(buffer, center); buffer = ''; }
      el.childNodes.forEach(function (n) {
        if (n.nodeType === 3) buffer += n.textContent;
        else if (n.nodeType === 1) {
          if (n.tagName === 'BR') flush();
          else if (getComputedStyle(n).display === 'inline' && !n.querySelector('img,canvas,br') &&
                   n.tagName !== 'IMG' && n.tagName !== 'CANVAS') buffer += n.textContent;
          else { flush(); walk(n); }
        }
      });
      flush();
    }
    walk(box);
    out.push(10, 10, 10, 10);
    return out;
  }

  function currentReceipt() {
    for (var i = 0; i < BOXES.length; i++) {
      var el = document.getElementById(BOXES[i]);
      if (el && el.getClientRects().length && el.textContent.trim()) return el;
    }
    return null;
  }

  function printBytes(bytes, fallback) {
    queue = queue.then(function () { return send(bytes); }).catch(function (e) {
      channel = null;
      alert('Bluetooth printing failed: ' + e.message);
      if (fallback) fallback();
    });
    return queue;
  }

  /* Existing Print buttons call window.print(): use Bluetooth when a printer is chosen */
  window.print = function () {
    var box = currentReceipt();
    if (!box || !navigator.bluetooth || (!device && !saved())) return nativePrint();
    var bytes = build(box); /* read the receipt before the app closes it */
    function done() { window.dispatchEvent(new Event('afterprint')); }
    if (device) return void printBytes(bytes, nativePrint).then(done);
    choose(saved()).then(function (d) { use(d); printBytes(bytes, nativePrint).then(done); })
      .catch(function () { nativePrint(); });
  };

  /* ---------- small printer menu ---------- */
  function testBytes() {
    var s = '\x1B@WISE DECISION\nPrinter ready\n' + '-'.repeat(cols()) + '\n\n\n\n';
    return s.split('').map(function (c) { return c.charCodeAt(0); });
  }

  function addMenu() {
    var wrapEl = document.createElement('div');
    wrapEl.id = 'wd-bt';
    wrapEl.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:9000;font:13px system-ui;';
    var panel = document.createElement('div');
    panel.style.cssText = 'display:none;background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:8px;margin-bottom:6px;box-shadow:0 8px 24px rgba(0,0,0,.2);';
    function button(label, fn) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      b.style.cssText = 'display:block;width:100%;margin:3px 0;padding:8px 12px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;color:#0f172a;cursor:pointer;';
      b.onclick = function () { fn(b); };
      return b;
    }
    panel.appendChild(button('Connect printer', connect));
    panel.appendChild(button('Paper: ' + paper() + 'mm', function (b) {
      try { localStorage.setItem('wdBtPaper', paper() === 58 ? '80' : '58'); } catch (e) {}
      b.textContent = 'Paper: ' + paper() + 'mm';
    }));
    panel.appendChild(button('Test print', function () {
      if (!device) return alert('Connect a printer first.');
      printBytes(testBytes());
    }));
    panel.appendChild(button('Disconnect', function () {
      if (device && device.gatt.connected) device.gatt.disconnect();
      device = null; channel = null; remember('');
    }));
    var toggle = button('🖨️ Printer', function () {
      panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    });
    wrapEl.appendChild(panel); wrapEl.appendChild(toggle);
    document.body.appendChild(wrapEl);
    setInterval(function () { /* hide on the login screen */
      var auth = document.querySelector('.auth-wrapper');
      wrapEl.style.display = auth && auth.getClientRects().length ? 'none' : 'block';
    }, 1000);
  }

  restore();
  if (document.body) addMenu();
  else document.addEventListener('DOMContentLoaded', addMenu);
})();
