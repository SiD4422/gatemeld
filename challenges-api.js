/* challenges-api.js — everything the challenge / leaderboard / certificate pages ask of the server (via the Supabase client in cloud.js).
 * Every function returns a Promise and rejects with an Error whose `.code` is: offline · auth · rate_limited · not_found · error. */
(function () {
  'use strict';
  var API = window.NXChallengesAPI = { available: false };
  if (!window.NXCloud || !NXCloud.enabled) return;
  API.available = true;
  var sb = NXCloud.client, cfg = NXCloud.config;

  function err(msg, code, extra) { var e = new Error(msg); e.code = code; if (extra) e.detail = extra; return e; }
  function classify(e) {
    var m = String((e && e.message) || ''), c = e && e.code;
    if (/Failed to fetch|NetworkError|fetch failed|Load failed|network/i.test(m) || (e && e.name === 'TypeError')) return 'offline';
    if (c === '28000' || c === 'PGRST301' || /JWT|not signed in/i.test(m)) return 'auth';
    if (c === '42501') return 'auth';
    return 'error';
  }
  function wrap(p) { return p.then(function (r) { if (r.error) { var e = new Error(r.error.message); e.code = classify(r.error); e.pg = r.error.code; throw e; } return r.data; }, function (e) { var x = new Error(e.message); x.code = classify(e); throw x; }); }

  API.leaderboard = function (o) { o = o || {}; return wrap(sb.rpc('get_leaderboard', { p_limit: o.limit || 500, p_offset: o.offset || 0, p_tier: o.tier || null })); };
  API.publicProfile = function (id) { return wrap(sb.rpc('get_public_profile', { p_public_id: id })); };
  API.verifyCertificate = function (id) { return wrap(sb.rpc('verify_certificate', { p_id: id })); };
  API.issueCertificate = function (tier, name) { return wrap(sb.rpc('issue_certificate', { p_tier: tier, p_name: name })); };
  API.mySubmissions = function () { return wrap(sb.from('challenge_submissions').select('challenge_id,gate_count,wire_count,completed_at')); };
  API.myCertificates = function () { return wrap(sb.from('certificates').select('id,tier,holder_name,issued_at,challenge_ids').order('issued_at')); };
  API.myProfile = function () { return wrap(sb.from('profiles').select('id,display_name,solved_count,rank_points,tier,public_id,leaderboard_public,share_solutions').maybeSingle()); };
  API.setFlags = function (patch) {
    return API.myProfile().then(function (p) { if (!p) throw err('No profile', 'auth'); var upd = {}; ['leaderboard_public', 'share_solutions'].forEach(function (k) { if (typeof patch[k] === 'boolean') upd[k] = patch[k]; }); return wrap(sb.from('profiles').update(upd).eq('id', p.id).select('leaderboard_public,share_solutions').single()); });
  };
  /* the ONLY way to get an official result: the server re-checks the circuit with the real engine */
  /* report a profile for moderation */
  API.reportProfile = function (reportedId, reason) {
    return sb.auth.getSession().then(function (s) {
      var uid = s.data && s.data.session && s.data.session.user.id;
      if (!uid) throw err('Please sign in to report a profile.', 'auth');
      return wrap(sb.from('profile_reports').insert({ reporter_id: uid, reported_id: reportedId, reason: String(reason || '').trim().slice(0, 500) }));
    });
  };

  /* the ONLY way to get an official result: the server re-checks the circuit with the real engine */
  API.submit = function (challengeId, circuit) {
    return sb.auth.getSession().then(function (s) {
      var session = s.data && s.data.session; if (!session) throw err('Please sign in to submit for verification.', 'auth');
      return fetch(cfg.supabaseUrl + '/functions/v1/submit-challenge', { method: 'POST', headers: { authorization: 'Bearer ' + session.access_token, apikey: cfg.supabaseAnonKey, 'content-type': 'application/json' }, body: JSON.stringify({ challenge_id: challengeId, circuit: circuit }) });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 429) throw err(j.message || 'Too many attempts — wait a minute.', 'rate_limited');
        if (r.status === 401) throw err('Your sign-in has expired. Please sign in again.', 'auth');
        if (r.status === 404) throw err('This challenge is not known to the server.', 'not_found');
        if (!r.ok || !j.ok) throw err('The server could not check this right now.', 'error', j);
        return j;
      });
    }, function (e) { if (e && e.code) throw e; var x = new Error('You appear to be offline.'); x.code = 'offline'; throw x; });
  };
})();
