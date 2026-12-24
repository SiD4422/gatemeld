/* theme.js — loaded in <head> of every page (blocking, tiny) so there is no flash.
 * Stored value: localStorage 'lf_theme' = 'light' | 'dark'  (key kept for backward compatibility).
 * Default is light. NX.palette() resolves CSS tokens to real colour strings for <canvas> drawing. */
/* ?embed=challenge: the editor runs inside the challenge page (compact layout, no site navigation) */
try { if (/[?&]embed=challenge(&|$)/.test(location.search)) document.documentElement.classList.add('nx-embed'); } catch (e) {}
(function () {
  var KEY = 'lf_theme';
  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function apply(t) {
    if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  }
  apply(stored());
  var cache = null;
  var NX = window.NX = window.NX || {};
  NX.theme = function () { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; };
  var switchTimer = 0;
  NX.setTheme = function (t) {
    var root = document.documentElement;
    root.classList.add('nx-theme-switching');
    try { localStorage.setItem(KEY, t); } catch (e) {}
    apply(t); cache = null;
    void root.offsetHeight;
    clearTimeout(switchTimer);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { root.classList.remove('nx-theme-switching'); });
      });
    }
    switchTimer = setTimeout(function () { root.classList.remove('nx-theme-switching'); }, 80);
    window.dispatchEvent(new CustomEvent('nx-theme', { detail: t }));
  };
  NX.toggleTheme = function () { NX.setTheme(NX.theme() === 'dark' ? 'light' : 'dark'); };
  /* resolve --nx-* tokens to concrete colours (canvas cannot use var()) */
  NX.palette = function () {
    if (cache) return cache;
    var cs = getComputedStyle(document.documentElement);
    function v(n, d) { var x = cs.getPropertyValue(n).trim(); return x || d; }
    cache = {
      bg: v('--nx-canvas', '#fff'), dot: v('--nx-grid-dot', '#cbd5e1'),
      text: v('--nx-text', '#111827'), text2: v('--nx-text-2', '#475569'), text3: v('--nx-text-3', '#5b6b7f'),
      surface: v('--nx-surface', '#fff'), surface2: v('--nx-surface-2', '#f1f5f9'),
      border: v('--nx-border', '#e2e8f0'), borderStrong: v('--nx-border-strong', '#cbd5e1'),
      accent: v('--nx-accent', '#2563eb'), accentSoft: v('--nx-accent-soft', '#eff6ff'),
      high: v('--nx-wire-high', '#2563eb'), low: v('--nx-wire-low', '#64748b'), idle: v('--nx-wire-idle', '#94a3b8'),
      gateFill: v('--nx-gate-fill', '#fff'), gateStroke: v('--nx-gate-stroke', '#1e293b'),
      success: v('--nx-success', '#16a34a'), warning: v('--nx-warning', '#d97706'),
      danger: v('--nx-danger', '#dc2626'), info: v('--nx-info', '#0284c7'), purple: v('--nx-purple', '#7c3aed'),
      dark: NX.theme() === 'dark'
    };
    return cache;
  };
  /* colour + alpha -> rgba() string (canvas cannot use color-mix / var) */
  NX.alpha = function (c, a) {
    c = String(c).trim(); var r, g, b, m;
    if ((m = /^#([0-9a-f]{3})$/i.exec(c))) { r = parseInt(m[1][0] + m[1][0], 16); g = parseInt(m[1][1] + m[1][1], 16); b = parseInt(m[1][2] + m[1][2], 16); }
    else if ((m = /^#([0-9a-f]{6})/i.exec(c))) { r = parseInt(m[1].slice(0, 2), 16); g = parseInt(m[1].slice(2, 4), 16); b = parseInt(m[1].slice(4, 6), 16); }
    else if ((m = /^rgba?\(([^)]+)\)/i.exec(c))) { var p = m[1].split(','); r = +p[0]; g = +p[1]; b = +p[2]; }
    else return c;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  };
    /* Exports (PNG / PDF) are drawn with a fixed light palette so they print well and look the same in either UI theme. */
  NX.PRINT = { bg: '#ffffff', dot: '#cbd5e1', text: '#111827', text2: '#475569', text3: '#5b6b7f', surface: '#ffffff', surface2: '#f1f5f9',
    border: '#e2e8f0', borderStrong: '#cbd5e1', accent: '#2563eb', accentSoft: '#eff6ff', high: '#2563eb', low: '#64748b', idle: '#94a3b8',
    gateFill: '#ffffff', gateStroke: '#1e293b', success: '#16a34a', warning: '#d97706', danger: '#dc2626', info: '#0284c7', purple: '#7c3aed', dark: false };
  NX.withPrint = function (fn) { var saved = cache; cache = NX.PRINT; try { return fn(); } finally { cache = saved; } };
  window.addEventListener('nx-theme', function () { cache = null; });
})();
