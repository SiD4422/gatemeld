/* account.js — account & data page (profile, download my data, trash, delete account). Cloud accounts only. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, a, kids) { var n = document.createElement(tag); Object.keys(a || {}).forEach(function (k) { if (k === 'text') n.textContent = a[k]; else if (k === 'class') n.className = a[k]; else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), a[k]); else n.setAttribute(k, a[k]); }); (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n; }
  function say(id, t, k) { var m = $(id); m.textContent = t || ''; m.className = 'msg ' + (k || ''); }
  function why(e) { return ({ offline: 'Can’t reach the server. Check your connection.', auth: 'Your sign-in has expired. Please sign in again.', invalid: 'That value is not allowed.' })[e && e.code] || 'Something went wrong. Please try again.'; }
  if (!window.NXCloud || !NXCloud.enabled) { $('acc-lead').textContent = ''; $('acc-off').hidden = false; return; }
  NXCloud.user().then(function (u) {
    if (!u) { location.replace('login.html'); return; }
    $('acc-lead').textContent = 'Signed in as ' + u.name; $('acc').hidden = false; $('acc-email').textContent = u.email; $('acc-name').value = u.name;
    NXCloud.profile().then(function (p) { if (p) { $('acc-role').textContent = p.role; if (p.display_name) $('acc-name').value = p.display_name; } }, function () { $('acc-role').textContent = '—'; });
    NXCloud.list().then(function (r) { $('acc-count').textContent = r.length + ' of 200'; }, function () { $('acc-count').textContent = 'unavailable'; });
    $('acc-save').addEventListener('click', function () {
      NXCloud.setName($('acc-name').value).then(function (n) { sessionStorage.setItem('lf_user', n); $('acc-lead').textContent = 'Signed in as ' + n; say('acc-msg', 'Name saved.', 'ok'); }, function (e) { say('acc-msg', e.code === 'invalid' ? e.message : why(e), 'err'); });
    });
    $('acc-export').addEventListener('click', function () {
      NXCloud.exportMyData().then(function (d) {
        var blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }), a = el('a', { href: URL.createObjectURL(blob), download: 'gatemeld-my-data.json' });
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000); say('acc-msg', 'Downloaded.', 'ok');
      }, function (e) { say('acc-msg', why(e), 'err'); });
    });
    function trash() {
      var host = $('acc-trash'); host.textContent = '…';
      NXCloud.list({ trash: true }).then(function (rows) {
        host.textContent = ''; if (!rows.length) { host.appendChild(el('p', { class: 'muted', text: 'Trash is empty.' })); return; }
        rows.forEach(function (r) { host.appendChild(el('div', { class: 'tr-item' }, [el('span', { text: r.name + ' — deleted ' + new Date(r.deleted_at).toLocaleDateString() }), el('span', { class: 'row' }, [
          el('button', { class: 'nx-btn', type: 'button', text: 'Restore', onclick: function () { NXCloud.restore(r.id).then(trash); } }),
          el('button', { class: 'nx-btn danger', type: 'button', text: 'Delete forever', onclick: function () { if (confirm('Delete “' + r.name + '” permanently?')) NXCloud.remove(r.id).then(trash); } })])])); });
      }, function () { host.textContent = 'Could not load the trash.'; });
    } trash();
    $('acc-out').addEventListener('click', function () { NXCloud.signOut().then(function () { sessionStorage.removeItem('lf_user'); sessionStorage.removeItem('lf_cloud'); location.replace('login.html'); }); });
    $('acc-confirm').addEventListener('input', function () { $('acc-del').disabled = $('acc-confirm').value.trim().toLowerCase() !== String(u.email).toLowerCase(); });
    $('acc-del').addEventListener('click', function () {
      if ($('acc-confirm').value.trim().toLowerCase() !== String(u.email).toLowerCase()) return;
      $('acc-del').disabled = true; say('acc-del-msg', 'Deleting…');
      NXCloud.deleteAccount().then(function () {
        ['lf_user', 'lf_cloud'].forEach(function (k) { sessionStorage.removeItem(k); });
        Object.keys(localStorage).forEach(function (k) { if (k === 'nx-auth' || k.indexOf('lf_cloud_pending_' + u.id) === 0 || k.indexOf('nx_import_done_' + u.id) === 0 || k.indexOf('nx_import_never_' + u.id) === 0) localStorage.removeItem(k); });
        sessionStorage.setItem('nx_notice', 'Your account and all its data were deleted.'); location.replace('login.html');
      }, function (e) { $('acc-del').disabled = false; say('acc-del-msg', why(e), 'err'); });
    });
  }, function () { $('acc-lead').textContent = 'Could not reach the server.'; });
})();
