// ==================== WISE DECISION SUPER ADMIN NEW LOOK (v1) ====================
// Load LAST in app.html. Changes the look only: no button is moved or replaced, no data is written.
// To go back to the old look, remove its <script> line.
(function () {
    var V = '#super-admin-view';
    var HEAD = V + '>div>div:first-child';
    var BTNS = HEAD + '>div:last-child';
    var css = `
.app-container:has(${V}.active){max-width:none!important;width:100%!important;padding:0!important;margin:0!important}
${V},${V}>div{transform:none!important;animation:none!important;filter:none!important}
${V}{background:#eef6ff!important;min-height:100vh}
${V}>div{background:#eef6ff!important;color:#10233f!important;padding:20px!important}
${HEAD}{background:#fff!important;border:0!important;border-radius:22px!important;box-shadow:none!important;padding:18px!important}
${HEAD} h2{color:#0057d9!important}
${HEAD} p{color:#566783!important}
${BTNS}>button{margin:0!important;min-height:46px!important;border:0!important;border-radius:14px!important;background:#eef6ff!important;color:#10233f!important;box-shadow:none!important;font-weight:700!important;justify-content:flex-start!important;text-align:left!important}
${BTNS}>.btn-logout{background:#ffe4df!important;color:#8a1c0c!important}
${V}>div>div:nth-child(2){background:transparent!important;box-shadow:none!important;border:0!important;padding:0!important}
${V} .btn-action-primary,${V} button[onclick="loadSuperAdminDashboard()"]{background:#0057d9!important;box-shadow:none!important}
#wds-summary>div:first-child{grid-template-columns:repeat(auto-fit,minmax(145px,1fr))!important;gap:12px!important}
#wds-summary>div:first-child>div{border:0!important;border-radius:20px!important;padding:16px!important;background:#fff!important}
#wds-summary>div:first-child>div>div:nth-child(2){font-size:28px!important}
#wds-summary>div:first-child>div:nth-child(1){background:#cfe4ff!important}
#wds-summary>div:first-child>div:nth-child(2){background:#c9f7de!important}
#wds-summary>div:first-child>div:nth-child(3){order:-1;grid-column:1/-1;background:#0057d9!important;padding:26px!important;border-radius:26px!important}
#wds-summary>div:first-child>div:nth-child(3) div{color:#fff!important}
#wds-summary>div:first-child>div:nth-child(3)>div:nth-child(2){font-size:42px!important}
#wds-summary>div:first-child>div:nth-child(4){background:#ffd9d2!important}
#wds-summary>div:first-child>div:nth-child(5){background:#ffe8b0!important}
#wds-summary>div:nth-child(2){border:0!important;border-radius:22px!important;padding:18px!important}
#wds-summary [title^="Expected"]{background:#a9cbff!important}
#wds-summary [title^="Collected"]{background:#ffb020!important}
#wds-search{border:0!important;border-radius:14px!important;min-height:46px;background:#fff!important}
#wds-root button{border-radius:12px!important;min-height:42px}
#wds-chips button{border-radius:22px!important}
#wds-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(330px,100%),1fr));gap:14px;align-items:start}
#wds-list>div{margin:0!important;border-radius:22px!important;border-top:0!important;border-right:0!important;border-bottom:0!important;box-shadow:0 6px 18px #10233f12}
#wds-list>div:only-child{grid-column:1/-1}
#wdl-hello{font-size:22px;font-weight:800;color:#10233f;margin-bottom:10px}
#wdl-bar{display:none}
@media(min-width:900px){
 ${V}.active{padding-left:250px!important}
 ${HEAD}{position:fixed!important;top:0;bottom:0;left:0;width:250px;box-sizing:border-box;border-radius:0!important;margin:0!important;overflow-y:auto;display:block!important;z-index:50}
 ${BTNS}{display:flex!important;flex-direction:column!important;align-items:stretch!important;margin-top:16px}
 ${BTNS}>button{width:100%!important}
}
@media(max-width:899px){
 ${V}>div{padding:12px 12px 100px!important}
 ${HEAD}{display:block!important}
 ${HEAD} p{display:none}
 ${BTNS}{display:grid!important;grid-template-columns:1fr 1fr;gap:8px!important;margin-top:12px}
 ${BTNS}>button{width:100%!important}
 ${V}:not(.wdl-open) ${BTNS.replace(V, '')}>button:not(.btn-logout){display:none!important}
 #wds-list>div>div:last-child{display:grid!important;grid-template-columns:1fr 1fr}
 #wdl-bar{display:flex;position:fixed;left:0;right:0;bottom:0;background:#fff;padding:8px 8px calc(8px + env(safe-area-inset-bottom));box-shadow:0 -4px 16px #10233f1f;z-index:1000}
 #wdl-bar button{flex:1;min-height:48px;border:0;border-radius:14px;background:none;color:#40536f;font-weight:700;font-size:12px}
 #wdl-bar button:active{background:#0057d9;color:#fff}
 #wds-bulk-bar{bottom:90px!important}
}`;

    var style = document.createElement('style');
    style.id = 'wdl-style';
    style.textContent = css;
    document.head.appendChild(style);

    function go(id) {
        var el = document.getElementById(id);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function build(view) {
        var head = view.querySelector(':scope>div>div:first-child');
        if (head && !document.getElementById('wdl-hello')) {
            var hello = document.createElement('div');
            hello.id = 'wdl-hello';
            head.insertBefore(hello, head.firstChild);
        }
        if (!document.getElementById('wdl-bar')) {
            var bar = document.createElement('nav');
            bar.id = 'wdl-bar';
            [['🏠<br>Home', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); }],
             ['🏪<br>Stores', function () { go('wds-chips'); }],
             ['💳<br>Payments', function () { if (typeof wdpOpenPending === 'function') wdpOpenPending(); }],
             ['☰<br>More', function () { view.classList.toggle('wdl-open'); window.scrollTo({ top: 0, behavior: 'smooth' }); }]
            ].forEach(function (item) {
                var b = document.createElement('button');
                b.type = 'button';
                b.innerHTML = item[0];
                b.onclick = item[1];
                bar.appendChild(b);
            });
            view.appendChild(bar);
        }
    }

    function tick() {
        var view = document.getElementById('super-admin-view');
        if (!view || !view.classList.contains('active')) return;
        build(view);
        var h = new Date().getHours();
        var text = (h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening') + ' 👋';
        var hello = document.getElementById('wdl-hello');
        if (hello && hello.textContent !== text) hello.textContent = text;
        // fixes the doubled count, e.g. "Bin (5) (5)"
        view.querySelectorAll('#wds-chips button').forEach(function (b) {
            var clean = b.textContent.replace(/(\(\d+\)) \1$/, '$1');
            if (clean !== b.textContent) b.textContent = clean;
        });
    }
    setInterval(function () { try { tick(); } catch (e) { console.warn(e); } }, 700);
})();
