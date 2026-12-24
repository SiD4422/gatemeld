/* public-profile.js — a person's public page: level, points and solved challenges; their circuits only if THEY chose to share them. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  var id = (new URLSearchParams(location.search).get('u') || '').trim(), box = $('pf');
  function say(title, text) { box.textContent = ''; box.appendChild(el('h2', '', title)); if (text) box.appendChild(el('p', 'ch-note', text)); }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return say('Profile not found', 'The address of this profile is not valid.');
  if (!window.NXChallengesAPI || !NXChallengesAPI.available) return say('Profiles are not available', 'This site is not connected to the GateMeld accounts service.');
  var view = null;
  function openSolution(title, circuit) {
    var back = el('div', 'ch-modal'), card = el('div'); back.setAttribute('role', 'dialog'); back.setAttribute('aria-modal', 'true'); back.setAttribute('aria-label', 'Solution: ' + title);
    card.appendChild(el('h2', '', title)); card.appendChild(el('p', 'ch-note', 'Read-only: you can change the inputs to see how this circuit behaves, but not edit it.'));
    var cv = el('canvas', 'ch-viewer'); cv.setAttribute('aria-label', 'Circuit diagram'); card.appendChild(cv);
    var ins = el('div', 'ch-inputs'); card.appendChild(ins); var out = el('p', 'ch-note'); out.setAttribute('aria-live', 'polite'); card.appendChild(out);
    var close = el('button', 'nx-btn', 'Close'); close.type = 'button'; card.appendChild(close); back.appendChild(card); document.body.appendChild(back);
    function refresh() { ins.textContent = ''; view.inputs().forEach(function (i) { var b = el('button', 'nx-btn', i.label + ' = ' + i.value); b.type = 'button'; b.setAttribute('aria-pressed', String(!!i.value)); b.addEventListener('click', function () { view.toggle(i.id); refresh(); }); ins.appendChild(b); });
      if (view.hasClock()) { var p = el('button', 'nx-btn', 'Pulse clock'); p.type = 'button'; p.addEventListener('click', function () { view.pulse(); refresh(); }); ins.appendChild(p); }
      out.textContent = 'Outputs: ' + (view.outputs().map(function (o) { return o.label + ' = ' + o.value; }).join(',  ') || 'none'); }
    try { view = NXCircuitView.mount(cv, circuit); refresh(); } catch (e) { out.textContent = 'This circuit could not be displayed.'; }
    function end() { if (view) view.destroy(); view = null; back.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') end(); } document.addEventListener('keydown', onKey); close.addEventListener('click', end); back.addEventListener('click', function (e) { if (e.target === back) end(); }); close.focus();
  }
  NXChallengesAPI.publicProfile(id).then(function (p) {
    if (!p) return say('Profile not found', 'This profile does not exist, or its owner keeps it private.');
    document.title = p.display_name + ' — GateMeld by Nodexi'; box.textContent = '';
    var head = el('div', 'pf-head'); head.appendChild(el('h2', '', p.display_name)); var chip = el('span', 'tier-chip ' + (p.tier || 'none'), p.tier ? p.tier[0].toUpperCase() + p.tier.slice(1) : 'Unranked'); head.appendChild(chip);
    /* Report link — only shown to signed-in users viewing someone else's profile */
    NXChallengesAPI.myProfile && NXChallengesAPI.myProfile().then(function (me) {
      if (me && me.id !== p.id) {
        var rpt = el('a', 'ch-note', 'Report profile'); rpt.href = '#'; rpt.style.marginLeft = 'auto'; rpt.style.fontSize = '.8em';
        rpt.addEventListener('click', function (e) {
          e.preventDefault();
          var reason = window.prompt('Briefly describe the issue with this profile (e.g. offensive display name):');
          if (!reason || !reason.trim()) return;
          NXChallengesAPI.reportProfile(p.id, reason).then(function () {
            rpt.textContent = 'Reported — thank you'; rpt.style.pointerEvents = 'none';
          }, function () { alert('Could not send report. Please try again.'); });
        });
        head.appendChild(rpt);
      }
    }, function () {}); /* ignore if not signed in */
    box.appendChild(head);
    box.appendChild(el('p', '', 'Rank #' + p.rank + ' · ' + p.rank_points + ' points · ' + p.solved_count + ' challenge' + (p.solved_count === 1 ? '' : 's') + ' solved'));
    var tbl = el('table', 'ch-table'), cap = el('caption', 'ch-note', 'Solved challenges'); cap.style.textAlign = 'left'; tbl.appendChild(cap);
    var hr = el('tr'); ['Challenge', 'Level', 'Gates', 'Solved', ''].forEach(function (h, i) { var th = el('th', i === 2 ? 'num' : '', h); th.scope = 'col'; hr.appendChild(th); }); var th = el('thead'); th.appendChild(hr); tbl.appendChild(th);
    var tb = el('tbody'); p.solved.forEach(function (s) {
      var tr = el('tr'); tr.appendChild(el('td', '', s.title)); var t2 = el('td'); t2.appendChild(el('span', 'tier-chip ' + s.tier, s.tier)); tr.appendChild(t2); tr.appendChild(el('td', 'num', String(s.gate_count))); tr.appendChild(el('td', '', new Date(s.completed_at).toISOString().slice(0, 10)));
      var act = el('td'); var sol = p.solutions_shared && (p.circuits || []).filter(function (c) { return c.challenge_id === s.challenge_id; })[0];
      if (sol) { var b = el('button', 'nx-btn', 'View solution'); b.type = 'button'; b.addEventListener('click', function () { openSolution(s.title, sol.circuit); }); act.appendChild(b); }
      tr.appendChild(act); tb.appendChild(tr); }); tbl.appendChild(tb); box.appendChild(tbl);
    box.appendChild(el('p', 'ch-note', p.solutions_shared ? 'This person has chosen to share their solutions.' : 'This person keeps their solutions private.'));
  }, function (e) { say('Could not load this profile', e.code === 'offline' ? 'You appear to be offline.' : 'Please try again in a moment.'); });
})();
