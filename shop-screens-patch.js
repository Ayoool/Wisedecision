// WISE DECISION: picture-card POS + inventory photos (v1). Load LAST, with defer.
// General stores only. Selling, stock and payment still run through the existing code.
// Photos: productPhotos/<storeId>/<productId> (outside stores/, so whole-store reads stay small)
(function () {
    'use strict';
    var photos = {}, category = 'All', lastSig = '';

    function $(s) { return document.querySelector('#workspace-content ' + s); }
    function items() { return inventoryCache[currentBranch] || {}; }
    function stockOf(p) { return Number(p.stock !== undefined ? p.stock : (p.stockQty || 0)) || 0; }
    function nameOf(p) { return p.name || p.productName || 'Item'; }
    function upp(p) { return Number(p.unitsPerPack) || 1; }
    function money(n) { return '₦' + Number(n || 0).toLocaleString(); }
    function r2(n) { return Math.round(n * 100) / 100; }
    function general() {   // other store types have their own screens
        return !document.body.className.match(/wdv-exclusive|supermarket/i);
    }

    var css = document.createElement('style');
    css.textContent =
        'body #workspace-content .pos-grid.wdx{grid-template-columns:minmax(0,1fr) !important}' +
        '@media(min-width:821px){body.wdl-pos #workspace-content .pos-grid.wdx{grid-template-columns:minmax(0,1fr) 390px !important}}' +
        '.wdx>div:first-child>:not(.wdx-keep):not(#wds-pos-bar),.wdx #wdl-results,.wdx #wdl-hint,#btn-unit-pack,#btn-unit-piece,.wdl-seg:has(#btn-unit-pack),.wdx table{display:none !important}' +
        '.wdx-cats{display:flex;gap:8px;overflow-x:auto;margin-bottom:12px}' +
        '.wdx-cats button,.wdx-line button{border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:8px;padding:7px 12px;cursor:pointer;white-space:nowrap}' +
        '.wdx-cats button.on,.wdx-line button.on{background:#0369a1;border-color:#0369a1;color:#fff}' +
        '.wdx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;max-height:62vh;overflow-y:auto}' +
        '.wdx-card{border:1px solid #e2e8f0;background:#fff;color:#0f172a;border-radius:12px;padding:8px;text-align:left;cursor:pointer}' +
        '.wdx-card:disabled{opacity:.5}' +
        '.wdx-pic{display:flex;align-items:center;justify-content:center;background:#e0f2fe center/contain no-repeat;color:#0369a1;font-weight:800;border-radius:8px}' +
        '.wdx-card .wdx-pic{height:105px;font-size:34px;margin-bottom:6px}' +
        '.wdx-line{border-bottom:1px solid #e2e8f0;padding:10px 0;font-size:13px}' +
        '.wdx-row{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}' +
        '.wdx-line input{width:60px;padding:6px;text-align:center}' +
        '.wdx-tag{display:inline-block;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:700;background:#dcfce7;color:#166534}' +
        '.wdx-tag.low{background:#ffedd5;color:#9a3412}.wdx-tag.out{background:#fee2e2;color:#991b1b}' +
        'table:has(#inventory-table-head) :is(th,td):is(:nth-child(2),:nth-child(6)){display:none}' +
        'table:has(#inventory-table-head) td{vertical-align:middle;font-size:13px}' +
        '.wdx-thumb{width:52px;height:52px;flex:none;border:0;cursor:pointer;font-size:18px}' +
        '@media(min-width:821px) and (max-height:800px){' +
        '.wdx-grid{grid-template-columns:repeat(auto-fill,minmax(125px,1fr));max-height:56vh}' +
        '.wdx-card{font-size:12px;padding:6px}.wdx-card .wdx-pic{height:72px;font-size:26px}' +
        '.wdx-line{padding:6px 0}.wdx-row{margin-bottom:3px}.wdx-line button{padding:4px 10px}.wdx-line input{padding:3px}' +
        'body.wdl-pos #workspace-content .pos-grid.wdx>div{padding:12px !important}' +
        'body.wdl-pos #workspace-content .pos-grid.wdx #wdp-pay-btn{padding:11px !important}' +
        'body.wdl-pos #workspace-content .pos-grid.wdx>div:nth-child(2)>div:nth-child(3){font-size:21px !important;padding:6px 0 !important;margin-bottom:6px !important}}';
    var T = 'table:has(#inventory-table-head)';
    css.textContent +=
        '#wdx-go{display:none}' +
        '@media(max-width:820px){' +
        '.wdx-grid{grid-template-columns:repeat(2,minmax(0,1fr));max-height:none}' +
        '#wdx-go{display:block;position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:900;padding:14px;border:0;border-radius:12px;background:#0369a1;color:#fff;font-weight:800;font-size:15px}' +
        '.wdx{padding-bottom:70px}' +
        T + '{display:block}' + T + ' thead{display:none}' + T + ' tbody{display:block}' +
        T + ' tr{display:flex;flex-wrap:wrap;gap:6px 14px;padding:12px;border-bottom:1px solid #cbd5e1}' +
        T + ' td:not(:nth-child(2)):not(:nth-child(6)){display:block;border:0;padding:0}' +
        T + ' td:first-child,' + T + ' td:last-child{width:100%}' +
        T + ' tr[id] td:nth-child(3)::before{content:"Cost "}' +
        T + ' tr[id] td:nth-child(4)::before{content:"Retail "}' +
        T + ' tr[id] td:nth-child(5)::before{content:"Wholesale "}' +
        T + ' tr[id] td:nth-child(8)::before{content:"Expiry "}}';
    document.head.appendChild(css);

    function tag(p) {
        var s = stockOf(p), low = p.lowStockThreshold != null ? Number(p.lowStockThreshold) : 5;
        return '<span class="wdx-tag' + (s <= 0 ? ' out' : s <= low ? ' low' : '') + '">' +
            (s <= 0 ? 'Out of stock' : escapeHtml(formatStockLabel(p))) + '</span>';
    }

    // ---------- photos ----------
    function paint(el, url) {
        if (!url) return;
        el.style.backgroundImage = 'url("' + url + '")';
        el.textContent = '';
    }
    function load(el) {
        var id = el.dataset.photo, key = currentStoreId + '/' + id;
        if (photos[key] !== undefined) return paint(el, photos[key]);
        firebase.database().ref('productPhotos/' + currentStoreId + '/' + id).once('value')
            .then(function (s) { photos[key] = s.val() || ''; paint(el, photos[key]); })
            .catch(function () {});
    }
    var seen = new IntersectionObserver(function (list) {
        list.forEach(function (e) { if (e.isIntersecting) { seen.unobserve(e.target); load(e.target); } });
    });
    function watchPhotos() {
        document.querySelectorAll('#workspace-content [data-photo]').forEach(function (el) { seen.observe(el); });
    }
    function pickPhoto(done) {
        var input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.onchange = function () {
            var img = new Image(), url = URL.createObjectURL(input.files[0]);
            img.onload = function () {
                var k = Math.min(1, 260 / Math.max(img.width, img.height));
                var c = document.createElement('canvas');
                c.width = Math.round(img.width * k);
                c.height = Math.round(img.height * k);
                var g = c.getContext('2d');
                g.fillStyle = '#fff';
                g.fillRect(0, 0, c.width, c.height);
                g.drawImage(img, 0, 0, c.width, c.height);
                URL.revokeObjectURL(url);
                done(c.toDataURL('image/jpeg', 0.72));
            };
            img.onerror = function () { alert('That file could not be opened as a picture.'); };
            img.src = url;
        };
        input.click();
    }
    function savePhoto(pid, data) {
        var sid = currentStoreId;
        firebase.database().ref('productPhotos/' + sid + '/' + pid).set(data)
            .then(function () {
                photos[sid + '/' + pid] = data;
                document.querySelectorAll('#workspace-content [data-photo="' + pid + '"]').forEach(function (el) { paint(el, data); });
            })
            .catch(function (e) { alert('Picture not saved: ' + e.message); });
    }

    // ---------- POS ----------
    function addProduct(id) {
        var p = items()[id], sel = $('#pos-product-select');
        if (!p || !sel) return;
        var qty = 1;
        if (p.soldByWeight) {
            qty = parseFloat(prompt('Quantity in ' + (p.weightUnit || 'Kg') + ':'));
            if (!(qty > 0)) return;
        }
        if (!Array.prototype.some.call(sel.options, function (o) { return o.value === id; })) sel.add(new Option(nameOf(p), id));
        sel.value = id;
        currentSaleUnit = upp(p) > 1 ? 'Piece' : 'Pack';
        onPosProductChange();
        $('#pos-qty').value = qty;
        // move this product's lines to the end, so it shows at the top of the cart
        currentCart = currentCart.filter(function (l) { return l.id !== id; })
            .concat(currentCart.filter(function (l) { return l.id === id; }));
        addToCart();
        var list = $('#wdx-cart');
        if (list) list.parentNode.scrollTop = 0;
    }

    function drawGrid(force) {
        var grid = $('#wdx-grid');
        if (!grid) return;
        var all = items(), q = ($('#pos-search-input').value || '').trim().toLowerCase();
        var cats = ['All'].concat(Array.from(new Set(Object.values(all).map(function (p) { return p.category; }).filter(Boolean))).sort());
        if (cats.indexOf(category) < 0) category = 'All';
        var ids = Object.keys(all).filter(function (id) {
            var p = all[id];
            return (category === 'All' || p.category === category) &&
                (!q || nameOf(p).toLowerCase().indexOf(q) > -1 || String(p.barcode || '') === q);
        });
        var sig = currentStoreId + currentBranch + currentCustomerType + category + q +
            ids.map(function (id) { return id + stockOf(all[id]) + all[id].price + all[id].piecePrice; }).join();
        if (!force && sig === lastSig && grid.childNodes.length) return;
        lastSig = sig;
        $('#wdx-cats').innerHTML = cats.map(function (c) {
            return '<button data-cat="' + escapeHtml(c) + '"' + (c === category ? ' class="on"' : '') + '>' + escapeHtml(c) + '</button>';
        }).join('');
        grid.innerHTML = ids.slice(0, 120).map(function (id) {
            var p = all[id];
            var price = upp(p) > 1 ? getPiecePrice(p, currentCustomerType) : wdcPackPrice(p, currentCustomerType);
            return '<div><button class="wdx-card" style="width:100%" data-add="' + escapeHtml(id) + '"' + (stockOf(p) <= 0 ? ' disabled' : '') + '>' +
                '<div class="wdx-pic" data-photo="' + escapeHtml(id) + '">' + escapeHtml(nameOf(p).charAt(0).toUpperCase()) + '</div>' +
                '<div>' + escapeHtml(nameOf(p)) + '</div><strong>' + money(price) + '</strong><br>' + tag(p) + '</button><div class="wdx-line wdx-cardqty" data-for="' + escapeHtml(id) + '"></div></div>';
        }).join('') || '<p>No products found.</p>';
        cardQty();
        watchPhotos();
    }

    function cardQty() {
        document.querySelectorAll('#workspace-content .wdx-cardqty').forEach(function (box) {
            var i = currentCart.length - 1;
            while (i >= 0 && currentCart[i].id !== box.dataset.for) i--;
            box.style.display = i < 0 ? 'none' : '';
            if (i < 0) { box.innerHTML = ''; return; }
            var l = currentCart[i], u = getUnitLabels(items()[l.id] || l);
            box.innerHTML = '<div style="text-align:center"><button data-step="' + i + '" data-by="-1" aria-label="Less">−</button> ' +
                '<input type="number" data-qty="' + i + '" value="' + l.qty + '" aria-label="Quantity"> ' +
                '<button data-step="' + i + '" data-by="1" aria-label="More">+</button><br><small>' +
                escapeHtml(l.saleUnit === 'Piece' ? u.baseName : l.saleUnit === 'Pack' ? u.bulkName : l.saleUnit) + '</small></div>';
        });
    }

    function setQty(i, qty) {
        var line = currentCart[i], p = items()[line.id];
        if (!(qty > 0)) return removeFromCart(i);
        var pieces = r2(line.saleUnit === 'Pack' ? qty * (line.unitsPerPack || 1) : qty);
        var others = currentCart.reduce(function (s, l, n) { return s + (n !== i && l.id === line.id ? l.piecesNeeded : 0); }, 0);
        if (p && others + pieces > stockOf(p)) { alert('Not enough stock for ' + line.name + '.'); return renderCart(); }
        line.qty = qty;
        line.piecesNeeded = pieces;
        line.total = r2(qty * line.price);
        renderCart();
    }

    function setPrice(i, price) {
        var line = currentCart[i];
        if (!(price > 0)) { alert('Enter a price above zero.'); return renderCart(); }
        var old = line.price;
        line.price = r2(price);
        line.total = r2(line.qty * line.price);
        line.override = true;
        if (typeof window.auditLog === 'function') {
            window.auditLog('price_override', line.name, 'POS price changed from ₦' + old + ' to ₦' + line.price + ' x' + line.qty,
                { oldPrice: old, newPrice: line.price, qty: line.qty, source: 'cart' });
        }
        renderCart();
    }

    function drawCart() {
        var box = $('#wdx-cart');
        if (!box) return;
        box.innerHTML = currentCart.map(function (l, i) {
            var p = items()[l.id], u = getUnitLabels(p || l), units = '';
            if (p && upp(p) > 1 && !p.soldByWeight) {
                units = '<div class="wdx-row" style="justify-content:flex-start">' + ['Piece', 'Pack'].map(function (k) {
                    return '<button data-unit="' + i + '" data-to="' + k + '"' + (l.saleUnit === k ? ' class="on"' : '') + '>' +
                        escapeHtml(k === 'Piece' ? u.baseName : u.bulkName) + '</button>';
                }).join('') + '</div>';
            }
            return '<div class="wdx-line"><div class="wdx-row"><strong>' + escapeHtml(l.name) + '</strong>' +
                '<button data-del="' + i + '" aria-label="Remove">✕</button></div>' + units +
                '<div class="wdx-row"><span>Price each ₦ <input type="number" min="0" step="any" style="width:100px" data-price="' + i + '" value="' + l.price + '" aria-label="Price each"></span>' +
                (l.override ? '<span class="wdx-tag low">Changed</span>' : '') + '</div>' +
                '<div class="wdx-row"><span><button data-step="' + i + '" data-by="-1">−</button> ' +
                '<input type="number" data-qty="' + i + '" value="' + l.qty + '" aria-label="Quantity"> ' +
                '<button data-step="' + i + '" data-by="1">+</button></span><strong>' + money(l.total) + '</strong></div></div>';
        }).reverse().join('') || '<p style="color:#64748b">Tap a product to add it.</p>';
        cardQty();
        var go = $('#wdx-go');
        if (go) go.textContent = 'View cart (' + currentCart.length + ')  ' +
            money(currentCart.reduce(function (s, l) { return s + l.total; }, 0));
    }

    // ---------- inventory ----------
    function decorateInventory() {
        if (!general()) return;
        document.querySelectorAll('#workspace-content #inventory-body tr[id^="inv-row-"]').forEach(function (tr) {
            var parts = tr.id.match(/^inv-row-(.+?)-(-.+|[^-]+)$/);
            if (!parts || tr.dataset.wdx) return;
            var p = (inventoryCache[parts[1]] || {})[parts[2]];
            if (!p) return;
            tr.dataset.wdx = '1';
            tr.cells[0].innerHTML = '<div style="display:flex;gap:10px;align-items:center">' +
                '<button class="wdx-pic wdx-thumb" title="Add or change picture" data-photo="' + escapeHtml(parts[2]) + '">📷</button>' +
                '<div><strong>' + escapeHtml(nameOf(p)) + '</strong><br><small>' + escapeHtml(p.category || '') + '</small></div></div>';
            tr.cells[6].innerHTML = tag(p);
        });
        watchPhotos();
    }

    // ---------- product form (same fields, clearer layout; saving is unchanged) ----------
    var again = null, pending = '', job = null;
    function preview(pid) {
        var box = document.getElementById('wdx-preview');
        if (!box) return;
        box.style.backgroundImage = '';
        box.textContent = '📷';
        box.dataset.photo = pid || '';
        if (pid) load(box);
    }
    function id(x) { return document.getElementById(x); }
    function label(input, text) {
        var group = id(input) && id(input).parentNode;
        var l = group && group.querySelector('label');
        if (l) l.textContent = text;
    }
    function formText() {
        if (!id('inv-name') || !general()) return;
        var one = id('inv-base-unit-name').value.trim() || 'Piece';
        var bulk = id('inv-bulk-unit-name').value.trim() || 'Pack';
        var per = parseInt(id('inv-units-per-pack').value) || 1;
        label('inv-cost-price', 'Cost of 1 ' + bulk + ' (₦)');
        label('inv-price', 'Retail price of 1 ' + bulk + ' (₦)');
        label('inv-wholesale-price', 'Wholesale price of 1 ' + bulk + ' (₦)');
        label('inv-piece-price', 'Retail price of 1 ' + one + ' (₦)');
        label('inv-piece-wholesale-price', 'Wholesale price of 1 ' + one + ' (₦)');
        label('inv-stock', 'How many ' + bulk + 's do you have?');
        label('inv-stock-packs', 'Full ' + bulk + 's in stock');
        label('inv-stock-loose', 'Loose ' + one + 's in stock');
        id('sell-in-pieces-block').style.display = per > 1 ? '' : 'none';
        var cost = Number(id('inv-cost-price').value) || 0;
        var lines = [[bulk, 'inv-price', cost], [bulk + ' wholesale', 'inv-wholesale-price', cost]];
        if (per > 1) lines.push([one, 'inv-piece-price', cost / per], [one + ' wholesale', 'inv-piece-wholesale-price', cost / per]);
        var hint = id('wdx-profit');
        if (hint) hint.innerHTML = !cost ? '' : lines.map(function (l) {
            var price = Number(id(l[1]).value);
            if (!price) return '';
            var gain = r2(price - l[2]);
            return '<div style="color:' + (gain < 0 ? '#b91c1c' : '#166534') + '">' + escapeHtml(l[0]) + ': ' +
                (gain < 0 ? 'loss of ' : 'profit of ') + money(Math.abs(gain)) + '</div>';
        }).join('');
    }
    function arrangeForm() {
        var modal = id('product-form-modal'), upp = id('inv-units-per-pack');
        if (!modal || !upp || !general()) return;
        if (!id('wdx-profit')) {
            id('inv-unit-preview').before(upp.closest('.form-group'));
            id('stock-simple-group').before(Object.assign(document.createElement('div'), { id: 'wdx-profit', style: 'font-size:12px;margin-bottom:10px' }));
            var more = document.createElement('button');
            more.type = 'button';
            more.id = 'wdx-more';
            more.className = 'menu-btn';
            more.textContent = 'Save & add another';
            more.style.cssText = 'justify-content:center';
            more.onclick = function () {
                again = { time: Date.now(), keep: ['inv-category', 'inv-base-unit-name', 'inv-bulk-unit-name'].map(function (x) { return [x, id(x).value]; }) };
                id('save-product-btn').click();
            };
            id('save-product-btn').parentNode.before(more);
            modal.addEventListener('input', formText);

            var pic = document.createElement('button');
            pic.type = 'button';
            pic.className = 'menu-btn';
            pic.innerHTML = '<span class="wdx-pic wdx-thumb" id="wdx-preview">📷</span> Add or change picture';
            pic.onclick = function () {
                pickPhoto(function (data) { pending = data; paint(id('wdx-preview'), data); });
            };
            id('inv-name').closest('.form-group').after(pic);
        }
        pending = '';
        job = null;
        preview(id('edit-product-id').value);
        id('wdx-more').style.display = id('edit-product-id').value ? 'none' : '';
        formText();
    }
    function attach(j, tries) {
        var pid = j.editId || Object.keys(inventoryCache[j.branch] || {}).find(function (k) {
            return !j.before[k] && nameOf(inventoryCache[j.branch][k]) === j.name;
        });
        if (pid) savePhoto(pid, j.data);
        else if (tries < 10) setTimeout(function () { attach(j, tries + 1); }, 600);
        else alert('The product was saved, but not its picture. Tap 📷 beside it in the list.');
    }
    function wrapForm() {
        var save = window.saveProduct;
        window.saveProduct = function () {
            job = null;
            if (pending) {
                var editId = id('edit-product-id').value;
                var branch = editId ? id('edit-product-branch').value : currentInventoryBranchFilter;
                var before = {};
                Object.keys(inventoryCache[branch] || {}).forEach(function (k) { before[k] = true; });
                job = { data: pending, editId: editId, branch: branch, before: before, name: id('inv-name').value.trim() };
            }
            return save.apply(this, arguments);
        };
        after('openAddProductModal', function () { again = null; arrangeForm(); });
        after('editProduct', arrangeForm);
        after('closeProductModal', function () {
            var next = again;
            again = null;
            if (job && !id('inv-name').value) {   // empty form means the save worked
                attach(job, 0);
                job = null;
                pending = '';
            }
            // the form is emptied only after a successful save, never by Cancel
            if (!next || Date.now() - next.time > 60000 || id('inv-name').value) return;
            setTimeout(function () {
                openAddProductModal();
                next.keep.forEach(function (k) { id(k[0]).value = k[1]; });
                formText();
                id('inv-name').focus();
            }, 100);
        });
    }

    // ---------- wiring ----------
    function setup() {
        var grid = $('.pos-grid'), search = $('#pos-search-input');
        if (!grid || !search || !general()) return;
        if (!$('#wdx-grid')) {
            grid.classList.add('wdx');
            var group = search.closest('.form-group');
            group.classList.add('wdx-keep');
            group.insertAdjacentHTML('afterend', '<div class="wdx-keep wdx-cats" id="wdx-cats"></div><div class="wdx-keep wdx-grid" id="wdx-grid"></div>');
            var table = $('#cart-body').closest('table');
            table.insertAdjacentHTML('afterend', '<div id="wdx-cart"></div>');
            grid.insertAdjacentHTML('beforeend', '<button type="button" class="wdx-keep" id="wdx-go"></button>');
            var unit = $('#btn-unit-pack');
            var label = unit && (unit.closest('.wdl-seg') || unit).previousElementSibling;
            if (label && label.tagName === 'SPAN') label.style.display = 'none';
            new MutationObserver(function () { drawGrid(); }).observe($('#pos-product-select'), { childList: true });
            drawCart();
        }
        drawGrid();
    }

    function after(name, fn) {
        var prev = window[name];
        if (typeof prev !== 'function') return;
        window[name] = function () {
            var result = prev.apply(this, arguments);
            fn.apply(this, arguments);
            return result;
        };
    }

    window.addEventListener('load', function () {
        wrapForm();
        after('renderCart', function () { drawCart(); drawGrid(); });
        after('renderInventoryTable', decorateInventory);
        after('filterInventoryTable', decorateInventory);
        after('setCustomerType', function (type) {   // reprice what is already in the cart
            var changed = false;
            currentCart.forEach(function (l) {
                var p = items()[l.id];
                if (!p || l.override || l.customerType === type) return;
                l.price = wdcDefaultPrice(p, l.saleUnit, type);
                l.customerType = type;
                l.total = r2(l.qty * l.price);
                changed = true;
            });
            if (changed) renderCart();
            drawGrid();
        });

        var ws = document.getElementById('workspace-content'), timer;
        new MutationObserver(function () { clearTimeout(timer); timer = setTimeout(setup, 120); })
            .observe(ws, { childList: true, subtree: true });

        ws.addEventListener('click', function (e) {
            var b = e.target.closest('button');
            if (!b) return;
            var d = b.dataset;
            if (b.id === 'wdx-go') $('#wdx-cart').scrollIntoView({ behavior: 'smooth', block: 'center' });
            else if (d.cat !== undefined) { category = d.cat; drawGrid(true); }
            else if (d.add) addProduct(d.add);
            else if (d.del !== undefined) removeFromCart(Number(d.del));
            else if (d.step !== undefined) setQty(Number(d.step), r2(currentCart[d.step].qty + Number(d.by)));
            else if (d.unit !== undefined) {
                var line = currentCart[d.unit];
                if (line.saleUnit !== d.to) {
                    toggleCartUnit(Number(d.unit));
                    if (line.saleUnit === d.to) { delete line.override; renderCart(); }
                }
            }
            else if (b.classList.contains('wdx-thumb')) {
                if (currentUserRole === 'Admin' || currentUserRole === 'Manager') pickPhoto(function (data) { savePhoto(d.photo, data); });
                else alert('Only the Admin or Manager can change pictures.');
            }
        });
        ws.addEventListener('change', function (e) {
            if (e.target.dataset.price !== undefined) setPrice(Number(e.target.dataset.price), parseFloat(e.target.value));
            else if (e.target.dataset.qty !== undefined) setQty(Number(e.target.dataset.qty), parseFloat(e.target.value));
        });
        ws.addEventListener('input', function (e) {
            if (e.target.id === 'pos-search-input') drawGrid();
        });
        // Enter in the search box adds the first match. Scanned barcodes (digits) are left to the scanner code.
        window.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' || e.target.id !== 'pos-search-input' || !$('#wdx-grid')) return;
            var q = e.target.value.trim(), first = $('#wdx-grid [data-add]:not(:disabled)');
            if (!q || /^\d{6,}$/.test(q) || !first) return;
            e.preventDefault();
            e.stopPropagation();
            addProduct(first.dataset.add);
        }, true);
        setup();
    });
})();
