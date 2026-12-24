/* cloud-ui.js — editor integration for cloud accounts (index.html). Does nothing unless NXCloud.enabled.
 * Presentation + wiring only: the simulation engine is untouched; circuit data always goes through NXCircuit.sanitize. */
(function () {
  'use strict';
  if (!window.NXCloud || !NXCloud.enabled) return;
  if (/[?&]embed=challenge(&|$)/.test(location.search)) return;   // the challenge page owns saving/submitting; the embedded editor stays plain
  var $ = function (id) { return document.getElementById(id); };
  var CAP = { circuits: 200 };
  var sync = null, me = null, applying = false, listCache = null;

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') n.textContent = attrs[k]; else if (k === 'class') n.className = attrs[k]; else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]); else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function toast(m) { if (window.NXUI && NXUI.toast) NXUI.toast(m); else setStatus(m); }
  function explain(e) {
    switch (e && e.code) {
      case 'offline': return 'You appear to be offline. Your changes are kept on this device and will sync when you are back online.';
      case 'auth': return 'Your sign-in has expired. Please sign in again.';
      case 'quota': return 'You have reached the limit of ' + CAP.circuits + ' saved circuits. Delete some in My circuits and try again.';
      case 'invalid': return 'This circuit is too large or not valid for cloud saving (limit 1,500 components, 6,000 wires, 3 MB).';
      case 'denied': return 'You are not allowed to do that.';
      case 'conflict': return 'This circuit was changed somewhere else.';
      case 'not_found': return 'That circuit no longer exists.';
      default: return 'Something went wrong. Please try again.';
    }
  }
  function when(iso) { try { return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return ''; } }

  /* ---------- generic modal ---------- */
  function modal(id, title, body, buttons, wide, stack) {
    var old = $(id); if (old) old.remove();
    var foot = el('div', { class: 'modal-footer' + (stack ? ' stack' : '') }, (buttons || []).map(function (b) { return el('button', { class: b.primary ? 'mb-ok' : 'mb-cancel', type: 'button', text: b.label, onclick: function () { if (b.close !== false) close(); if (b.fn) b.fn(); } }); }));
    var box = el('div', { class: 'modal' + (wide ? ' modal-wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id + '-t' }, [el('div', { class: 'modal-title', id: id + '-t', text: title }), el('div', { class: 'modal-body' }, [body]), foot]);
    var ov = el('div', { class: 'modal-overlay open', id: id }, [box]);
    function close() { ov.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape' && !(buttons || []).some(function (b) { return b.noEsc; })) close(); }
    document.addEventListener('keydown', esc); document.body.appendChild(ov);
    var f = ov.querySelector('button.mb-ok') || ov.querySelector('button'); if (f) f.focus();
    return { close: close, overlay: ov };
  }

  /* ---------- editor <-> sync bridge ---------- */
  function serialize() {
    return JSON.stringify([gates.map(function (g) { return [g.id, g.type, Math.round(g.x), Math.round(g.y), g.label || '', g.fallingEdge ? 1 : 0]; }), connections.map(function (c) { return [c.fromId, c.fromPin || 0, c.toId, c.toPin || 0]; })]);
  }
  function snapshot() {
    return { gates: gates.map(function (g) { var o = { id: g.id, type: g.type, x: g.x, y: g.y, label: g.label || '', value: g.type === 'INPUT' ? (g.value ? 1 : 0) : 0 }; if (g.type === 'T_FF' && g.fallingEdge) o.fallingEdge = true; return o; }),
             connections: connections.map(function (c) { return { fromId: c.fromId, fromPin: c.fromPin || 0, toId: c.toId, toPin: c.toPin || 0 }; }), nextId: nextId };
  }
  function apply(data) { applying = true; try { var r = loadCircuitSafely(data, { snapshot: true, fit: true }); if (!r.ok) { alert('Could not open this circuit: ' + r.error); return false; } return true; } finally { applying = false; } }

  /* ---------- sync pill ---------- */
  var pill = null;
  var SHORT = { local: 'Local', saved: 'Saved', saving: 'Saving…', dirty: 'Unsaved', offline: 'Offline', conflict: 'Conflict', error: 'Retry' };
  var LABEL = { local: 'Not in cloud', saved: 'Saved', saving: 'Saving…', dirty: 'Unsaved changes', offline: 'Offline — will sync', conflict: 'Conflict — choose', error: 'Not saved — retry' };
  function renderPill(s) {
    if (!pill) return;
    pill.dataset.state = s.status; pill.textContent = '';
    pill.appendChild(el('span', { class: 'sync-dot', 'aria-hidden': 'true' }));
        pill.appendChild(el('span', { class: 'full', text: LABEL[s.status] || s.status }));
    pill.appendChild(el('span', { class: 'short', text: SHORT[s.status] || s.status }));   /* narrow toolbars show the short word — never just a coloured dot */
    var detail = s.link ? '“' + s.link.name + '” · ' : '';
    pill.title = detail + (s.status === 'saved' && s.at ? 'Saved to your account at ' + new Date(s.at).toLocaleTimeString([], { timeStyle: 'short' }) : (s.error ? explain(s.error) : LABEL[s.status]));
    if (s.status === 'conflict') showConflict(s);
  }
  function buildPill() {
    var save = $('btn-save-named'); if (!save) return;
    pill = el('button', { class: 'tb-btn sync-pill', id: 'nx-sync', type: 'button', 'aria-live': 'polite', onclick: function () {
      var st = sync.state().status;
      if (st === 'conflict') showConflict(sync.state()); else if (st === 'offline' || st === 'error') sync.retryNow(); else openCircuits();
    } });
    save.parentNode.insertBefore(pill, $('btn-share'));
  }

  /* ---------- conflict dialog ---------- */
  function showConflict(s) {
    if ($('nx-conflict')) return; var c = s.conflict; if (!c) return;
    var body = el('div', {}, [
      el('p', { text: 'This circuit was saved from another device or tab after you opened it.' }),
      el('p', { class: 'cf-meta', text: 'Other version: ' + (c.remote && c.remote.gate_count !== undefined ? c.remote.gate_count : (c.remote.data.gates || []).length) + ' components, saved ' + when(c.remote.updated_at) + '.   Yours: ' + (c.mine.gates || []).length + ' components.' }),
      el('p', { text: 'Nothing has been overwritten. Choose what to keep:' })]);
    modal('nx-conflict', 'Which version do you want to keep?', body, [
      { label: 'Keep mine (replace theirs)', primary: true, noEsc: true, fn: function () { sync.resolve('mine').then(function () { toast('Saved your version.'); }, function (e) { if (e.code !== 'conflict') toast(explain(e)); }); } },
      { label: 'Use theirs (discard my changes)', noEsc: true, fn: function () { sync.resolve('theirs').then(function () { toast('Opened the other version.'); }, function (e) { toast(explain(e)); }); } },
      { label: 'Save mine as a copy', noEsc: true, fn: function () { sync.resolve('copy').then(function () { toast('Saved as a new circuit.'); }, function (e) { toast(explain(e)); }); } }], false, true);
  }

  /* ---------- Save (replaces the on-device save for signed-in users) ---------- */
  function doSave(name, desc) {
    return sync.save({ name: name, description: desc }).then(function (row) {
      if (row) toast('Saved to your account.'); else toast('Offline — saved on this device, will sync automatically.');
    }, function (e) { if (e.code !== 'conflict') toast(explain(e)); });
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('#save-ok'); if (!t || !me) return;
    e.stopImmediatePropagation(); e.preventDefault();
    var name = ($('save-name').value || '').trim(); if (!name) { $('save-name').focus(); return; }
    $('modal-save').classList.remove('open'); doSave(name.slice(0, 80), ($('save-desc').value || '').trim().slice(0, 300)); $('save-name').value = ''; $('save-desc').value = '';
  }, true);
  document.addEventListener('click', function (e) {
    if (!(e.target.closest && e.target.closest('#btn-save-named')) || !me) return;
    setTimeout(function () { var l = sync.state().link; if (l) { $('save-name').value = l.name; $('save-desc').value = l.description || ''; } $('save-name').focus(); $('save-name').select(); }, 0);
  });

  /* ---------- anything that replaces the circuit must detach the cloud link (else autosave would overwrite the cloud copy) ---------- */
  function beforeReplace() { var s = sync.state(); if (s.link && (s.status === 'dirty' || s.status === 'offline')) sync.save().catch(function () {}); }
  function afterReplace() { if (!applying) setTimeout(function () { sync.detach(); }, 0); }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('.tmpl-btn, #btn-new, #ce-bool'); if (!t || !me) return;
    if (t.id === 'ce-bool') return;
    beforeReplace(); afterReplace();
  }, true);
  var origLoad = window.loadCircuitSafely;
  window.loadCircuitSafely = function (raw, opts) {
    if (!me || applying) return origLoad.apply(this, arguments);
    beforeReplace(); var r = origLoad.apply(this, arguments); if (r && r.ok) afterReplace(); return r;
  };

  /* ---------- My circuits ---------- */
  function openCircuits() { $('modal-circuits').classList.add('open'); renderCircuits('cloud'); }
  document.addEventListener('click', function (e) {
    if (!(e.target.closest && e.target.closest('#btn-open-saved')) || !me) return;
    e.stopImmediatePropagation(); e.preventDefault(); openCircuits();
  }, true);

  function tabBtn(label, view, cur) { return el('button', { type: 'button', class: 'cl-tab' + (view === cur ? ' active' : ''), role: 'tab', 'aria-selected': view === cur ? 'true' : 'false', text: label, onclick: function () { renderCircuits(view); } }); }
  function renderCircuits(view) {
    var host = $('circuits-list'); host.textContent = '';
    host.appendChild(el('div', { class: 'cl-tabs', role: 'tablist' }, [tabBtn('My circuits', 'cloud', view), tabBtn('Trash', 'trash', view), tabBtn('On this device', 'local', view)]));
    var body = el('div', { class: 'cl-body' }, [el('p', { class: 'circuit-empty', text: 'Loading…' })]); host.appendChild(body);
    if (view === 'local') return renderLocal(body);
    NXCloud.list({ trash: view === 'trash' }).then(function (rows) {
      body.textContent = '';
      if (view === 'cloud') body.appendChild(el('p', { class: 'cl-count', text: rows.length + ' of ' + CAP.circuits + ' saved circuits' }));
      if (!rows.length) { body.appendChild(el('p', { class: 'circuit-empty', text: view === 'trash' ? 'Trash is empty. Deleted circuits stay here for 30 days.' : 'No circuits in your account yet. Use Save to add the current one.' })); return; }
      rows.forEach(function (r) { body.appendChild(cloudRow(r, view)); });
    }, function (e) { body.textContent = ''; body.appendChild(el('p', { class: 'circuit-empty', text: explain(e) })); body.appendChild(el('button', { class: 'nx-btn', type: 'button', text: 'Try again', onclick: function () { renderCircuits(view); } })); });
  }
  function btn(label, fn, cls) { return el('button', { type: 'button', class: 'ci-btn ' + (cls || ''), text: label, onclick: fn }); }
  function cloudRow(r, view) {
    var actions = view === 'trash'
      ? [btn('Restore', function () { NXCloud.restore(r.id).then(function () { toast('Restored.'); renderCircuits('trash'); }, function (e) { toast(explain(e)); }); }, 'load'),
         btn('Delete forever', function () { if (confirm('Delete “' + r.name + '” permanently? This cannot be undone.')) NXCloud.remove(r.id).then(function () { renderCircuits('trash'); }, function (e) { toast(explain(e)); }); }, 'del')]
      : [btn('Open', function () { openOne(r.id); }, 'load'),
         btn('History', function () { showHistory(r); }),
         btn('Rename', function () { var n = prompt('Rename circuit', r.name); if (n && n.trim()) NXCloud.rename(r.id, n.trim().slice(0, 80)).then(function () { var l = sync.state().link; if (l && l.id === r.id) sync.state().link.name = n.trim(); renderCircuits('cloud'); }, function (e) { toast(explain(e)); }); }),
         btn('Delete', function () { NXCloud.trash(r.id).then(function () { var l = sync.state().link; if (l && l.id === r.id) sync.detach(); toast('Moved to Trash (kept 30 days).'); renderCircuits('cloud'); }, function (e) { toast(explain(e)); }); }, 'del')];
    return el('div', { class: 'circuit-item' }, [el('div', { class: 'ci-info' }, [el('div', { class: 'ci-name', text: r.name }), r.description ? el('div', { class: 'ci-desc', text: r.description }) : null, el('div', { class: 'ci-meta', text: r.gate_count + ' components · ' + r.wire_count + ' wires · ' + when(r.updated_at) })]), el('div', { class: 'ci-actions' }, actions)]);
  }
  function openOne(id) {
    var s = sync.state(); if (s.link && (s.status === 'dirty')) sync.save().catch(function () {});
    sync.open(id).then(function () { $('modal-circuits').classList.remove('open'); toast('Opened from your account.'); }, function (e) { toast(explain(e)); });
  }
  function showHistory(r) {
    var host = el('div', {}, [el('p', { text: 'Loading…' })]);
    var m = modal('nx-history', 'Version history — ' + r.name, host, [{ label: 'Close' }]);
    NXCloud.versions(r.id).then(function (v) {
      host.textContent = '';
      host.appendChild(el('p', { class: 'cf-meta', text: 'The last 20 saved versions. Opening one puts it in the editor; it is only kept when you save.' }));
      if (!v.length) host.appendChild(el('p', { class: 'circuit-empty', text: 'No earlier versions yet — a version is stored each time the circuit changes.' }));
      v.forEach(function (x) { host.appendChild(el('div', { class: 'circuit-item' }, [el('div', { class: 'ci-info' }, [el('div', { class: 'ci-name', text: 'Version ' + x.version }), el('div', { class: 'ci-meta', text: when(x.saved_at) })]),
        btn('Open this version', function () {
          m.close(); var go = function () { return sync.openVersion(r.id, x.version).then(function () { $('modal-circuits').classList.remove('open'); toast('Opened version ' + x.version + '. Save to keep it.'); }); };
          (sync.state().link && sync.state().link.id === r.id ? Promise.resolve() : sync.open(r.id)).then(go).catch(function (e) { toast(explain(e)); });
        }, 'load')])); });
    }, function (e) { host.textContent = explain(e); });
  }

  /* ---------- circuits saved on this device (old local saves) ---------- */
  function localSets() {
    var out = [];
    for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^lf_circuits_/.test(k)) { try { var a = JSON.parse(localStorage.getItem(k)); if (Array.isArray(a) && a.length) out.push({ key: k, owner: k.replace('lf_circuits_', ''), items: a }); } catch (e) {} } }
    return out;
  }
  function renderLocal(body) {
    body.textContent = ''; var sets = localSets();
    if (!sets.length) { body.appendChild(el('p', { class: 'circuit-empty', text: 'Nothing is saved on this device.' })); return; }
    body.appendChild(el('p', { class: 'cf-meta', text: 'These circuits were saved in this browser before cloud accounts. Moving them copies them to your account; the originals stay here.' }));
    sets.forEach(function (s) {
      body.appendChild(el('div', { class: 'circuit-item' }, [el('div', { class: 'ci-info' }, [el('div', { class: 'ci-name', text: s.items.length + ' circuit' + (s.items.length === 1 ? '' : 's') + ' saved as “' + s.owner + '”' }), el('div', { class: 'ci-meta', text: s.items.map(function (i) { return i.name; }).slice(0, 4).join(', ') + (s.items.length > 4 ? '…' : '') })]),
        btn('Move to my account', function () { importSet(s, body); }, 'load')]));
    });
  }
  async function sha(s) { var b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return Array.prototype.map.call(new Uint8Array(b), function (x) { return x.toString(16).padStart(2, '0'); }).join('').slice(0, 40); }
  async function importSet(set, body) {
    var rows = [], skipped = 0;
    for (var i = 0; i < set.items.length; i++) {
      var it = set.items[i], raw; try { raw = typeof it.data === 'string' ? JSON.parse(it.data) : it.data; } catch (e) { skipped++; continue; }
      var r = NXCircuit.sanitize(raw, GATE_DEFS); if (!r.ok) { skipped++; continue; }
      rows.push({ client_id: 'local:' + await sha(String(it.name) + '|' + JSON.stringify(r.circuit)), name: String(it.name || 'Imported circuit').slice(0, 80) || 'Imported circuit', description: String(it.desc || it.description || '').slice(0, 300), data: r.circuit });
    }
    try {
      var existing = await NXCloud.list(); var room = Math.max(0, CAP.circuits - existing.length); var take = rows.slice(0, room), over = rows.length - take.length, added = 0;
      for (var j = 0; j < take.length; j += 20) added += await NXCloud.importMany(take.slice(j, j + 20));
      var dup = take.length - added;
      localStorage.setItem('nx_import_done_' + me.id, '1');
      toast('Moved ' + added + ' circuit' + (added === 1 ? '' : 's') + ' to your account' + (dup ? ' (' + dup + ' were already there)' : '') + (skipped ? ', ' + skipped + ' damaged skipped' : '') + (over ? ', ' + over + ' not moved (account limit)' : '') + '.');
      var b = $('nx-import-banner'); if (b) b.remove(); renderCircuits('cloud');
    } catch (e) { toast(explain(e)); }
  }
  function importBanner() {
    if (localStorage.getItem('nx_import_done_' + me.id) || localStorage.getItem('nx_import_never_' + me.id)) return;
    var sets = localSets(); var n = sets.reduce(function (a, s) { return a + s.items.length; }, 0); if (!n) return;
    banner('nx-import-banner', 'We found ' + n + ' circuit' + (n === 1 ? '' : 's') + ' saved on this device. Move ' + (n === 1 ? 'it' : 'them') + ' to your account so you can open ' + (n === 1 ? 'it' : 'them') + ' anywhere?', [
      { label: 'Review & move', primary: true, fn: function () { $('modal-circuits').classList.add('open'); renderCircuits('local'); } },
      { label: 'Not now' }, { label: 'Don’t ask again', fn: function () { localStorage.setItem('nx_import_never_' + me.id, '1'); } }]);
  }
  function banner(id, text, buttons) {
    var old = $(id); if (old) old.remove();
    var b = el('div', { class: 'nx-banner', id: id, role: 'region', 'aria-label': 'Notice' }, [el('span', { text: text })].concat(buttons.map(function (x) { return el('button', { type: 'button', class: 'nx-btn' + (x.primary ? ' primary' : ''), text: x.label, onclick: function () { b.remove(); if (x.fn) x.fn(); } }); })));
    var host = $('page-head'); host.parentNode.insertBefore(b, host);
  }

  /* ---------- start ---------- */
  NXCloud.user().then(function (u) {
    if (!u) {
      if (sessionStorage.getItem('lf_cloud') === '1') { sessionStorage.removeItem('lf_user'); sessionStorage.removeItem('lf_cloud'); try { NXDeepLink.stash(location.search); } catch (e) {} location.replace('login.html'); }
      else { buildGuestHint(); }
      return;
    }
    me = u; sessionStorage.setItem('lf_user', u.name); sessionStorage.setItem('lf_cloud', '1');
    sync = NXSync.create({ cloud: NXCloud, serialize: serialize, snapshot: snapshot, apply: apply, storage: localStorage, userId: u.id, onStatus: renderPill });
    window.NXSyncState = sync; buildPill(); renderPill(sync.state());
    try { sync.setAutosave(localStorage.getItem('nx_autosave') !== '0'); } catch (e) {}
    setInterval(function () { sync.tick(); }, 3000);
    window.addEventListener('online', function () { sync.retryNow(); });
    window.addEventListener('beforeunload', function (e) { var st = sync.state().status; if (st === 'dirty' || st === 'saving' || st === 'offline') { e.preventDefault(); e.returnValue = ''; } });
    NXCloud.onAuth(function (ev) { if (ev === 'SIGNED_OUT') { sessionStorage.removeItem('lf_user'); sessionStorage.removeItem('lf_cloud'); location.replace('login.html'); } });
    NXCloud.purgeTrash().catch(function () {});
    var d = sync.pending();
    if (d) banner('nx-draft-banner', 'You have unsaved changes to “' + d.name + '” from an earlier session (they could not be uploaded).', [
      { label: 'Restore & save', primary: true, fn: function () { sync.restoreDraft(d).then(function () { toast('Restored and saved.'); }, function (e) { if (e.code !== 'conflict') toast(explain(e)); }); } },
      { label: 'Discard', fn: function () { sync.discardPending(); } }]);
    importBanner();
  }, function () { /* offline at start: the editor still works; cloud features retry on demand */ });
  function buildGuestHint() {
    var save = $('btn-save-named'); if (!save || $('nx-sync')) return;
    var a = el('a', { class: 'tb-btn sync-pill', id: 'nx-sync', href: 'login.html', title: 'Sign in to save circuits to your account and open them anywhere', 'data-state': 'local' }, [el('span', { class: 'sync-dot', 'aria-hidden': 'true' }), el('span', { class: 'full', text: 'Sign in to save online' }), el('span', { class: 'short', text: 'Sign in' })]);
    save.parentNode.insertBefore(a, $('btn-share'));
  }
})();
