/* cloud.js — GateMeld (by Nodexi) cloud data layer (Supabase). Active only when nx-config.js provides supabaseUrl + supabaseAnonKey.
 * Every function returns a Promise and rejects with an Error whose `.code` is one of:
 *   offline · auth · quota · invalid · denied · duplicate · conflict · not_found · error        (conflict carries `.current`) */
(function () {
  'use strict';
  var CFG = window.NX_CONFIG || {};
  var API = window.NXCloud = { enabled: false, config: CFG };
  if (!CFG.supabaseUrl || !CFG.supabaseAnonKey || !window.supabase || !window.supabase.createClient) return;
  API.enabled = true;

  var sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
    auth: { storageKey: 'nx-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  API.client = sb;

  var LIST = 'id,name,description,gate_count,wire_count,version,updated_at,created_at,deleted_at';

  function classify(err) {
    var m = String((err && err.message) || ''), c = err && err.code, s = err && err.status;
    if (/Failed to fetch|NetworkError|fetch failed|Load failed|network request failed|AuthRetryableFetchError/i.test(m + ' ' + (err && err.name)) || s === 0) return 'offline';
    if (c === '23514') return 'invalid';
    if (c === 'P0001' && /quota/i.test(m)) return 'quota';
    if (c === '23505') return 'duplicate';
    if (c === '42501') return 'denied';
    if (s === 401 || c === 'PGRST301' || c === 'PGRST303' || /JWT|invalid_credentials|not authenticated/i.test(m + ' ' + (err && err.code))) return 'auth';
    return 'error';
  }
  function fail(err, code) { var e = new Error((err && err.message) || 'Cloud request failed'); e.code = code || classify(err); e.detail = err; throw e; }
  function ok(r) { if (r.error) fail(r.error); return r.data; }
  function me(session) {
    var u = session && session.user; if (!u) return null;
    var md = u.user_metadata || {};
    return { id: u.id, email: u.email, name: md.display_name || (u.email || '').split('@')[0], consentAt: md.consent_at || null };
  }

  /* ---------------- accounts ---------------- */
  API.user = function () { return sb.auth.getSession().then(function (r) { return me(r.data && r.data.session); }); };
  API.onAuth = function (fn) { return sb.auth.onAuthStateChange(function (ev, session) { fn(ev, me(session)); }); };
  API.signUp = function (o) {
    return sb.auth.signUp({ email: o.email, password: o.password, options: { data: { display_name: (o.name || '').slice(0, 60), consent_at: new Date().toISOString() }, emailRedirectTo: location.origin + '/login.html' } })
      .then(function (r) { if (r.error) fail(r.error, /already|registered/i.test(r.error.message) ? 'duplicate' : null); return { signedIn: !!r.data.session, needsConfirmation: !r.data.session }; });
  };
  API.signIn = function (email, password) { return sb.auth.signInWithPassword({ email: email, password: password }).then(function (r) { if (r.error) fail(r.error, /invalid/i.test(r.error.message) ? 'auth' : null); return me(r.data.session); }); };
  API.oauth = function (provider) { return sb.auth.signInWithOAuth({ provider: provider, options: { redirectTo: location.origin + '/login.html' } }).then(function (r) { if (r.error) fail(r.error); }); };
  API.resetPassword = function (email) { return sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/login.html?reset=1' }).then(function (r) { if (r.error) fail(r.error); }); };
  API.setPassword = function (pw) { return sb.auth.updateUser({ password: pw }).then(function (r) { if (r.error) fail(r.error); }); };
  API.signOut = function () { return sb.auth.signOut().then(function () {}, function () {}); };
  API.profile = function () { return sb.from('profiles').select('display_name,role,consent_at,created_at').maybeSingle().then(ok); };
  /* Allowed display name: 1-30 chars, letters/digits/spaces/underscore/hyphen/dot/apostrophe */
  var DISPLAY_NAME_RE = /^[A-Za-z0-9 _\-\.']{1,30}$/;
  API.setName = function (name) {
    name = String(name || '').trim().slice(0, 30);
    if (!name) { var e = new Error('Please enter a name'); e.code = 'invalid'; return Promise.reject(e); }
    if (!DISPLAY_NAME_RE.test(name)) { var e2 = new Error('Display name may only contain letters, digits, spaces, underscores, hyphens, dots and apostrophes (max 30 chars)'); e2.code = 'invalid'; return Promise.reject(e2); }
    return sb.auth.getSession().then(function (s) { var id = s.data.session && s.data.session.user.id; return sb.from('profiles').update({ display_name: name }).eq('id', id).select('display_name'); })
      .then(ok).then(function () { return sb.auth.updateUser({ data: { display_name: name } }); }).then(function () { return name; });
  };

  /* ---------------- circuits ---------------- */
  API.list = function (o) { var q = sb.from('circuits').select(LIST).order('updated_at', { ascending: false }); q = (o && o.trash) ? q.not('deleted_at', 'is', null) : q.is('deleted_at', null); return q.then(ok); };
  API.get = function (id) { return sb.from('circuits').select('*').eq('id', id).maybeSingle().then(ok).then(function (r) { if (!r) { var e = new Error('Circuit not found'); e.code = 'not_found'; throw e; } return r; }); };
  API.create = function (row) { return sb.from('circuits').insert({ name: row.name, description: row.description || '', data: row.data, client_id: row.client_id || null }).select(LIST).single().then(ok); };
  API.update = function (id, expectedVersion, patch) {
    return sb.from('circuits').update(patch).eq('id', id).eq('version', expectedVersion).select(LIST).then(ok).then(function (rows) {
      if (rows.length) return rows[0];
      return sb.from('circuits').select('*').eq('id', id).maybeSingle().then(ok).then(function (cur) {
        var e = new Error(cur ? 'This circuit was changed somewhere else.' : 'Circuit not found'); e.code = cur ? 'conflict' : 'not_found'; e.current = cur; throw e; });
    });
  };
  API.rename = function (id, name, description) { var p = { name: name }; if (description !== undefined) p.description = description; return sb.from('circuits').update(p).eq('id', id).select(LIST).then(ok); };
  API.trash = function (id) { return sb.from('circuits').update({ deleted_at: new Date().toISOString() }).eq('id', id).select('id').then(ok); };
  API.restore = function (id) { return sb.from('circuits').update({ deleted_at: null }).eq('id', id).select('id').then(ok); };
  API.remove = function (id) { return sb.from('circuits').delete().eq('id', id).select('id').then(ok); };
  API.versions = function (id) { return sb.from('circuit_versions').select('version,name,saved_at').eq('circuit_id', id).order('version', { ascending: false }).then(ok); };
  API.getVersion = function (id, v) { return sb.from('circuit_versions').select('*').eq('circuit_id', id).eq('version', v).maybeSingle().then(ok).then(function (r) { if (!r) { var e = new Error('Version not found'); e.code = 'not_found'; throw e; } return r; }); };
  /* one-time import of local saves: rows = [{client_id,name,description,data}]; duplicates (same client_id) are skipped, so it is safe to repeat */
  API.importMany = function (rows) {
    if (!rows.length) return Promise.resolve(0);
    return sb.from('circuits').upsert(rows, { onConflict: 'owner_id,client_id', ignoreDuplicates: true }).select('id').then(ok).then(function (r) { return r.length; });
  };
  API.exportMyData = function () { return sb.rpc('export_my_data').then(ok); };
  API.purgeTrash = function () { return sb.rpc('purge_my_trash').then(ok); };
  API.deleteAccount = function () { return sb.rpc('delete_my_account').then(function (r) { if (r.error) fail(r.error); return API.signOut(); }); };
})();
