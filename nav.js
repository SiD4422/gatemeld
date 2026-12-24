/* nav.js — one shared top navigation for every page (replaces the per-page navs).
 * Only links to pages that exist in this project. Profile chip is mounted by profile.js into #nx-user-slot. */
(function () {
  if (document.getElementById('nx-nav')) return;
  var LINKS = [
    ['Simulator', '/simulator.html', ['/simulator.html', '/simulator']],
    ['Challenges', '/challenges.html', ['/challenges.html', '/challenges']],
    ['Leaderboard', '/leaderboard.html', ['/leaderboard.html', '/leaderboard']],
    ['Learn', '/learn.html', ['/learn.html', '/learn']],
    ['Gallery', '/gallery.html', ['/gallery.html', '/gallery']],
    ['K-Map', '/kmap.html', ['/kmap.html', '/kmap']],
    ['About', '/about.html', ['/about.html', '/about']]
  ];
  var path = location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
  var user = null;
  try { user = sessionStorage.getItem('lf_user'); } catch (e) {}
  /* Cloud accounts: the sign-in survives in localStorage ('nx-auth', written by supabase-js). In a new tab restore the name from it
     (cloud-ui.js verifies the session with the server and signs out if it is no longer valid). Only when cloud accounts are configured. */
  if (!user && window.NX_CONFIG && NX_CONFIG.supabaseUrl) {
    try {
      var sess = JSON.parse(localStorage.getItem('nx-auth') || 'null');
      if (sess && sess.user && sess.refresh_token) {
        var md = sess.user.user_metadata || {};
        user = String(md.display_name || (sess.user.email || '').split('@')[0] || 'Student').slice(0, 60);
        sessionStorage.setItem('lf_user', user); sessionStorage.setItem('lf_cloud', '1');
      }
    } catch (e) {}
  }

  var brandSvg = '<svg viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="gm-nav-bg" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#2563EB"/><stop offset="100%" stop-color="#1D4ED8"/></linearGradient></defs><rect width="32" height="32" rx="8" fill="url(#gm-nav-bg)"/>' +
    '<path d="M5 12h4.8M5 20h4.8" stroke="#FFFFFF" stroke-width="2.3" stroke-linecap="round"/>' +
    '<path d="M20.12 11.69A7 7 0 0 0 14.6 9H9.8v14h4.8A7 7 0 0 0 21.6 16" fill="none" stroke="#FFFFFF" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M15.2 16h8.6" stroke="#FFFFFF" stroke-width="2.3" stroke-linecap="round"/>' +
    '<circle cx="25.8" cy="16" r="2.3" fill="#38BDF8"/></svg>';
  var moon = '<svg class="nx-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8z"/></svg>';
  var sun = '<svg class="nx-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var burger = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';

  var h = document.createElement('div');
  h.id = 'nx-nav'; h.setAttribute('role', 'banner');
  var links = LINKS.map(function (l) {
    var cur = l[2].indexOf(path) !== -1 ? ' aria-current="page"' : '';
    return '<a class="nx-link" href="' + l[1] + '"' + cur + '>' + l[0] + '</a>';
  }).join('');
  var dlSvg = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"/></svg>';

  h.innerHTML =
    '<a class="nx-brand" href="/index.html" aria-label="GateMeld by Nodexi home">' + brandSvg + '<span>GateMeld</span><small class="nx-by">by Nodexi</small></a>' +
    '<div class="nx-links" id="nx-links" role="navigation" aria-label="Primary">' + links + '</div>' +
    '<div class="nx-right">' +
      '<button class="nx-btn" id="nx-install" type="button" aria-label="Install GateMeld as an offline desktop or mobile app" title="Install GateMeld App (Offline PC / Mobile)" hidden>' + dlSvg + '<span>Install App</span></button>' +
      '<button class="nx-icon-btn" id="nx-theme" type="button" aria-label="Switch to dark theme" title="Toggle light / dark theme">' + moon + sun + '</button>' +
      '<span id="nx-user-slot"></span>' +
      (user ? '' : '<a class="nx-btn nx-cta" href="/login.html">Sign in</a>') +
      '<button class="nx-icon-btn nx-menu-btn" id="nx-menu" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="nx-links">' + burger + '</button>' +
    '</div>' +
    /* legacy hooks that app.js expects (kept hidden; profile.js owns the visible user UI) */
    (user ? '<span id="user-name" hidden>' + String(user).replace(/[&<>"]/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }) + '</span><button id="btn-logout" type="button" hidden>Logout</button>' : '');

  var skip = document.createElement('a');
  skip.className = 'nx-skip'; skip.href = '#main-content'; skip.textContent = 'Skip to main content';
  document.body.insertBefore(h, document.body.firstChild);
  document.body.insertBefore(skip, document.body.firstChild);

  var tbtn = h.querySelector('#nx-theme');
  function syncTheme() {
    var dark = window.NX && NX.theme() === 'dark';
    tbtn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    tbtn.setAttribute('aria-pressed', dark ? 'true' : 'false');
  }
  tbtn.addEventListener('click', function () { if (window.NX) NX.toggleTheme(); syncTheme(); });
  window.addEventListener('nx-theme', syncTheme); syncTheme();

  var installPrompt = null;
  var ibtn = h.querySelector('#nx-install');
  function syncInstall() {
    if (!ibtn) return;
    var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
    ibtn.hidden = standalone || !installPrompt;
  }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installPrompt = e;
    syncInstall();
    try { window.dispatchEvent(new CustomEvent('nx-install-ready')); } catch (_) {}
  });
  window.addEventListener('appinstalled', function () {
    installPrompt = null;
    syncInstall();
    try { window.dispatchEvent(new CustomEvent('nx-install-ready')); } catch (_) {}
  });
  function triggerInstall() {
    if (!installPrompt) return false;
    var promptEvt = installPrompt;
    installPrompt = null;
    syncInstall();
    try {
      promptEvt.prompt();
      if (promptEvt.userChoice && typeof promptEvt.userChoice.then === 'function') {
        promptEvt.userChoice.catch(function () {});
      }
      return true;
    } catch (_) { return false; }
  }
  window.NXInstall = {
    available: function () { return !!installPrompt; },
    standalone: function () { return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; },
    prompt: triggerInstall
  };
  if (ibtn) {
    ibtn.addEventListener('click', triggerInstall);
  }
  if ('serviceWorker' in navigator && !/(?:^|[?&])embed=/.test(location.search)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {});
    });
  }

  var menu = h.querySelector('#nx-menu'), nav = h.querySelector('#nx-links');
  menu.addEventListener('click', function () {
    var open = nav.classList.toggle('open');
    menu.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && nav.classList.contains('open')) { nav.classList.remove('open'); menu.setAttribute('aria-expanded', 'false'); menu.focus(); }
  });
  /* pages without a landmark get one so the skip link has a target */
  window.addEventListener('DOMContentLoaded', function () {
    if (!document.getElementById('main-content')) {
      var m = document.querySelector('main') || document.querySelector('[role="main"]');
      if (m) m.id = 'main-content';
    }
  });
})();
