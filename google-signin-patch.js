// "Continue with Google" on the login screen. Load after email-auth-patch.js, with defer.
(function () {
    'use strict';

    function say(text, ok) { wdaeSetLoginMessage(text, ok); }

    function signIn() {
        var provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        // Must run directly from the tap, or the phone blocks the Google window
        firebase.auth().signInWithPopup(provider).then(function (result) {
            var user = result.user;
            var isNew = result.additionalUserInfo && result.additionalUserInfo.isNewUser;
            say('Signing in... loading your store', true);
            return wdaeResolveAllMemberships(user.uid, user.email).then(function (list) {
                if (list.length === 1) return wdaeCompleteLogin(list[0], {});
                if (list.length > 1) { say('Choose a store to continue.', true); return wdaeChooseStore(list, false); }
                // Not linked to any store. Remove a just-created account, so the owner can still add this email as staff
                var cleanup = isNew && !list.readFailed ? user.delete() : firebase.auth().signOut();
                return cleanup.catch(function () { return firebase.auth().signOut(); }).then(function () {
                    say(list.readFailed
                        ? 'Could not reach the server. Check your connection and try again.'
                        : 'This Google account is not linked to a store. Use the email your store owner added.', false);
                });
            });
        }).catch(function (e) {
            var code = (e && e.code) || '';
            if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return say('', false);
            if (code === 'auth/popup-blocked') return say('Your browser blocked the Google window. Allow pop-ups and try again.', false);
            if (code === 'auth/account-exists-with-different-credential') return say('Sign in with your email and password for this account.', false);
            say('Google sign-in failed: ' + (code || e.message), false);
        });
    }

    function addButton() {
        var register = document.getElementById('wdae-register-btn');
        if (!register || document.getElementById('wdg-btn')) return;
        var b = document.createElement('button');
        b.id = 'wdg-btn';
        b.type = 'button';
        b.className = 'menu-btn';
        b.style.cssText = 'width:100%; justify-content:center; background:#fff; color:#1f2937; border:1px solid #cbd5e1; margin-top:10px;';
        b.innerHTML = '<strong style="color:#4285f4; margin-right:8px;">G</strong> Continue with Google';
        b.onclick = signIn;
        register.parentNode.insertBefore(b, register);
    }

    window.addEventListener('load', function () {
        addButton();
        var view = document.getElementById('login-view');
        if (view) new MutationObserver(addButton).observe(view, { childList: true, subtree: true });
    });
})();
