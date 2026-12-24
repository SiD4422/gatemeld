/* deeplink.js — safe handling of ?tmpl= and ?circuit= links, including across the login redirect.
 * Nothing here trusts the URL: values are shape-checked here and the circuit is fully validated by circuit.js before use.
 * The login redirect only ever targets index.html (never a URL taken from the query string) so it cannot be abused as an open redirect. */
(function (root) {
  var TMPL_RE = /^[A-Za-z0-9_]{1,40}$/;
  var B64_RE = /^[A-Za-z0-9+\/]+={0,2}$/;
  var MAX_CIRCUIT_B64 = 400000;            /* ~300 KB of JSON */
  var KEY = 'lf_next', TTL_MS = 15 * 60 * 1000;

  /* '+' in an unencoded base64 query value is decoded as ' ' by URLSearchParams; old links contain raw '+' */
  function fixB64(s) { return String(s).replace(/ /g, '+'); }

  /* search string -> {kind:'tmpl',id} | {kind:'circuit',b64} | null   (circuit wins, like before) */
  function parse(search) {
    var p; try { p = new URLSearchParams(search || ''); } catch (e) { return null; }
    var c = p.get('circuit');
    if (c) { c = fixB64(c); if (c.length <= MAX_CIRCUIT_B64 && B64_RE.test(c)) return { kind: 'circuit', b64: c }; }
    var t = p.get('tmpl');
    if (t && TMPL_RE.test(t)) return { kind: 'tmpl', id: t };
    return null;
  }
  /* base64 (as produced by the old and new share links) -> parsed JSON, or null */
  function decodeCircuit(b64) {
    try { return JSON.parse(decodeURIComponent(escape(atob(b64)))); } catch (e) { return null; }
  }
  function encodeCircuit(state) { return btoa(unescape(encodeURIComponent(JSON.stringify(state)))); }
  /* the query string for a share link: percent-encoded so '+', '/' and '=' survive */
  function shareQuery(state) { return '?circuit=' + encodeURIComponent(encodeCircuit(state)); }

  /* remember a valid deep link while the visitor logs in (sessionStorage = this tab only) */
  function stash(search, store) {
    store = store || root.sessionStorage; var d = parse(search); if (!d) return false;
    try { store.setItem(KEY, JSON.stringify({ d: d, t: Date.now() })); return true; } catch (e) { return false; }
  }
  /* -> '' or '?tmpl=..' / '?circuit=..' (re-validated, expired/invalid entries are discarded) ; always clears the entry */
  function consume(store) {
    store = store || root.sessionStorage;
    try {
      var raw = store.getItem(KEY); store.removeItem(KEY); if (!raw) return '';
      var o = JSON.parse(raw); if (!o || !o.d || Date.now() - o.t > TTL_MS) return '';
      if (o.d.kind === 'tmpl' && TMPL_RE.test(o.d.id)) return '?tmpl=' + o.d.id;
      if (o.d.kind === 'circuit' && typeof o.d.b64 === 'string' && o.d.b64.length <= MAX_CIRCUIT_B64 && B64_RE.test(o.d.b64)) return '?circuit=' + encodeURIComponent(o.d.b64);
    } catch (e) {}
    return '';
  }
  var API = { parse: parse, decodeCircuit: decodeCircuit, encodeCircuit: encodeCircuit, shareQuery: shareQuery, stash: stash, consume: consume, KEY: KEY, TTL_MS: TTL_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.NXDeepLink = API;
})(typeof window !== 'undefined' ? window : globalThis);
