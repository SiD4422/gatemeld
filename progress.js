/* progress.js — what this browser knows about the person's challenge progress (works offline, for guests and signed-in users).
 * "solved" here means: the checker passed in this browser.  "verified" means: the server re-checked it and recorded it.
 * Only verified solves count for the leaderboard and certificates; the server decides, this file only mirrors it. */
(function (root) {
  'use strict';
  var KEY = 'nx_challenges_v1', DRAFT = 'nx_chal_draft_';
  /* must equal public.nx_tier() in backend/supabase/migrations/0002 (tests/progress.test.js checks that) */
  var BRONZE_AT = 5, SILVER_AT = 15;
  function tierFor(solved, total) { return (total > 0 && solved >= total) ? 'gold' : solved >= SILVER_AT ? 'silver' : solved >= BRONZE_AT ? 'bronze' : null; }
  function next(solved, total) {   /* what is the next milestone and how many more are needed */
    if (total > 0 && solved >= total) return null;
    if (solved < BRONZE_AT) return { tier: 'bronze', need: BRONZE_AT - solved };
    if (solved < SILVER_AT) return { tier: 'silver', need: SILVER_AT - solved };
    return { tier: 'gold', need: total - solved };
  }
  function create(storage, opts) {
    opts = opts || {}; var key = opts.key || KEY;
    function load() {
      try { var o = JSON.parse(storage.getItem(key) || 'null'); if (o && o.v === 1 && o.solved && typeof o.solved === 'object' && !Array.isArray(o.solved)) return o; } catch (e) { /* corrupt or unavailable */ }
      return { v: 1, solved: {} };
    }
    function save(o) { try { storage.setItem(key, JSON.stringify(o)); return true; } catch (e) { return false; } }
    function own(o, id) { return Object.prototype.hasOwnProperty.call(o.solved, id); }
    return {
      all: function () { return load().solved; },
      get: function (id) { var o = load(); return own(o, id) ? o.solved[id] : null; },
      /* the checker passed here: remember the best (fewest-gate) design */
      mark: function (id, info) {
        var o = load(), prev = own(o, id) ? o.solved[id] : null;
        var rec = { gate_count: info.gate_count, wire_count: info.wire_count, at: prev ? prev.at : (info.at || new Date().toISOString()), verified: !!(prev && prev.verified), pending: !!(prev ? prev.pending : false), circuit: info.circuit };
        if (prev && prev.gate_count <= info.gate_count) { rec.gate_count = prev.gate_count; rec.wire_count = prev.wire_count; rec.circuit = prev.circuit; }
        o.solved[id] = rec; return save(o);
      },
      setVerified: function (id) { var o = load(); if (!own(o, id)) return false; o.solved[id].verified = true; o.solved[id].pending = false; return save(o); },
      setPending: function (id, v) { var o = load(); if (!own(o, id)) return false; o.solved[id].pending = !!v; return save(o); },
      /* rows = the person's own submissions as the server holds them */
      mergeServer: function (rows, validIds) {
        var o = load(); (rows || []).forEach(function (r) {
          if (!r || typeof r.challenge_id !== 'string' || (validIds && validIds.indexOf(r.challenge_id) === -1)) return;
          var cur = own(o, r.challenge_id) ? o.solved[r.challenge_id] : { circuit: null };
          o.solved[r.challenge_id] = { gate_count: r.gate_count, wire_count: r.wire_count || 0, at: r.completed_at || cur.at, verified: true, pending: false, circuit: cur.circuit || null };
        }); return save(o);
      },
      count: function (validIds) { var o = load(); return Object.keys(o.solved).filter(function (k) { return !validIds || validIds.indexOf(k) !== -1; }).length; },
      verifiedCount: function (validIds) { var o = load(); return Object.keys(o.solved).filter(function (k) { return o.solved[k].verified && (!validIds || validIds.indexOf(k) !== -1); }).length; },
      pendingIds: function () { var o = load(); return Object.keys(o.solved).filter(function (k) { return o.solved[k].pending && !o.solved[k].verified; }); },
      clear: function () { try { storage.removeItem(key); } catch (e) {} },
      getDraft: function (id) { try { var d = JSON.parse(storage.getItem(DRAFT + id) || 'null'); return d && Array.isArray(d.gates) && Array.isArray(d.connections) ? d : null; } catch (e) { return null; } },
      setDraft: function (id, circuit) { try { storage.setItem(DRAFT + id, JSON.stringify(circuit)); return true; } catch (e) { return false; } },
      clearDraft: function (id) { try { storage.removeItem(DRAFT + id); } catch (e) {} }
    };
  }
  var API = { create: create, tierFor: tierFor, next: next, BRONZE_AT: BRONZE_AT, SILVER_AT: SILVER_AT };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.NXProgress = API;
})(typeof window !== 'undefined' ? window : globalThis);
