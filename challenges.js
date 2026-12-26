/* challenges.js — the challenge page: pick a challenge, build the circuit in the embedded editor, Run Test (instant, in your browser),
 * Submit (the SERVER re-checks it; only that counts for the leaderboard and certificates). Works offline and as a guest (practice only). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  var store = NXProgress.create(window.localStorage), bank = null, byId = {}, ids = [], cur = null, filter = '', user = null, api = window.NXChallengesAPI, online = !!(api && api.available), certs = {}, profile = null, busy = false;
  var CUSTOM_ID = '__custom__', customChallenge = null, customEncoded = '', pendingSharedCircuit = null;
  var frame = $('cp-frame'), editor = null, lastDraft = '';

  function b64UrlEncodeJson(obj) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(obj)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64UrlDecodeJson(raw) {
    try {
      var s = String(raw || '').trim().replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      return JSON.parse(decodeURIComponent(escape(atob(s))));
    } catch (e) { return null; }
  }
  function buildCustomStarter(inputs, outputs) {
    var gates = [], id = 1;
    (inputs || []).forEach(function (lbl, i) {
      gates.push({ id: id++, type: 'INPUT', x: 60, y: 60 + i * 74, value: 0, label: lbl });
    });
    (outputs || ['F']).forEach(function (lbl, i) {
      gates.push({ id: id++, type: 'OUTPUT', x: 400, y: 80 + i * 74, label: lbl });
    });
    return { gates: gates, connections: [], nextId: id };
  }
  function normalizeCustomChallenge(spec) {
    if (!spec || typeof spec !== 'object' || !Array.isArray(spec.inputs) || !spec.inputs.length || spec.inputs.length > 5) return null;
    if (!Array.isArray(spec.outputs) || !spec.outputs.length || spec.outputs.length > 2) return null;
    if (!Array.isArray(spec.truthTable) || !spec.truthTable.length || spec.truthTable.length > 32) return null;
    var inputs = spec.inputs.map(function (x) { return String(x || '').trim().slice(0, 12); }).filter(Boolean);
    var outputs = spec.outputs.map(function (x) { return String(x || '').trim().slice(0, 12); }).filter(Boolean);
    if (inputs.length !== spec.inputs.length || outputs.length !== spec.outputs.length) return null;
    var tt = [];
    for (var i = 0; i < spec.truthTable.length; i++) {
      var r = spec.truthTable[i];
      if (!r || !Array.isArray(r.in) || !Array.isArray(r.out) || r.in.length !== inputs.length || r.out.length !== outputs.length) return null;
      tt.push({ in: r.in.map(function (b) { return b ? 1 : 0; }), out: r.out.map(function (b) { return b ? 1 : 0; }) });
    }
    var gl = spec.gateLimit ? Math.max(1, Math.min(200, Number(spec.gateLimit) || 0)) : undefined;
    var ch = {
      id: CUSTOM_ID,
      title: String(spec.title || 'Custom Truth-Table Lab').slice(0, 80),
      description: String(spec.description || 'Build a combinational circuit whose truth table matches every expected row.').slice(0, 400),
      tier: 'bronze',
      topic: 'Custom Lab',
      inputs: inputs,
      outputs: outputs,
      truthTable: tt,
      starter: buildCustomStarter(inputs, outputs)
    };
    if (gl) ch.gateLimit = gl;
    return ch;
  }
  function extractUrlParams() {
    var qs = new URLSearchParams(location.search || '');
    var rawHash = (location.hash || '').replace(/^#/, '');
    var hashParts = rawHash ? rawHash.split('&') : [];
    var chalFromHash = '', circuitFromHash = '';
    hashParts.forEach(function (part) {
      var eq = part.indexOf('=');
      if (eq === -1 && !chalFromHash) { chalFromHash = part; }
      else if (eq > 0) {
        var k = part.slice(0, eq), v = part.slice(eq + 1);
        if ((k === 'chal' || k === 'id') && !chalFromHash) chalFromHash = decodeURIComponent(v);
        if (k === 'circuit' && !circuitFromHash) circuitFromHash = decodeURIComponent(v);
      }
    });
    var customRaw = qs.get('custom');
    var circuitRaw = circuitFromHash || qs.get('circuit');
    return { chalId: chalFromHash, circuitB64: circuitRaw, customRaw: customRaw };
  }
  function decodeCircuitString(rawInput) {
    var s = String(rawInput || '').trim();
    if (!s) return null;
    if (s.indexOf('circuit=') !== -1) {
      var m = /[?&#]circuit=([^&#]+)/.exec(s);
      if (m) s = decodeURIComponent(m[1]);
    }
    var fixed = s.replace(/ /g, '+');
    var dec = (window.NXDeepLink && NXDeepLink.decodeCircuit) ? NXDeepLink.decodeCircuit(fixed) : b64UrlDecodeJson(fixed);
    if (!dec) dec = b64UrlDecodeJson(s);
    if (!dec) return null;
    if (window.NXCircuit && typeof NXCircuit.sanitize === 'function' && typeof GATE_DEFS !== 'undefined') {
      var san = NXCircuit.sanitize(dec, GATE_DEFS);
      if (!san.ok) return null;
      return san.circuit;
    }
    return dec;
  }

  function esc(x) { return String(x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function say(id, text, kind) { var m = $(id); if (!m) return; m.textContent = text || ''; m.className = (m.className.split(' ').filter(function (c) { return c !== 'err' && c !== 'ok'; }).join(' ') + (kind ? ' ' + kind : '')).trim(); }
  function diffOf(t) {
    if (t === 'bronze') return { label: 'Easy', cls: 'easy' };
    if (t === 'silver') return { label: 'Medium', cls: 'medium' };
    if (t === 'gold') return { label: 'Hard', cls: 'hard' };
    return { label: t ? t[0].toUpperCase() + t.slice(1) : '', cls: t || 'none' };
  }
  function chip(t) { var d = diffOf(t); return el('span', 'tier-chip ' + d.cls, d.label); }
  function pts(t) { return bank.points[t]; }
  function solvedLocally(id) { return !!store.get(id); }
  function status(id) { var r = store.get(id); return r ? (r.verified ? 'Verified ✓' : (r.pending ? 'Solved · waiting to verify' : 'Solved (practice)')) : 'Not solved'; }

  /* ---------- sequential unlock state ---------- */
  var sequentialMode = false;
  try {
    var savedSeq = localStorage.getItem('nx_chal_seq');
    if (savedSeq !== null) sequentialMode = savedSeq === '1';
  } catch (e) {}

  function isUnlocked(id) {
    if (id === CUSTOM_ID) return true;
    if (!sequentialMode) return true;
    var idx = ids.indexOf(id);
    if (idx <= 0) return true; // #1 always unlocked
    if (solvedLocally(id)) return true; // already solved
    return solvedLocally(ids[idx - 1]); // preceding challenge solved
  }

  /* ---------- progress header ---------- */
  function renderProgress() {
    var verified = store.verifiedCount(ids), solved = store.count(ids), total = ids.length, counted = online && user ? verified : solved;
    var tier = NXProgress.tierFor(counted, total), nxt = NXProgress.next(counted, total);
    $('cp-count').textContent = counted + ' / ' + total + ' solved' + (online && user ? ' (verified by the server)' : '');
    $('cp-bar').style.width = Math.round(100 * counted / Math.max(1, total)) + '%';
    var t = $('cp-tier'); t.textContent = ''; t.appendChild(tier ? chip(tier) : el('span', 'tier-chip none', 'No level yet'));
    $('cp-next').textContent = nxt ? 'Next milestone: ' + nxt.tier[0].toUpperCase() + nxt.tier.slice(1) + ' — solve ' + nxt.need + ' more' : 'You have solved every challenge!';
    var unl = $('cp-unlocked-count');
    if (unl) {
      var numUnlocked = ids.filter(isUnlocked).length;
      unl.textContent = numUnlocked + ' / ' + total + ' unlocked';
    }
    renderCerts(verified, total);
  }
  function renderList() {
    var ul = $('cp-list'); ul.textContent = '';
    ids.forEach(function (id, idx) {
      var c = byId[id]; if (filter && c.tier !== filter) return;
      var unlocked = isUnlocked(id);
      var isSolved = solvedLocally(id);
      var num = idx + 1;
      var li = el('li'), b = el('button'); b.type = 'button'; b.dataset.id = id;
      if (id === cur) b.setAttribute('aria-current', 'true');
      if (!unlocked) b.className = 'locked';

      b.appendChild(el('span', 'ch-num', '#' + num));
      b.appendChild(chip(c.tier));
      b.appendChild(el('span', 'ch-title', c.title));

      if (!unlocked) {
        var lk = el('span', 'st locked');
        lk.innerHTML = '<svg class="nx-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:12px;height:12px;display:inline-block;vertical-align:-1px;margin-right:2px"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>Locked';
        b.appendChild(lk);
      } else {
        b.appendChild(el('span', 'st' + (isSolved ? ' ok' : ''), isSolved ? '✓ Solved' : 'Not solved'));
      }
      b.addEventListener('click', function () { select(id); });
      li.appendChild(b); ul.appendChild(li);
    });
  }

  /* ---------- certificates (server-issued; guests cannot have verified ones) ---------- */
  function renderCerts(verified, total) {
    var box = $('cp-certs'); box.textContent = '';
    if (!online) { box.appendChild(el('p', 'ch-note', 'Certificates need online accounts, which are not enabled on this site.')); return; }
    if (!user) { box.appendChild(el('p', 'ch-note', 'Sign in and submit your solutions to earn a verifiable certificate.')); return; }
    var any = false;
    [['bronze', NXProgress.BRONZE_AT], ['silver', NXProgress.SILVER_AT], ['gold', total]].forEach(function (p) {
      var tier = p[0], need = p[1], have = certs[tier];
      if (have) { any = true; var row = el('div'); row.appendChild(chip(tier)); var d = el('button', 'nx-btn', 'Download PDF'); d.type = 'button'; d.addEventListener('click', function () { makePdf(have); }); row.appendChild(d);
        var li = el('a', 'nx-btn', 'Add to LinkedIn'); li.href = NXCert.linkedinUrl(have); li.target = '_blank'; li.rel = 'noopener noreferrer'; row.appendChild(li);
        var v = el('a', 'nx-btn', 'Verification link'); v.href = NXCert.verifyUrl(have.id); v.target = '_blank'; v.rel = 'noopener'; row.appendChild(v); box.appendChild(row); }
      else if (verified >= need) { any = true; var g = el('button', 'nx-btn primary', 'Get my ' + tier + ' certificate'); g.type = 'button'; g.addEventListener('click', function () { askName(tier); }); box.appendChild(g); }
    });
    if (!any) box.appendChild(el('p', 'ch-note', 'Your first certificate (Bronze) unlocks after ' + NXProgress.BRONZE_AT + ' server-verified challenges.'));
  }
  function titles() { var t = {}; ids.forEach(function (i) { t[i] = byId[i].title; }); return t; }
  function makePdf(cert) { say('cp-cert-msg', 'Preparing the PDF…'); NXCert.download(cert, titles()).then(function () { say('cp-cert-msg', 'Certificate downloaded.', 'ok'); }, function (e) { say('cp-cert-msg', e.message || 'Could not create the PDF.', 'err'); }); }
  function askName(tier) {
    var back = el('div', 'ch-modal'), card = el('div'); back.setAttribute('role', 'dialog'); back.setAttribute('aria-modal', 'true'); back.setAttribute('aria-label', 'Name on the certificate');
    card.appendChild(el('h2', '', 'Name on your ' + tier + ' certificate')); card.appendChild(el('p', 'ch-note', 'Type your name exactly as it should be printed. It cannot be changed afterwards, and GateMeld (by Nodexi) does not check identity. Use letters from the Latin alphabet (accents are fine): the PDF cannot print other scripts.'));
    var inp = el('input'); inp.type = 'text'; inp.maxLength = 60; inp.value = (profile && profile.display_name) || (user && user.name) || ''; inp.setAttribute('aria-label', 'Name'); inp.style.cssText = 'width:100%;height:42px;padding:0 12px;border:1px solid var(--nx-border-strong);border-radius:8px;background:var(--nx-surface);color:var(--nx-text);font:400 15px var(--nx-font)'; card.appendChild(inp);
    var msg = el('p', 'ch-msg'); msg.setAttribute('role', 'alert'); card.appendChild(msg);
    var ok = el('button', 'nx-btn primary', 'Issue certificate'), no = el('button', 'nx-btn', 'Cancel'); ok.type = no.type = 'button'; var row = el('div', 'cp-actions'); row.appendChild(ok); row.appendChild(no); card.appendChild(row); back.appendChild(card); document.body.appendChild(back); inp.focus(); inp.select();
    function end() { back.remove(); document.removeEventListener('keydown', onKey); } function onKey(e) { if (e.key === 'Escape') end(); } document.addEventListener('keydown', onKey); no.addEventListener('click', end);
    ok.addEventListener('click', function () {
      var name = inp.value.trim(); if (!NXCert.canPrintName(name)) { msg.textContent = 'Please use Latin letters only (1–60 characters) so the PDF can print your name.'; msg.className = 'ch-msg err'; return; }
      ok.disabled = true; msg.textContent = 'Issuing…'; msg.className = 'ch-msg';
      api.issueCertificate(tier, name).then(function (c) { c.tier = c.tier || tier; certs[tier] = c; end(); renderProgress(); makePdf(c); }, function (e) { ok.disabled = false; msg.textContent = /not eligible/i.test(e.message) ? 'The server does not yet count enough verified challenges for this level.' : (e.code === 'offline' ? 'You appear to be offline.' : 'Could not issue the certificate. Please try again.'); msg.className = 'ch-msg err'; });
    });
  }

  /* ---------- the selected challenge ---------- */
  function select(id, sharedOverride) {
    var c = byId[id]; if (!c) return;
    saveDraft(); cur = id;
    var isCustom = (id === CUSTOM_ID);
    try {
      if (!isCustom) {
        history.replaceState(null, '', '#' + id);
        localStorage.setItem('nx_chal_last', id);
      }
    } catch (e) {}
    var box = $('cp-detail'); box.textContent = '';
    var idx = ids.indexOf(id);
    var num = idx + 1;
    var unlocked = isUnlocked(id);

    var h2 = el('h2', '', isCustom ? ('Custom Lab · ' + c.title) : ('#' + num + ' · ' + c.title)); box.appendChild(h2);
    var meta = el('p', 'ch-note');
    meta.appendChild(chip(c.tier));
    meta.appendChild(document.createTextNode(isCustom ? '  Custom Truth-Table Challenge · Local verification' : ('  ' + c.topic + ' · ' + pts(c.tier) + ' pts')));
    box.appendChild(meta);

    if (!unlocked) {
      var prevId = ids[idx - 1];
      var prevTitle = byId[prevId] ? byId[prevId].title : ('#' + idx);
      var card = el('div', 'cp-lock-card');
      card.innerHTML = '<svg class="nx-i lock-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>' +
        '<h3>Challenge #' + num + ' is Locked</h3>' +
        '<p>Solve <b>#' + idx + ' ' + esc(prevTitle) + '</b> first to unlock this challenge.</p>';
      var goBtn = el('button', 'nx-btn primary', 'Go to Challenge #' + idx + ' ▶');
      goBtn.type = 'button';
      goBtn.addEventListener('click', function () { select(prevId); });
      card.appendChild(goBtn);
      box.appendChild(card);
      if (editor) editor.load({ gates: [], connections: [], nextId: 1 });
      renderList();
      return;
    }

    var d = el('div', 'cp-desc'); c.description.split('\n').forEach(function (l) { if (l.trim()) d.appendChild(el('p', '', l)); }); box.appendChild(d);
    var ul = el('ul', 'cp-cons'); ul.appendChild(el('li', '', 'Inputs: ' + (c.inputs.join(', ') || '— (just the Clock)') + '  ·  Outputs: ' + c.outputs.join(', ')));
    if (c.gateLimit) ul.appendChild(el('li', '', 'At most ' + c.gateLimit + ' gate' + (c.gateLimit === 1 ? '' : 's') + ' (Input, Output and Clock do not count).'));
    if (c.allowedTypes) ul.appendChild(el('li', '', 'Allowed parts: ' + c.allowedTypes.join(', ')));
    if (c.maxDepth) ul.appendChild(el('li', '', 'No path may pass through more than ' + c.maxDepth + ' gates in a row.'));
    if (c.sequence || c.waveform) ul.appendChild(el('li', '', 'Sequential: keep the Clock gate and drive your flip-flops from it. Tests apply the inputs and then clock the circuit for you.'));
    ul.appendChild(el('li', '', c.truthTable ? (c.truthTable.length + ' test case' + (c.truthTable.length === 1 ? '' : 's')) : (c.sequence ? c.sequence.length + ' clocked test steps' : 'waveform shape test'))); box.appendChild(ul);
    var act = el('div', 'cp-actions'); act.id = 'cp-actions';
    var btns = [['cp-run', 'Run Test', 'nx-btn primary']];
    if (!isCustom) btns.push(['cp-submit', 'Submit Challenge', 'nx-btn']);
    btns.push(['cp-reset', 'Reset to starter', 'nx-btn']);
    btns.push(['cp-share-sol', 'Share #circuit=', 'nx-btn']);
    btns.push(['cp-load-sol', 'Load #circuit=', 'nx-btn']);
    btns.forEach(function (b) { var x = el('button', b[2], b[1]); x.type = 'button'; x.id = b[0]; act.appendChild(x); });
    if (!isCustom && idx < ids.length - 1 && solvedLocally(id)) {
      var nextId = ids[idx + 1];
      var nextBtn = el('button', 'nx-btn cp-next-btn', 'Next: #' + (idx + 2) + ' ' + byId[nextId].title + ' ▶');
      nextBtn.type = 'button'; nextBtn.id = 'cp-next-btn';
      nextBtn.addEventListener('click', function () { select(nextId); });
      act.appendChild(nextBtn);
    }
    box.appendChild(act);
    var s = el('p', 'cp-sum'); s.id = 'cp-sum'; s.setAttribute('role', 'status'); s.setAttribute('aria-live', 'polite'); box.appendChild(s); var r = el('div', 'cp-res'); r.id = 'cp-res'; box.appendChild(r);
    $('cp-run').addEventListener('click', function () { run(); });
    if ($('cp-submit')) $('cp-submit').addEventListener('click', submit);
    $('cp-reset').addEventListener('click', reset);
    $('cp-share-sol').addEventListener('click', shareChallengeCircuit);
    $('cp-load-sol').addEventListener('click', promptLoadCircuit);
    loadCircuit(sharedOverride); renderList();
    if (sharedOverride) { setTimeout(function () { check(); }, 120); }
  }
  function shareChallengeCircuit() {
    if (!editor) return;
    var c = editor.getCircuit();
    var enc = (window.NXDeepLink && NXDeepLink.encodeCircuit) ? NXDeepLink.encodeCircuit(c) : b64UrlEncodeJson(c);
    var url = location.origin + location.pathname + (cur === CUSTOM_ID && customEncoded ? '?custom=' + encodeURIComponent(customEncoded) + '#circuit=' + encodeURIComponent(enc) : '#' + encodeURIComponent(cur) + '&circuit=' + encodeURIComponent(enc));
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { say('cp-sum', 'Share #circuit= URL copied to clipboard!', 'ok'); }, function () { prompt('Copy your shareable #circuit= challenge URL:', url); });
    } else {
      prompt('Copy your shareable #circuit= challenge URL:', url);
    }
  }
  function promptLoadCircuit() {
    var input = prompt('Paste a #circuit= or ?circuit= share URL (or base64 code) to load and auto-grade:');
    if (!input) return;
    var dec = decodeCircuitString(input);
    if (!dec) { say('cp-sum', 'That #circuit= link was invalid or corrupted.', 'err'); return; }
    if (editor) {
      editor.load({ gates: dec.gates, connections: dec.connections, nextId: dec.nextId });
      lastDraft = JSON.stringify(editor.getCircuit());
      check();
    }
  }
  function openCustomBuilder() {
    var back = el('div', 'ch-modal'), card = el('div');
    back.setAttribute('role', 'dialog'); back.setAttribute('aria-modal', 'true'); back.setAttribute('aria-label', 'Create Custom Truth-Table Lab');
    card.appendChild(el('h2', '', 'Create Custom Truth-Table Lab'));
    card.appendChild(el('p', 'ch-note', 'Define inputs and expected output bits (0, 1, or X for don\u2019t care) to launch an auto-graded classroom lab or open K-Map Solver.'));
    var titleInp = el('input'); titleInp.type = 'text'; titleInp.value = 'Custom Combinational Lab'; titleInp.maxLength = 60;
    titleInp.style.cssText = 'width:100%;height:38px;padding:0 10px;margin:4px 0 10px;border:1px solid var(--nx-border-strong);border-radius:8px;background:var(--nx-surface);color:var(--nx-text);font:500 14px var(--nx-font)';
    var varsInp = el('input'); varsInp.type = 'text'; varsInp.value = 'A, B'; varsInp.maxLength = 30;
    varsInp.style.cssText = 'width:100%;height:38px;padding:0 10px;margin:4px 0 10px;border:1px solid var(--nx-border-strong);border-radius:8px;background:var(--nx-surface);color:var(--nx-text);font:500 14px var(--nx-mono)';
    var msg = el('p', 'ch-msg');
    var tableWrap = el('div'); tableWrap.style.cssText = 'max-height:220px;overflow:auto;border:1px solid var(--nx-border);border-radius:8px;margin:8px 0';
    var stateBits = [0, 1, 1, 0];
    function getVars() { return varsInp.value.split(/[\s,]+/).map(function (s) { return s.replace(/[^A-Za-z0-9_]/g, '').slice(0, 8); }).filter(Boolean).slice(0, 4); }
    function drawRows() {
      var vs = getVars(), n = vs.length || 2;
      if (vs.length < 1 || vs.length > 4) { msg.textContent = 'Enter 1 to 4 input names separated by commas (e.g. A, B, C).'; return; }
      msg.textContent = '';
      var total = 1 << n;
      while (stateBits.length < total) stateBits.push(0);
      stateBits.length = total;
      var t = el('table', 'ch-table');
      var thead = el('thead'), hr = el('tr');
      vs.forEach(function (v) { hr.appendChild(el('th', '', v)); });
      hr.appendChild(el('th', '', 'F (click to cycle 0/1/X)'));
      thead.appendChild(hr); t.appendChild(thead);
      var tb = el('tbody');
      for (var m = 0; m < total; m++) {
        (function (rowIdx) {
          var tr = el('tr');
          for (var b = n - 1; b >= 0; b--) tr.appendChild(el('td', '', String((rowIdx >> b) & 1)));
          var tdOut = el('td');
          var val = stateBits[rowIdx];
          var btn = el('button', 'nx-btn', val === 2 ? 'X (any)' : String(val));
          btn.type = 'button'; btn.style.cssText = 'min-height:26px;padding:0 12px;font-family:var(--nx-mono)';
          btn.addEventListener('click', function () {
            stateBits[rowIdx] = (stateBits[rowIdx] + 1) % 3;
            var nv = stateBits[rowIdx];
            btn.textContent = nv === 2 ? 'X (any)' : String(nv);
          });
          tdOut.appendChild(btn); tr.appendChild(tdOut); tb.appendChild(tr);
        })(m);
      }
      t.appendChild(tb);
      tableWrap.textContent = ''; tableWrap.appendChild(t);
    }
    varsInp.addEventListener('input', drawRows);
    card.appendChild(el('label', 'ch-note', 'Lab Title')); card.appendChild(titleInp);
    card.appendChild(el('label', 'ch-note', 'Inputs (comma separated, 1\u20134 variables)')); card.appendChild(varsInp);
    drawRows(); card.appendChild(tableWrap); card.appendChild(msg);
    var row = el('div', 'cp-actions');
    var go = el('button', 'nx-btn primary', 'Open Custom Lab');
    var km = el('a', 'nx-btn', 'Design via K-Map'); km.href = 'kmap.html';
    var cancel = el('button', 'nx-btn', 'Cancel'); go.type = cancel.type = 'button';
    row.appendChild(go); row.appendChild(km); row.appendChild(cancel);
    card.appendChild(row); back.appendChild(card); document.body.appendChild(back);
    function end() { back.remove(); document.removeEventListener('keydown', onK); }
    function onK(e) { if (e.key === 'Escape') end(); }
    document.addEventListener('keydown', onK); cancel.addEventListener('click', end);
    go.addEventListener('click', function () {
      var vs = getVars();
      if (vs.length < 1 || vs.length > 4) { msg.textContent = 'Enter 1 to 4 inputs first.'; return; }
      var tt = [];
      for (var m = 0; m < (1 << vs.length); m++) {
        if (stateBits[m] === 2) continue;
        var iv = []; for (var b = vs.length - 1; b >= 0; b--) iv.push((m >> b) & 1);
        tt.push({ in: iv, out: [stateBits[m] ? 1 : 0] });
      }
      if (!tt.length) { msg.textContent = 'Set at least one row to 0 or 1.'; return; }
      var spec = { v: 1, title: titleInp.value.trim() || 'Custom Lab', inputs: vs, outputs: ['F'], truthTable: tt };
      customEncoded = b64UrlEncodeJson(spec);
      customChallenge = normalizeCustomChallenge(spec);
      byId[CUSTOM_ID] = customChallenge;
      try { history.replaceState(null, '', '?custom=' + encodeURIComponent(customEncoded)); } catch (e) {}
      end();
      select(CUSTOM_ID);
    });
  }
  function loadCircuit(sharedOverride) {
    if (!editor) return; var c = byId[cur], d = (cur === CUSTOM_ID) ? null : store.getDraft(cur), circuit = sharedOverride || d || c.starter;
    var r = editor.load({ gates: circuit.gates, connections: circuit.connections, nextId: circuit.nextId }); lastDraft = JSON.stringify(editor.getCircuit());
    if (r && !r.ok) editor.load(c.starter);
  }
  function saveDraft() { if (!editor || !cur || cur === CUSTOM_ID) return; try { var now = JSON.stringify(editor.getCircuit()); if (now !== lastDraft) { store.setDraft(cur, JSON.parse(now)); lastDraft = now; } } catch (e) {} }
  function reset() { if (!confirm('Throw away your circuit and start again from the starter?')) return; store.clearDraft(cur); loadCircuit(); say('cp-sum', ''); $('cp-res').textContent = ''; }

  /* ---------- Run Test ---------- */
  function fmt(o) { return Object.keys(o || {}).map(function (k) { return k + '=' + o[k]; }).join(' '); }
  function show(res) {
    var sum = $('cp-sum'), box = $('cp-res'); box.textContent = '';
    if (res.error) { sum.className = 'cp-sum fail'; sum.textContent = res.error.message; return; }
    var ok = res.passed; sum.className = 'cp-sum ' + (ok ? 'pass' : 'fail');
    var idx = ids.indexOf(cur);
    var hasNext = idx < ids.length - 1;
    var nextTitle = hasNext ? byId[ids[idx + 1]].title : '';

    if (ok) {
      if (cur !== CUSTOM_ID) {
        store.mark(cur, { gate_count: res.gateCount, wire_count: res.wireCount, circuit: editor ? editor.getCircuit() : null });
        renderProgress();
        renderList();
      }
      sum.textContent = cur === CUSTOM_ID
        ? ('🎉 Custom Lab passed all ' + res.totalCases + ' tests! Gates used: ' + res.gateCount)
        : ('🎉 All ' + res.totalCases + ' tests passed! Gates used: ' + res.gateCount + (hasNext ? ' — Challenge #' + (idx + 2) + ' is now unlocked!' : ' — You beat the final challenge!'));
      var act = $('cp-actions');
      if (cur !== CUSTOM_ID && act && hasNext && !$('cp-next-btn')) {
        var nextId = ids[idx + 1];
        var nextBtn = el('button', 'nx-btn cp-next-btn', 'Next: #' + (idx + 2) + ' ' + nextTitle + ' ▶');
        nextBtn.type = 'button'; nextBtn.id = 'cp-next-btn';
        nextBtn.addEventListener('click', function () { select(nextId); });
        act.appendChild(nextBtn);
      }
    } else {
      sum.textContent = '✗ ' + res.passedCases + ' of ' + res.totalCases + ' tests passed — gates used: ' + res.gateCount;
    }
    var rows = res.results.slice().sort(function (a, b) { return (a.pass === b.pass) ? a.index - b.index : (a.pass ? 1 : -1); }); var shown = rows.slice(0, ok ? 6 : 12);
    var t = el('table'), head = el('tr'); ['#', 'Inputs', 'Expected', 'Got', ''].forEach(function (x) { head.appendChild(el('th', '', x)); }); t.appendChild(el('thead')).appendChild(head); var tb = el('tbody');
    shown.forEach(function (r) { var tr = el('tr'); tr.appendChild(el('td', '', String(r.index + 1))); tr.appendChild(el('td', '', fmt(r.inputs) + (r.phase ? '  [' + r.phase + ']' : '')));
      tr.appendChild(el('td', '', r.expected && r.expected.rule ? r.expected.rule : fmt(r.expected))); tr.appendChild(el('td', '', r.actual && r.actual.seen ? r.actual.seen : fmt(r.actual))); tr.appendChild(el('td', r.pass ? 'pass' : 'fail', r.pass ? 'PASS' : 'FAIL')); tb.appendChild(tr); });
    t.appendChild(tb); box.appendChild(t); if (rows.length > shown.length) box.appendChild(el('p', 'ch-note', (rows.length - shown.length) + ' more ' + (ok ? 'passing' : 'cases') + ' not shown.'));
  }
  function check() {
    if (!editor) { say('cp-sum', 'The editor is still loading…'); return null; }
    var c = editor.getCircuit(), res = verifyCircuit(c.gates, c.connections, byId[cur]); show(res); return { res: res, circuit: c };
  }
  function run() { check(); saveDraft(); }

  /* ---------- Submit ---------- */
  function submit() {
    if (cur === CUSTOM_ID || busy) return; var chk = check(); if (!chk || !chk.res.passed) { if (chk && !chk.res.error) say('cp-sum', '✗ Not all tests pass yet — fix the circuit, then submit.'); return; }
    var id = cur, res = chk.res, circuit = chk.circuit;
    store.mark(id, { gate_count: res.gateCount, wire_count: res.wireCount, circuit: circuit }); saveDraft(); renderProgress(); renderList();
    var s = $('cp-sum');
    if (!online) { s.textContent = '✓ Solved — saved on this device. (Online verification is not enabled on this site.)'; return; }
    if (!user) { s.textContent = '✓ Solved — saved on this device only. Sign in to have the server verify it, appear on the leaderboard and earn certificates.'; return; }
    busy = true; $('cp-submit').disabled = true; s.textContent = 'Sending to the server for verification…';
    api.submit(id, circuit).then(function (j) {
      busy = false; $('cp-submit').disabled = false;
      if (!j.passed) { s.className = 'cp-sum fail'; s.textContent = 'The server did not accept this design' + (j.result && j.result.error ? ': ' + j.result.error.message : (j.result && j.result.failingCase ? ' (it failed a test the server ran).' : '.')); return; }
      store.setVerified(id); var p = j.progress || {}; s.className = 'cp-sum pass';
      s.textContent = '✓ Verified by the server' + (p.new ? ' — +' + p.points + ' points' : p.improved ? ' — new best design (' + p.best_gate_count + ' gates)' : ' (already solved earlier)') + (p.tier ? ' · level: ' + p.tier : '');
      refreshServer().then(function () { renderProgress(); renderList(); });
    }, function (e) {
      busy = false; $('cp-submit').disabled = false; s.className = 'cp-sum fail';
      if (e.code === 'offline') { store.setPending(id, true); s.textContent = 'You appear to be offline. Your solution is saved here and will be sent automatically next time.'; }
      else if (e.code === 'auth') s.textContent = 'Your sign-in has expired. Please sign in again; your solution is saved on this device.';
      else s.textContent = e.message || 'The server could not check this right now. Try again in a moment.'; renderProgress(); renderList();
    });
  }
  function retryPending() {
    if (!online || !user) return; store.pendingIds().forEach(function (id) { var r = store.get(id); if (!r || !r.circuit) return;
      api.submit(id, r.circuit).then(function (j) { if (j.passed) { store.setVerified(id); refreshServer().then(function () { renderProgress(); renderList(); }); } else store.setPending(id, false); }, function () {}); });
  }
  function refreshServer() {
    if (!online || !user) return Promise.resolve();
    return Promise.all([api.mySubmissions().then(function (rows) { store.mergeServer(rows, ids); }), api.myCertificates().then(function (rows) { certs = {}; (rows || []).forEach(function (c) { certs[c.tier] = c; }); }), api.myProfile().then(function (p) { profile = p; })]).catch(function () {});
  }

  /* ---------- start ---------- */
  function banner() {
    var b = $('cp-guest'); b.textContent = ''; b.hidden = true;
    if (!online) { b.hidden = false; b.appendChild(el('span', '', 'Practice mode: this site is not connected to online accounts, so results stay on this device and there is no leaderboard or certificate.')); return; }
    if (!user) { b.hidden = false; b.appendChild(el('span', '', 'You are practising as a guest: progress stays on this device. Sign in to submit for server verification, join the leaderboard and earn certificates.'));
      var a = el('a', 'nx-btn primary', 'Sign in'); a.href = 'login.html'; a.addEventListener('click', function () { try { sessionStorage.setItem('nx_after', 'challenges.html'); if (sessionStorage.getItem('lf_user') === 'Guest' && sessionStorage.getItem('lf_cloud') !== '1') sessionStorage.removeItem('lf_user'); /* the practice Guest session must not make the login page think you are already in */ } catch (e) {} }); b.appendChild(a); }
  }
  function whenEditor(cb) {
    var n = 0, t = setInterval(function () { var w = frame.contentWindow; if (w && w.NXEditor && w.document.readyState !== 'loading') { clearInterval(t); editor = w.NXEditor; cb(); } else if (++n > 200) { clearInterval(t); say('cp-sum', 'The editor could not be loaded. Please reload the page.', 'err'); } }, 100);
  }
  try { if (!sessionStorage.getItem('lf_user')) sessionStorage.setItem('lf_user', 'Guest'); } catch (e) {}
  fetch('challenges.json').then(function (r) { if (!r.ok) throw new Error('bank'); return r.json(); }).then(function (b) {
    bank = b; var tierCounts = { bronze: 0, silver: 0, gold: 0 };
    b.challenges.forEach(function (c) { byId[c.id] = c; ids.push(c.id); if (tierCounts[c.tier] !== undefined) tierCounts[c.tier]++; });
    var tierNames = { '': 'All', bronze: 'Easy', silver: 'Medium', gold: 'Hard' };
    Array.prototype.forEach.call($('cp-tiers').querySelectorAll('button'), function (q) {
      var t = q.dataset.tier || '';
      var n = t ? (tierCounts[t] || 0) : ids.length;
      if (Object.prototype.hasOwnProperty.call(tierNames, t)) q.textContent = tierNames[t] + ' (' + n + ')';
    });
    $('cp-tiers').addEventListener('click', function (e) { var x = e.target.closest('button'); if (!x) return; filter = x.dataset.tier || ''; Array.prototype.forEach.call($('cp-tiers').querySelectorAll('button'), function (q) { q.setAttribute('aria-pressed', String((q.dataset.tier || '') === filter)); }); renderList(); });
    var seqToggle = $('cp-seq-mode');
    if (seqToggle) {
      seqToggle.checked = sequentialMode;
      seqToggle.addEventListener('change', function () {
        sequentialMode = !!this.checked;
        try { localStorage.setItem('nx_chal_seq', sequentialMode ? '1' : '0'); } catch (e) {}
        renderProgress(); renderList(); select(cur || ids[0]);
      });
    }
    var customBtn = $('cp-custom-btn');
    if (customBtn) customBtn.addEventListener('click', openCustomBuilder);
    var parsed = extractUrlParams();
    if (parsed.customRaw) {
      var spec = b64UrlDecodeJson(parsed.customRaw);
      var nc = normalizeCustomChallenge(spec);
      if (nc) { customEncoded = parsed.customRaw; customChallenge = nc; byId[CUSTOM_ID] = nc; }
    }
    if (parsed.circuitB64) { pendingSharedCircuit = decodeCircuitString(parsed.circuitB64); }
    var first = parsed.chalId || (location.hash || '').slice(1), last = null; try { last = localStorage.getItem('nx_chal_last'); } catch (e) {}
    var candidate = byId[first] ? first : byId[last] ? last : null;
    var start = customChallenge ? CUSTOM_ID : ((candidate && isUnlocked(candidate)) ? candidate : (ids.filter(function (i) { return isUnlocked(i) && !solvedLocally(i); })[0] || ids[0]));
    var userP = (online ? NXCloud.user().catch(function () { return null; }) : Promise.resolve(null));
    return userP.then(function (u) { user = u; return refreshServer(); }).then(function () { banner(); renderProgress(); renderList(); frame.src = 'simulator.html?embed=challenge'; whenEditor(function () { var initShared = pendingSharedCircuit; pendingSharedCircuit = null; select(start, initShared); retryPending(); }); });
  }).catch(function () { $('cp-detail').textContent = 'Could not load the challenges. Please reload the page.'; });
  setInterval(saveDraft, 4000); window.addEventListener('beforeunload', saveDraft); window.addEventListener('online', retryPending);
  window.addEventListener('hashchange', function () {
    var p2 = extractUrlParams();
    if (p2.circuitB64) {
      var dec2 = decodeCircuitString(p2.circuitB64);
      var tid = (p2.chalId && byId[p2.chalId]) ? p2.chalId : cur;
      if (dec2 && tid) { select(tid, dec2); return; }
    }
    var h = p2.chalId || (location.hash || '').slice(1);
    if (byId[h] && h !== cur) select(h);
  });
})();
