/* leaderboard.js — the public leaderboard: only people who opted in, ranked by points. Search and tier filter run in the browser. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  var rows = [], total = null, state = { q: '', tier: '' }, mine = null, loading = false, loadError = '';
  function status(text, kind) { var m = $('lb-status'); m.textContent = text || ''; m.className = 'ch-msg ' + (kind || ''); }
  function chip(tier) { var label = tier === 'gold' ? 'Hard' : tier === 'silver' ? 'Medium' : tier === 'bronze' ? 'Easy' : (tier ? tier[0].toUpperCase() + tier.slice(1) : 'Unranked'); var c = el('span', 'tier-chip ' + (tier || 'none'), label); return c; }
  function render() {
    var body = $('lb-body'); body.textContent = '';
    var q = state.q.trim().toLowerCase(), list = rows.filter(function (r) { return (!state.tier || r.tier === state.tier) && (!q || String(r.display_name).toLowerCase().indexOf(q) !== -1); });

    // Update top stats cards
    var statsBox = $('lb-stats');
    if (rows.length > 0) {
      if (statsBox) statsBox.hidden = false;
      var topUser = rows[0];
      var maxSolvedUser = rows.slice().sort(function (a, b) { return b.solved_count - a.solved_count; })[0];
      var topName = $('lb-top-name'); if (topName) topName.textContent = topUser.display_name || 'Anonymous';
      var topSub = $('lb-top-sub'); if (topSub) topSub.textContent = topUser.rank_points + ' pts · Rank #1';
      var maxSolved = $('lb-max-solved'); if (maxSolved) maxSolved.textContent = maxSolvedUser.solved_count;
      var maxSub = $('lb-max-sub'); if (maxSub) maxSub.textContent = 'by ' + (maxSolvedUser.display_name || 'Top Solver') + ' (of ' + (total || 30) + ')';
      var totalUsers = $('lb-total-users'); if (totalUsers) totalUsers.textContent = rows.length;
    } else {
      if (statsBox) statsBox.hidden = true;
      var maxSubEmpty = $('lb-max-sub'); if (maxSubEmpty) maxSubEmpty.textContent = 'out of ' + (total || 30) + ' challenges';
    }

    list.forEach(function (r) {
      var tr = el('tr'); if (mine && r.public_id === mine) tr.className = 'lb-me';
      var rankTd = el('td', 'num');
      if (r.rank === 1) {
        rankTd.innerHTML = '<span class="lb-med lb-rank-1">🥇 1</span>';
      } else if (r.rank === 2) {
        rankTd.innerHTML = '<span class="lb-med lb-rank-2">🥈 2</span>';
      } else if (r.rank === 3) {
        rankTd.innerHTML = '<span class="lb-med lb-rank-3">🥉 3</span>';
      } else {
        rankTd.textContent = String(r.rank);
      }
      tr.appendChild(rankTd);

      var td = el('td'), a = el('a', '', r.display_name); a.href = 'profile.html?u=' + encodeURIComponent(r.public_id); td.appendChild(a); if (mine && r.public_id === mine) td.appendChild(el('span', 'ch-note', '  (you)')); tr.appendChild(td);
      tr.appendChild(el('td', 'num', r.solved_count + (total ? ' / ' + total : '')));
      tr.appendChild(el('td', 'num', String(r.rank_points)));
      var tt = el('td'); tt.appendChild(chip(r.tier)); tr.appendChild(tt); body.appendChild(tr);
    });
    $('lb-table').hidden = !list.length;
    var tableCard = $('lb-table-card'); if (tableCard) tableCard.hidden = !list.length;
    $('lb-count').textContent = list.length ? 'Showing ' + list.length + ' of ' + rows.length + (rows.length >= 500 ? '+' : '') : '';
    if (loadError) status(loadError, 'err');
    else if (loading) status('Loading…');
    else if (!window.NXChallengesAPI || !NXChallengesAPI.available) status('The public leaderboard connects to online accounts. Sign in to submit your solutions and rank globally.', 'ch-note');
    else if (!rows.length) status('Nobody is on the leaderboard yet. Solve a challenge, then switch on “Show me on the leaderboard” below to claim the #1 rank!');
    else if (!list.length) status('No one matches that search.');
    else status('');
  }
  function setPressed(group, value) { Array.prototype.forEach.call(group.querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', String((b.dataset.tier || '') === value)); }); }
  var seg = $('lb-tiers'); seg.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; state.tier = b.dataset.tier || ''; setPressed(seg, state.tier); render(); });
  var timer = 0; $('lb-search').addEventListener('input', function (e) { clearTimeout(timer); var v = e.target.value; timer = setTimeout(function () { state.q = v; render(); }, 120); });

  function settings() {
    var card = $('lb-settings'); if (!window.NXChallengesAPI || !NXChallengesAPI.available) return;
    NXCloud.user().then(function (u) {
      if (!u) { card.hidden = false; card.querySelector('.when-out').hidden = false; return; }
      return NXChallengesAPI.myProfile().then(function (p) {
        if (!p) return; card.hidden = false; card.querySelector('.when-in').hidden = false; mine = p.public_id;
        var a = $('opt-lb'), b = $('opt-sol'); a.checked = !!p.leaderboard_public; b.checked = !!p.share_solutions; b.disabled = !a.checked;
        function save() { var patch = {}; patch.leaderboard_public = a.checked; patch.share_solutions = a.checked && b.checked; b.disabled = !a.checked; if (!a.checked) b.checked = false;
          NXChallengesAPI.setFlags(patch).then(function () { $('opt-msg').textContent = 'Saved.'; $('opt-msg').className = 'ch-msg ok'; load(); }, function () { $('opt-msg').textContent = 'Could not save. Please try again.'; $('opt-msg').className = 'ch-msg err'; }); }
        a.addEventListener('change', save); b.addEventListener('change', save);
        $('opt-link').href = 'profile.html?u=' + encodeURIComponent(p.public_id);
      });
    }).catch(function () {});
  }
  function checkLocalProgress() {
    var card = $('lb-local-card');
    if (!card || typeof NXProgress === 'undefined') return;
    try {
      var store = NXProgress.create(window.localStorage);
      var count = store.count();
      if (count > 0) {
        card.hidden = false;
        var chTotal = total || 30;
        var tier = NXProgress.tierFor(count, chTotal);
        var tierName = tier ? (tier[0].toUpperCase() + tier.slice(1)) : 'Initiate';
        $('lb-local-msg').innerHTML = 'You have solved <b>' + count + ' of ' + chTotal + '</b> circuit challenges locally (Tier: <b>' + tierName + '</b>).';
        var act = $('lb-local-actions'); act.textContent = '';
        var aChal = el('a', 'nx-btn primary', 'Continue Solving Challenges ▶');
        aChal.href = 'challenges.html'; act.appendChild(aChal);
        if (!mine) {
          var aLog = el('a', 'nx-btn', 'Sign In to Submit & Rank #1');
          aLog.href = 'login.html';
          aLog.style.marginLeft = '8px';
          act.appendChild(aLog);
        }
      }
    } catch (e) {}
  }

  function load() {
    checkLocalProgress();
    if (!window.NXChallengesAPI || !NXChallengesAPI.available) {
      loading = false; loadError = '';
      render();
      return;
    }
    loading = true; loadError = ''; status('Loading…');
    NXChallengesAPI.leaderboard({ limit: 500 }).then(
      function (r) { loading = false; loadError = ''; rows = r || []; render(); checkLocalProgress(); },
      function (e) { loading = false; loadError = e.code === 'offline' ? 'Could not reach the leaderboard server (you appear to be offline or the server is temporarily unavailable).' : 'Could not load the leaderboard right now. Please try again later.'; render(); }
    );
  }
  fetch('challenges.json').then(function (r) { return r.json(); }).then(function (b) { total = b.challenges.length; render(); checkLocalProgress(); }).catch(function () {});
  var si = $('lb-signin'); if (si) si.addEventListener('click', function () { try { sessionStorage.setItem('nx_after', 'leaderboard.html'); if (sessionStorage.getItem('lf_user') === 'Guest' && sessionStorage.getItem('lf_cloud') !== '1') sessionStorage.removeItem('lf_user'); } catch (e) {} });
  settings(); load();
})();
