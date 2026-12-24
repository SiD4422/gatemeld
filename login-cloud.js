/* login-cloud.js — real e-mail accounts on the sign-in page. Active only when NXCloud.enabled; otherwise the local demo login is untouched.
 * After sign-in the app is entered exactly like before (sessionStorage 'lf_user'), with 'lf_cloud=1' marking a cloud account. */
(function () {
  'use strict';
  if (!window.NXCloud || !NXCloud.enabled) return;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var card = $('.card'); if (!card) return;
  function el(tag, a, kids) { var n = document.createElement(tag); Object.keys(a || {}).forEach(function (k) { if (k === 'text') n.textContent = a[k]; else if (k === 'class') n.className = a[k]; else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), a[k]); else n.setAttribute(k, a[k]); }); (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n; }

  /* hide the local-demo forms (kept in the page, only hidden) */
  ['.tabs', '#panel-login', '#panel-register'].forEach(function (s) { var n = $(s); if (n) n.hidden = true; });
  var root = el('div', { id: 'panel-cloud', class: 'cloud-panel' }); card.appendChild(root);
  var msgEl = null;

  function goApp(user) { sessionStorage.setItem('lf_user', user.name); sessionStorage.setItem('lf_cloud', '1'); var q = ''; try { q = NXDeepLink.consume(); } catch (e) {}
    var after = ''; try { after = sessionStorage.getItem('nx_after') || ''; sessionStorage.removeItem('nx_after'); } catch (e) {}
    if (after === 'challenges.html' || after === 'leaderboard.html') { location.replace(after); return; }   /* exact whitelist: never a URL taken from the query string */
    location.replace('simulator.html' + q); }
  function say(text, kind) { if (msgEl) { msgEl.textContent = text || ''; msgEl.className = 'form-msg ' + (kind || ''); } }
  function why(e) {
    var m = String((e && e.message) || ''), c = e && e.code;
    if (c === 'offline') return 'Can’t reach the server. Check your connection and try again.';
    if (c === 'duplicate') return 'An account with this e-mail already exists. Try signing in.';
    if (c === 'auth') return 'E-mail or password is incorrect.';
    if (/rate|too many|429/i.test(m)) return 'Too many attempts. Please wait a few minutes and try again.';
    if (/password/i.test(m)) return m.replace(/^AuthApiError:\s*/, '');
    if (/email/i.test(m) && /valid|invalid/i.test(m)) return 'Please enter a valid e-mail address.';
    return 'Something went wrong. Please try again.';
  }
  function field(id, label, type, ph, auto) { return el('div', { class: 'field' }, [el('label', { for: id, text: label }), el('input', { id: id, type: type, placeholder: ph || '', autocomplete: auto || 'off', spellcheck: 'false' })]); }
  function busy(b, on, text) { b.disabled = on; if (text) b.dataset.label = b.dataset.label || b.textContent, b.textContent = on ? text : b.dataset.label; }
  function showPw(ids) { return el('label', { class: 'show-pw' }, [el('input', { type: 'checkbox', onchange: function (e) { ids.forEach(function (i) { document.getElementById(i).type = e.target.checked ? 'text' : 'password'; }); } }), ' Show password']); }
  function guest() { return el('div', {}, [el('div', { class: 'divider', text: 'or' }), el('button', { class: 'btn-guest', type: 'button', text: 'Continue as Guest', onclick: function () { var g = $('#btn-guest'); if (g) g.click(); } }),
    el('p', { class: 'demo-note', text: 'Guests are not signed in: circuits stay on this device only. Sign in to save them to your account.' })]); }
  function legal() { return el('p', { class: 'demo-note' }, ['By creating an account you agree to the ', el('a', { href: 'terms.html', target: '_blank', rel: 'noopener', text: 'Terms' }), ' and the ', el('a', { href: 'privacy.html', target: '_blank', rel: 'noopener', text: 'Privacy Notice' }), '.']); }
  function oauth() {
    var list = (NXCloud.config.oauthProviders || []).filter(function (p) { return /^(google|azure|github)$/.test(p); }); if (!list.length) return null;
    var names = { google: 'Google', azure: 'Microsoft', github: 'GitHub' };
    return el('div', { class: 'oauth' }, list.map(function (p) { return el('button', { type: 'button', class: 'btn-guest', text: 'Continue with ' + names[p], onclick: function () { NXCloud.oauth(p).catch(function (e) { say(why(e), 'err'); }); } }); }).concat([el('div', { class: 'divider', text: 'or use e-mail' })]));
  }
  function tabs(cur) {
    return el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Account' }, [['signin', 'Sign in'], ['signup', 'Create account']].map(function (t) {
      return el('button', { class: 'tab' + (cur === t[0] ? ' active' : ''), type: 'button', role: 'tab', 'aria-selected': cur === t[0] ? 'true' : 'false', text: t[1], onclick: function () { view(t[0]); } }); }));
  }
  function msg() { msgEl = el('p', { class: 'form-msg', role: 'alert', 'aria-live': 'polite' }); return msgEl; }
  function submitOnEnter(box, btn) { box.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { e.preventDefault(); btn.click(); } }); }

  function view(name) {
    root.textContent = ''; root.dataset.view = name;
    if (name === 'signin') {
      var b = el('button', { class: 'btn-primary', type: 'button', text: 'Sign in →' });
      var box = el('div', {}, [tabs('signin'), oauth(), field('cl-email', 'E-mail', 'email', 'you@example.com', 'email'), field('cl-pass', 'Password', 'password', 'Your password', 'current-password'), showPw(['cl-pass']), msg(), b,
        el('p', { class: 'cloud-links' }, [el('button', { class: 'linkbtn', type: 'button', text: 'Forgot your password?', onclick: function () { view('forgot'); } })]), guest()]);
      root.appendChild(box); submitOnEnter(box, b);
      b.addEventListener('click', function () {
        var email = $('#cl-email').value.trim(), pw = $('#cl-pass').value; if (!email || !pw) return say('Enter your e-mail and password.', 'err');
        say(''); busy(b, true, 'Signing in…'); NXCloud.signIn(email, pw).then(goApp, function (e) { busy(b, false); say(why(e), 'err'); });
      });
      $('#cl-email').focus();
    } else if (name === 'signup') {
      var s = el('button', { class: 'btn-primary', type: 'button', text: 'Create account →' });
      var consent = el('label', { class: 'consent-row' }, [el('input', { type: 'checkbox', id: 'cl-consent' }), el('span', {}, ['I have read the ', el('a', { href: 'privacy.html', target: '_blank', rel: 'noopener', text: 'Privacy Notice' }), ' and accept the ', el('a', { href: 'terms.html', target: '_blank', rel: 'noopener', text: 'Terms' }), '.'])]);
      var sb = el('div', {}, [tabs('signup'), oauth(), field('cl-name', 'Your name', 'text', 'Shown in the app (optional)', 'name'), field('cl-email', 'E-mail', 'email', 'you@example.com', 'email'), field('cl-pass', 'Password', 'password', 'At least 8 characters', 'new-password'), field('cl-pass2', 'Repeat password', 'password', '', 'new-password'), showPw(['cl-pass', 'cl-pass2']), consent, msg(), s, legal()]);
      root.appendChild(sb); submitOnEnter(sb, s);
      s.addEventListener('click', function () {
        var email = $('#cl-email').value.trim(), pw = $('#cl-pass').value, name = $('#cl-name').value.trim();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return say('Please enter a valid e-mail address.', 'err');
        if (pw.length < 8) return say('Use a password of at least 8 characters.', 'err');
        if (pw !== $('#cl-pass2').value) return say('The two passwords do not match.', 'err');
        if (!$('#cl-consent').checked) return say('Please accept the Privacy Notice and Terms to continue.', 'err');
        say(''); busy(s, true, 'Creating…');
        NXCloud.signUp({ email: email, password: pw, name: name }).then(function (r) { if (r.signedIn) return NXCloud.user().then(goApp); view('check'); root.dataset.email = email; $('#panel-cloud .check-email strong').textContent = email; },
          function (e) { busy(s, false); say(why(e), 'err'); });
      });
      $('#cl-name').focus();
    } else if (name === 'check') {
      root.appendChild(el('div', { class: 'check-email', role: 'status' }, [el('h2', { text: 'Check your e-mail' }), el('p', {}, ['We sent a confirmation link to ', el('strong', { text: root.dataset.email || 'your address' }), '. Open it to finish creating your account, then sign in.']),
        el('button', { class: 'btn-primary', type: 'button', text: 'Back to sign in', onclick: function () { view('signin'); } })]));
    } else if (name === 'forgot') {
      var f = el('button', { class: 'btn-primary', type: 'button', text: 'Send reset link' });
      var fb = el('div', {}, [el('h2', { text: 'Reset your password' }), el('p', { class: 'demo-note', text: 'Enter your account e-mail. If it exists, we will send a link to choose a new password.' }), field('cl-email', 'E-mail', 'email', 'you@example.com', 'email'), msg(), f,
        el('p', { class: 'cloud-links' }, [el('button', { class: 'linkbtn', type: 'button', text: '← Back to sign in', onclick: function () { view('signin'); } })])]);
      root.appendChild(fb); submitOnEnter(fb, f);
      f.addEventListener('click', function () {
        var email = $('#cl-email').value.trim(); if (!email) return say('Enter your e-mail.', 'err'); busy(f, true, 'Sending…');
        NXCloud.resetPassword(email).then(function () { busy(f, false); say('If an account exists for that address, a reset link is on its way.', 'ok'); }, function (e) { busy(f, false); say(why(e), 'err'); });
      });
    } else if (name === 'reset') {
      var r = el('button', { class: 'btn-primary', type: 'button', text: 'Save new password' });
      var rb = el('div', {}, [el('h2', { text: 'Choose a new password' }), field('cl-pass', 'New password', 'password', 'At least 8 characters', 'new-password'), field('cl-pass2', 'Repeat password', 'password', '', 'new-password'), showPw(['cl-pass', 'cl-pass2']), msg(), r]);
      root.appendChild(rb); submitOnEnter(rb, r);
      r.addEventListener('click', function () {
        var pw = $('#cl-pass').value; if (pw.length < 8) return say('Use a password of at least 8 characters.', 'err'); if (pw !== $('#cl-pass2').value) return say('The two passwords do not match.', 'err');
        busy(r, true, 'Saving…'); NXCloud.setPassword(pw).then(function () { return NXCloud.user().then(goApp); }, function (e) { busy(r, false); say(why(e), 'err'); });
      });
      $('#cl-pass').focus();
    }
  }

    try { var note = sessionStorage.getItem('nx_notice'); if (note) { sessionStorage.removeItem('nx_notice'); setTimeout(function () { say(note, 'ok'); }, 0); } } catch (e) {}
  var recovering = /[?&]reset=1/.test(location.search) || /type=recovery/.test(location.hash);
  NXCloud.onAuth(function (ev) { if (ev === 'PASSWORD_RECOVERY') view('reset'); });
  NXCloud.user().then(function (u) { if (u && !recovering) goApp(u); else view(recovering ? 'reset' : 'signin'); }, function () { view('signin'); });
  view(recovering ? 'reset' : 'signin');
})();
