// Shows "close and login again" on open apps when you change meta/appVersion in Firebase.
(function () {
    var first;
    function show() {
        if (document.getElementById('wd-update')) return;
        var d = document.createElement('div');
        d.id = 'wd-update';
        d.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.8);display:flex;align-items:center;justify-content:center;padding:20px';
        d.innerHTML = '<div style="background:#fff;color:#0f172a;border-radius:14px;padding:24px;max-width:340px;text-align:center;border-top:10px solid #dc2626">' +
            '<div style="font-size:44px">⚠️</div><h2 style="margin:6px 0;color:#dc2626">IMPORTANT!</h2><p id="wd-update-msg" style="font-size:16px;font-weight:bold;white-space:pre-line">Please close the app and login again now.</p>' +
            '<button class="menu-btn btn-action-primary" style="justify-content:center;margin:0">Update now</button></div>';
        d.querySelector('button').onclick = function () {
            try { if (currentStoreId) logout(); } catch (e) {}
            location.reload();
        };
        document.body.appendChild(d);
        // optional: your own wording from meta/updateMessage
        firebase.database().ref('meta/updateMessage').once('value').then(function (s) {
            if (s.val()) d.querySelector('#wd-update-msg').textContent = s.val();
        });
    }
    window.addEventListener('load', function () {
        firebase.database().ref('meta/appVersion').on('value', function (s) {
            var v = s.val() || 0;
            if (first === undefined) first = v;
            else if (v !== first) show();
        });
    });
})();
