/* cloudsync.js — keeps ONE open circuit in step with its cloud copy: status, autosave, offline queue, conflicts.
 * Pure logic (no DOM, no Supabase): the cloud object and the editor are injected, so it is unit-tested in Node (tests/cloudsync.test.js).
 *
 * statuses: local (not saved to the cloud) · saved · dirty (changed, will autosave) · saving · offline (queued, will retry) · conflict · error */
(function (root) {
  var QUIET_MS = 2500, MIN_INTERVAL_MS = 20000, BACKOFF = [5000, 10000, 20000, 40000, 60000];
  function create(o) {
    var cloud = o.cloud, now = o.now || Date.now, store = o.storage, uid = o.userId || 'anon';
    var PENDING = 'lf_cloud_pending_' + uid;
    var S = { link: null, status: 'local', lastSaved: '', lastSeen: '', quietSince: 0, lastSaveAt: 0, saving: null, retryAt: 0, fails: 0, autosave: true, conflict: null, error: null, at: 0 };
    function emit(st) { S.status = st; S.at = now(); if (o.onStatus) o.onStatus(view()); }
    function view() { return { status: S.status, link: S.link && { id: S.link.id, name: S.link.name, description: S.link.description, version: S.link.version }, error: S.error, conflict: S.conflict, at: S.at, autosave: S.autosave, retryAt: S.retryAt, fails: S.fails }; }
    function setPending(d) { try { store && store.setItem(PENDING, JSON.stringify(d)); } catch (e) {} }
    function clearPending() { try { store && store.removeItem(PENDING); } catch (e) {} }
    function readPending() { try { var r = store && store.getItem(PENDING); return r ? JSON.parse(r) : null; } catch (e) { return null; } }

    function attach(row) { S.link = { id: row.id, name: row.name, description: row.description || '', version: row.version }; S.lastSaved = S.lastSeen = o.serialize(); S.conflict = null; S.error = null; S.fails = 0; S.retryAt = 0; clearPending(); emit('saved'); }
    function detach() { S.link = null; S.lastSaved = S.lastSeen = ''; S.conflict = null; S.error = null; S.fails = 0; emit('local'); }

    function save(meta) {
      if (S.saving) return S.saving;
      meta = meta || {};
      var snap = o.snapshot(), ser = o.serialize(), link = S.link;
      var name = meta.name || (link && link.name) || 'Untitled circuit', desc = meta.description !== undefined ? meta.description : (link ? link.description : '');
      emit('saving'); S.error = null;
      S.saving = Promise.resolve().then(function () {
        return link ? cloud.update(link.id, link.version, { name: name, description: desc, data: snap }) : cloud.create({ name: name, description: desc, data: snap });
      }).then(function (row) {
        S.link = { id: row.id, name: row.name, description: row.description || '', version: row.version };
        S.lastSaved = ser; S.lastSaveAt = now(); S.fails = 0; S.retryAt = 0; S.conflict = null; clearPending();
        S.lastSeen = o.serialize(); emit(S.lastSeen === ser ? 'saved' : 'dirty'); return row;
      }, function (e) {
        if (e && e.code === 'conflict') { S.conflict = { remote: e.current, mine: snap, name: name, description: desc }; emit('conflict'); throw e; }
        if (e && e.code === 'offline') { S.fails++; S.retryAt = now() + BACKOFF[Math.min(S.fails - 1, BACKOFF.length - 1)]; setPending({ id: link && link.id, version: link && link.version, name: name, description: desc, data: snap, ts: now() }); emit('offline'); return null; }
        S.error = e; S.fails++; emit('error'); throw e;
      }).then(function (r) { S.saving = null; return r; }, function (e) { S.saving = null; throw e; });
      return S.saving;
    }

    function tick() {
      if (!S.link || S.saving || S.status === 'conflict') return null;
      var cur = o.serialize();
      if (cur === S.lastSaved) { if (S.status !== 'saved' && S.status !== 'offline') emit('saved'); else if (S.status === 'offline' && !readPending()) emit('saved'); return null; }
      if (cur !== S.lastSeen) { S.lastSeen = cur; S.quietSince = now(); if (S.status !== 'dirty') emit('dirty'); return null; }
      if (!S.autosave || S.status === 'error') return null;
      if (now() - S.quietSince >= QUIET_MS && now() - S.lastSaveAt >= MIN_INTERVAL_MS && now() >= S.retryAt) return save().catch(function () {});
      return null;
    }
    function retryNow() { S.retryAt = 0; return tick() || (S.link && S.lastSaved !== o.serialize() ? save().catch(function () {}) : null); }

    function resolve(choice) {
      var c = S.conflict; if (!c) return Promise.resolve(null);
      if (choice === 'theirs') {
        var okApply = o.apply(c.remote.data); if (okApply === false) return Promise.reject(new Error('Could not open the other version'));
        attach(c.remote); return Promise.resolve(c.remote);
      }
      emit('saving');
      var p = choice === 'copy' ? cloud.create({ name: (c.name + ' (copy)').slice(0, 80), description: c.description, data: c.mine })
                                : cloud.update(S.link.id, c.remote.version, { name: c.name, description: c.description, data: c.mine });
      return p.then(function (row) { S.conflict = null; S.link = { id: row.id, name: row.name, description: row.description || '', version: row.version }; S.lastSaved = o.serialize(); S.lastSeen = S.lastSaved; S.lastSaveAt = now(); clearPending(); emit('saved'); return row; },
                    function (e) { if (e && e.code === 'conflict') { S.conflict = { remote: e.current, mine: c.mine, name: c.name, description: c.description }; emit('conflict'); } else { S.error = e; emit('error'); } throw e; });
    }
        /* work that was queued while offline in an earlier session: put it back in the editor and save it (a conflict dialog follows if the cloud copy moved on) */
    function restoreDraft(p) {
      if (!p || o.apply(p.data) === false) return Promise.reject(Object.assign(new Error('The unsaved draft could not be displayed.'), { code: 'invalid' }));
      S.link = p.id ? { id: p.id, name: p.name, description: p.description || '', version: p.version } : null; S.conflict = null; S.fails = 0; S.retryAt = 0;
      return save({ name: p.name, description: p.description });
    }
    function open(id) { return cloud.get(id).then(function (row) { if (o.apply(row.data) === false) { var e = new Error('This circuit could not be displayed.'); e.code = 'invalid'; throw e; } attach(row); return row; }); }
    function openVersion(id, v) { return cloud.getVersion(id, v).then(function (r) { if (o.apply(r.data) === false) { var e = new Error('This version could not be displayed.'); e.code = 'invalid'; throw e; } S.lastSeen = ''; return r; }); }

    return { attach: attach, detach: detach, restoreDraft: restoreDraft, save: save, tick: tick, retryNow: retryNow, resolve: resolve, open: open, openVersion: openVersion, pending: readPending, discardPending: clearPending,
             setAutosave: function (v) { S.autosave = !!v; emit(S.status); }, state: view, QUIET_MS: QUIET_MS, MIN_INTERVAL_MS: MIN_INTERVAL_MS };
  }
  var API = { create: create };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.NXSync = API;
})(typeof window !== 'undefined' ? window : globalThis);
