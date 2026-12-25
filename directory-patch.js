// Wise Decision Business Directory: Settings tab + automatic listing (v1)
(function () {
  var CATS = ['Pharmacies','Supermarkets','Restaurants','Electronics','Phone dealers','Fashion','Wholesale businesses','Provision stores','General merchandise','Building materials','Other businesses'];
  var FIELDS = [['businessPhone','Business phone'],['whatsapp','WhatsApp'],['businessEmail','Business email'],['businessAddress','Street address'],['openingHours','Opening hours'],['website','Website (https://…)'],['logoUrl','Store logo']];
  var seen = null, admin = false;
  var $ = function (id) { return document.getElementById(id); };
  var db = function (p) { return firebase.database().ref(p); };
  var listing = function (sid) { return db('businessDirectory/listings/' + sid); };
  var slugify = function (s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); };
  var sidNow = function () { try { return currentStoreId || null; } catch (e) { return null; } };
  var read = function (p) { return db(p).once('value').then(function (s) { return s.val(); }).catch(function () { return null; }); };

  function category(type) {
    var t = String(type || '').toLowerCase();
    var map = [['pharm','Pharmacies'],['supermarket','Supermarkets'],['restaurant','Restaurants'],['phone','Phone dealers'],['electronic','Electronics'],['fashion','Fashion'],['wholesale','Wholesale businesses'],['provision','Provision stores'],['material','Building materials'],['general','General merchandise']];
    var hit = map.filter(function (m) { return t.indexOf(m[0]) > -1; })[0];
    return hit ? hit[1] : 'Other businesses';
  }
  // Only public-safe POS fields are read; never owner, staff or sales data.
  function source(sid) {
    var keys = ['businessName','storeType','phone','address','logo','profile'];
    return Promise.all(keys.map(function (k) { return read('stores/' + sid + '/' + k); })).then(function (v) {
      var o = {}; keys.forEach(function (k, i) { o[k] = v[i]; }); o.profile = o.profile || {}; return o;
    });
  }
  // Creates a basic listing once (name, category, town). Never overwrites, so no duplicates.
  function autoList(sid) {
    return source(sid).then(function (s) {
      if (!s.businessName) return;
      var p = s.profile;
      return listing(sid).transaction(function (cur) {
        if (cur) return;
        return { storeId: sid, businessName: s.businessName, category: category(s.storeType),
          slug: slugify(s.businessName) + '-' + slugify(sid), city: p.city || '', state: p.state || '', country: p.country || 'Nigeria',
          listingStatus: 'published', verificationStatus: 'unverified', createdAt: Date.now() };
      });
    });
  }

  function input(id, label, value) {
    var wrap = document.createElement('div');
    wrap.innerHTML = '<label class="wdsm-label"></label><input class="wdsm-input" type="text" id="wdsm-dir-' + id + '">';
    wrap.firstChild.textContent = label;
    wrap.lastChild.value = value || '';
    return wrap;
  }
  function render(card, sid) {
    Promise.all([read('businessDirectory/listings/' + sid), source(sid)]).then(function (r) {
      var l = r[0], s = r[1], p = s.profile;
      if (!l) { card.textContent = 'Your listing is not ready yet. Check that the business name is saved, then reopen Settings.'; seen = null; return; }
      var suspended = l.listingStatus === 'suspended';
      var url = new URL('directory/business/' + l.slug + '/', location.href).href;
      var posValue = { businessPhone: s.phone, whatsapp: p.whatsapp, businessEmail: p.email, businessAddress: s.address, website: p.website, logoUrl: s.logo };
      card.innerHTML = '<h3 class="wdsm-title">🌍 Business Directory & Online Visibility</h3>' +
        '<p class="wdsm-sub" id="wdsm-dir-state"></p>' +
        '<label class="wdsm-label"><input type="checkbox" id="wdsm-dir-on"> List my business publicly</label><div id="wdsm-dir-form"></div>' +
        '<button type="button" class="wdsm-btn" id="wdsm-dir-save">Save public profile</button>' +
        '<button type="button" class="wdsm-btn sec" id="wdsm-dir-copy">Copy profile link</button>' +
        '<a class="wdsm-btn sec" id="wdsm-dir-view" style="display:block;box-sizing:border-box;text-align:center;text-decoration:none" target="_blank" rel="noopener">View public page</a>' +
        '<p class="wdsm-sub" id="wdsm-dir-msg" style="margin-top:8px"></p>';
      $('wdsm-dir-state').textContent = suspended ? 'Suspended by Wise Decision.' : 'Status: ' + (l.listingStatus === 'published' ? 'Listed on Wise Decision' : 'Hidden') + '. Changes appear online after the next directory build (about 3 hours).';
      var on = $('wdsm-dir-on'); on.checked = l.listingStatus === 'published'; on.disabled = suspended;
      $('wdsm-dir-view').href = url;
      var form = $('wdsm-dir-form');
      form.innerHTML = '<label class="wdsm-label">Category</label><select class="wdsm-input" id="wdsm-dir-category">' + CATS.map(function (c) { return '<option>' + c + '</option>'; }).join('') + '</select>';
      $('wdsm-dir-category').value = l.category || 'Other businesses';
      [['description','Description'],['city','City'],['state','State'],['country','Country']].forEach(function (f) {
        form.appendChild(input(f[0], f[1], l[f[0]] || p[f[0]]));
      });
      var note = document.createElement('p');
      note.className = 'wdsm-sub'; note.style.marginTop = '16px';
      note.textContent = 'Tick only what the public may see. Use business contacts, not personal ones.';
      form.appendChild(note);
      FIELDS.forEach(function (f) {
        var box = document.createElement('label');
        box.className = 'wdsm-label';
        box.innerHTML = '<input type="checkbox" id="wdsm-dir-show-' + f[0] + '"> Show ' + f[1].split(' (')[0].toLowerCase();
        box.firstChild.checked = !!l[f[0]];
        form.appendChild(box);
        if (f[0] !== 'logoUrl') form.appendChild(input(f[0], f[1], l[f[0]] || posValue[f[0]]));
      });
      $('wdsm-dir-save').onclick = function () {
        var d = { businessName: s.businessName || l.businessName, category: $('wdsm-dir-category').value, updatedAt: Date.now() };
        ['description','city','state','country'].forEach(function (k) { d[k] = $('wdsm-dir-' + k).value.trim(); });
        FIELDS.forEach(function (f) {
          var v = f[0] === 'logoUrl' ? s.logo : $('wdsm-dir-' + f[0]).value.trim();
          d[f[0]] = $('wdsm-dir-show-' + f[0]).checked && v ? v : null;
        });
        if (!suspended) d.listingStatus = on.checked ? 'published' : 'hidden';
        listing(sid).update(d).then(function () { $('wdsm-dir-msg').textContent = '✅ Saved'; })
          .catch(function () { $('wdsm-dir-msg').textContent = 'Could not save. Check your connection and that you are the store Admin.'; });
      };
      $('wdsm-dir-copy').onclick = function () {
        navigator.clipboard.writeText(url).then(function () { $('wdsm-dir-msg').textContent = 'Link copied'; })
          .catch(function () { $('wdsm-dir-msg').textContent = url; });
      };
    });
  }

  setInterval(function () {
    if (!window.firebase || !firebase.apps.length) return;
    var sid = sidNow(), user = firebase.auth().currentUser;
    if (!sid || !user) { seen = null; admin = false; return; }
    if (seen !== sid) {
      seen = sid; admin = false;
      read('stores/' + sid + '/members/' + user.uid + '/role').then(function (role) {
        if (role !== 'Admin' || sidNow() !== sid) return;
        return autoList(sid).catch(function () {}).then(function () { admin = true; });
      });
    }
    var w = $('workspace-content'), card = $('wdsm-dir-card');
    if (card && (!admin || card.getAttribute('data-sid') !== sid)) { card.remove(); card = null; }
    if (!admin || card || !w || !w.querySelector('#settings-store-name')) return;
    card = document.createElement('div');
    card.id = 'wdsm-dir-card';
    card.setAttribute('data-wdsm-tab', 'directory');
    card.setAttribute('data-sid', sid);
    card.textContent = 'Loading your public profile…';
    w.appendChild(card);
    render(card, sid);
  }, 1000);
})();
