/* cloudsync.js: autosave timing, conflicts, offline queue, errors. Fake cloud + fake clock, no browser. */
const assert = require('assert'), path = require('path');
const NXSync = require(path.join(__dirname, '..', 'cloudsync.js'));
let n = 0; const pend = [];
function t(name, fn) { pend.push([name, fn]); }

function rig(opts = {}) {
  let clock = 1000000, doc = { gates: [1], connections: [] };                      // the "editor"
  const db = new Map(), mem = {}, statuses = []; let seq = 0, mode = 'ok';          // mode: ok | offline | quota | error
  const store = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  const err = (code, m) => Object.assign(new Error(m || code), { code });
  const cloud = {
    calls: [],
    async create(r) { this.calls.push('create'); if (mode === 'offline') throw err('offline'); if (mode === 'quota') throw err('quota'); if (mode === 'error') throw err('error');
      const row = { id: 'c' + ++seq, name: r.name, description: r.description || '', data: JSON.parse(JSON.stringify(r.data)), version: 1 }; db.set(row.id, row); return { ...row }; },
    async update(id, v, p) { this.calls.push('update'); if (mode === 'offline') throw err('offline'); if (mode === 'error') throw err('error');
      const cur = db.get(id); if (!cur) throw err('not_found'); if (cur.version !== v) throw Object.assign(err('conflict'), { current: JSON.parse(JSON.stringify(cur)) });
      Object.assign(cur, { name: p.name, description: p.description, data: JSON.parse(JSON.stringify(p.data)), version: cur.version + 1 }); return { ...cur }; },
    async get(id) { const r = db.get(id); if (!r) throw err('not_found'); return JSON.parse(JSON.stringify(r)); },
    async getVersion(id, v) { return { circuit_id: id, version: v, name: 'old', data: { gates: [9, 9], connections: [] } }; }
  };
  const applied = [];
  const sync = NXSync.create({ cloud, now: () => clock, storage: store, userId: 'u1', onStatus: s => statuses.push(s.status),
    serialize: () => JSON.stringify(doc), snapshot: () => JSON.parse(JSON.stringify(doc)), apply: d => { if (opts.applyFails) return false; applied.push(d); doc = JSON.parse(JSON.stringify(d)); return true; } });
  return { sync, cloud, db, mem, statuses, applied,
    edit(v) { doc = { gates: [...doc.gates, v === undefined ? doc.gates.length + 1 : v], connections: [] }; }, doc: () => doc,
    advance(ms) { clock += ms; return clock; }, mode(m) { mode = m; }, remote(patch) { const r = [...db.values()][0]; Object.assign(r, patch, { version: r.version + 1 }); return r; },
    async settle() { for (let i = 0; i < 6; i++) await Promise.resolve(); await new Promise(r => setImmediate(r)); } };
}

t('first save creates the circuit and links it', async () => { const r = rig(); const row = await r.sync.save({ name: 'Adder', description: 'd' }); assert.strictEqual(row.version, 1); assert.deepStrictEqual(r.cloud.calls, ['create']); assert.strictEqual(r.sync.state().status, 'saved'); assert.strictEqual(r.sync.state().link.name, 'Adder'); });
t('without a link nothing is ever autosaved', async () => { const r = rig(); r.edit(); r.advance(60000); r.sync.tick(); r.sync.tick(); assert.deepStrictEqual(r.cloud.calls, []); assert.strictEqual(r.sync.state().status, 'local'); });
t('an edit makes it "dirty" first, and autosave waits for a quiet period and the minimum interval', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.edit(); r.sync.tick(); assert.strictEqual(r.sync.state().status, 'dirty');
  r.advance(r.sync.QUIET_MS + 10); r.sync.tick(); await r.settle(); assert.strictEqual(r.cloud.calls.length, 1, 'min interval since last save not reached');
  r.advance(r.sync.MIN_INTERVAL_MS); r.sync.tick(); await r.settle(); assert.deepStrictEqual(r.cloud.calls, ['create', 'update']); assert.strictEqual(r.sync.state().status, 'saved');
});
t('continuous editing postpones autosave (needs a quiet period)', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.advance(r.sync.MIN_INTERVAL_MS + 1);
  for (let i = 0; i < 6; i++) { r.edit(); r.sync.tick(); r.advance(1000); } await r.settle(); assert.strictEqual(r.cloud.calls.length, 1);
  r.advance(r.sync.QUIET_MS + 1); r.sync.tick(); await r.settle(); assert.strictEqual(r.cloud.calls.length, 2);
});
t('autosave can be switched off; the user can still save explicitly', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.sync.setAutosave(false); r.edit(); r.sync.tick(); r.advance(100000); r.sync.tick(); await r.settle(); assert.strictEqual(r.cloud.calls.length, 1); assert.strictEqual(r.sync.state().status, 'dirty');
  await r.sync.save(); assert.strictEqual(r.sync.state().status, 'saved'); assert.strictEqual(r.db.get('c1').version, 2);
});
t('two overlapping saves send ONE request', async () => { const r = rig(); const a = r.sync.save({ name: 'A' }), b = r.sync.save({ name: 'A' }); await Promise.all([a, b]); assert.deepStrictEqual(r.cloud.calls, ['create']); });
t('edits made while a save is in flight stay "dirty" (not marked saved)', async () => {
  const r = rig(); const p = r.sync.save({ name: 'A' }); r.edit(); await p; assert.strictEqual(r.sync.state().status, 'dirty');
});
t('later saves keep the name and send the expected version', async () => { const r = rig(); await r.sync.save({ name: 'Keep', description: 'x' }); r.edit(); await r.sync.save(); assert.strictEqual(r.db.get('c1').name, 'Keep'); assert.strictEqual(r.db.get('c1').version, 2); assert.strictEqual(r.sync.state().link.version, 2); });

t('conflict: another device changed it -> status conflict, autosave stops', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.remote({ data: { gates: [7, 7, 7], connections: [] } }); r.edit();
  await assert.rejects(r.sync.save(), e => e.code === 'conflict'); assert.strictEqual(r.sync.state().status, 'conflict');
  const calls = r.cloud.calls.length; r.advance(999999); r.sync.tick(); await r.settle(); assert.strictEqual(r.cloud.calls.length, calls);
});
t('conflict -> keep mine: overwrites with the remote version as base', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.remote({ data: { gates: [7], connections: [] } }); r.edit(55); await assert.rejects(r.sync.save());
  await r.sync.resolve('mine'); assert.strictEqual(r.sync.state().status, 'saved'); assert.ok(r.db.get('c1').data.gates.includes(55)); assert.strictEqual(r.db.get('c1').version, 3);
});
t('conflict -> use theirs: editor receives the remote circuit, nothing is overwritten', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.remote({ data: { gates: [7, 8], connections: [] } }); r.edit(55); await assert.rejects(r.sync.save());
  await r.sync.resolve('theirs'); assert.deepStrictEqual(r.doc().gates, [7, 8]); assert.strictEqual(r.sync.state().status, 'saved'); assert.strictEqual(r.sync.state().link.version, 2); assert.ok(!r.db.get('c1').data.gates.includes(55));
});
t('conflict -> save as copy: new circuit named "... (copy)", original untouched, editor linked to the copy', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.remote({ data: { gates: [7], connections: [] } }); r.edit(55); await assert.rejects(r.sync.save());
  await r.sync.resolve('copy'); assert.strictEqual(r.db.size, 2); assert.strictEqual(r.db.get('c2').name, 'A (copy)'); assert.ok(r.db.get('c2').data.gates.includes(55)); assert.ok(!r.db.get('c1').data.gates.includes(55)); assert.strictEqual(r.sync.state().link.id, 'c2');
});
t('conflict resolved with "mine" but changed AGAIN meanwhile -> a new conflict, not a silent overwrite', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.remote({ data: { gates: [1], connections: [] } }); r.edit(); await assert.rejects(r.sync.save());
  const sneaky = r.cloud.update.bind(r.cloud); r.cloud.update = async (...a) => { r.remote({ data: { gates: [4], connections: [] } }); return sneaky(...a); };
  await assert.rejects(r.sync.resolve('mine'), e => e.code === 'conflict'); assert.strictEqual(r.sync.state().status, 'conflict');
});

t('offline: the save is queued (no exception), draft persisted, status offline', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.edit(77); r.mode('offline'); const res = await r.sync.save(); assert.strictEqual(res, null);
  assert.strictEqual(r.sync.state().status, 'offline'); const p = r.sync.pending(); assert.ok(p && p.data.gates.includes(77) && p.id === 'c1');
});
t('offline retry follows the backoff 5s, 10s, 20s, 40s, 60s, 60s', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.mode('offline'); const gaps = [];
  for (let i = 0; i < 6; i++) { r.edit(); await r.sync.save(); gaps.push(r.sync.state().retryAt - r.advance(0)); }
  assert.deepStrictEqual(gaps, [5000, 10000, 20000, 40000, 60000, 60000]);
  r.mode('ok'); r.advance(60000); await r.sync.save(); assert.strictEqual(r.sync.state().fails, 0, 'success resets the backoff');
});
t('offline: no retry before the backoff time, retry after it, and the queue is cleared on success', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.edit(); r.mode('offline'); await r.sync.save(); const failed = r.cloud.calls.length;
  r.advance(r.sync.MIN_INTERVAL_MS); r.sync.tick(); r.sync.tick(); await r.settle(); assert.strictEqual(r.cloud.calls.length, failed, 'must wait for backoff');
  r.advance(6000); r.mode('ok'); r.sync.tick(); r.sync.tick(); await r.settle(); r.sync.tick(); await r.settle();
  assert.ok(r.cloud.calls.length > failed); assert.strictEqual(r.sync.state().status, 'saved'); assert.strictEqual(r.sync.pending(), null);
});
t('retryNow (browser "online" event) retries immediately', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.edit(); r.mode('offline'); await r.sync.save(); r.mode('ok'); await r.sync.retryNow(); await r.settle(); assert.strictEqual(r.sync.state().status, 'saved'); assert.strictEqual(r.db.get('c1').version, 2);
});
t('quota / server errors: status error, error surfaced, and NO automatic retry loop', async () => {
  const r = rig(); r.mode('quota'); await assert.rejects(r.sync.save({ name: 'A' }), e => e.code === 'quota'); assert.strictEqual(r.sync.state().status, 'error');
  r.mode('ok'); const calls = r.cloud.calls.length; r.advance(999999); r.sync.tick(); await r.settle(); assert.strictEqual(r.cloud.calls.length, calls);
});
t('a discarded pending draft is gone', async () => { const r = rig(); await r.sync.save({ name: 'A' }); r.edit(); r.mode('offline'); await r.sync.save(); assert.ok(r.sync.pending()); r.sync.discardPending(); assert.strictEqual(r.sync.pending(), null); });

t('a draft queued offline in an earlier session can be restored and is saved against the version it was based on', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.edit(42); r.mode('offline'); await r.sync.save(); const draft = r.sync.pending(); r.mode('ok');
  const r2 = rig(); r2.db.set('c1', JSON.parse(JSON.stringify(r.db.get('c1')))); r2.sync.attach(r2.db.get('c1')); r2.sync.detach();
  await r2.sync.restoreDraft(draft); assert.ok(r2.db.get('c1').data.gates.includes(42)); assert.strictEqual(r2.sync.state().status, 'saved'); assert.strictEqual(r2.sync.pending(), null);
});
t('restoring a draft whose circuit changed meanwhile ends in a conflict, never a silent overwrite', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.edit(42); r.mode('offline'); await r.sync.save(); const draft = r.sync.pending(); r.mode('ok'); r.remote({ data: { gates: [5], connections: [] } });
  await assert.rejects(r.sync.restoreDraft(draft), e => e.code === 'conflict'); assert.strictEqual(r.sync.state().status, 'conflict'); assert.deepStrictEqual(r.db.get('c1').data.gates, [5]);
});
t('open(): loads and links; "could not display" leaves the previous link alone', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); r.db.set('x9', { id: 'x9', name: 'Other', description: '', data: { gates: [3], connections: [] }, version: 4 });
  await r.sync.open('x9'); assert.deepStrictEqual(r.doc().gates, [3]); assert.strictEqual(r.sync.state().link.id, 'x9'); assert.strictEqual(r.sync.state().status, 'saved');
  const bad = rig({ applyFails: true }); bad.db.set('y', { id: 'y', name: 'Y', description: '', data: {}, version: 1 }); await assert.rejects(bad.sync.open('y'), e => e.code === 'invalid'); assert.strictEqual(bad.sync.state().link, null);
});
t('open() of a missing circuit rejects with not_found', async () => { const r = rig(); await assert.rejects(r.sync.open('nope'), e => e.code === 'not_found'); });
t('restoring an old version changes the editor and marks the circuit dirty (it is not saved until you save)', async () => {
  const r = rig(); await r.sync.save({ name: 'A' }); await r.sync.openVersion('c1', 1); assert.deepStrictEqual(r.doc().gates, [9, 9]); r.sync.tick(); assert.strictEqual(r.sync.state().status, 'dirty'); assert.strictEqual(r.cloud.calls.length, 1);
});
t('detach() forgets the link', async () => { const r = rig(); await r.sync.save({ name: 'A' }); r.sync.detach(); assert.strictEqual(r.sync.state().status, 'local'); assert.strictEqual(r.sync.state().link, null); });
t('status changes are reported in order', async () => { const r = rig(); await r.sync.save({ name: 'A' }); assert.deepStrictEqual(r.statuses, ['saving', 'saved']); });

(async () => {
  for (const [name, fn] of pend) { try { await fn(); n++; } catch (e) { console.error('FAIL', name, '\n  ', e.message); process.exitCode = 1; } }
  console.log(`cloud sync tests: ${n} passed${process.exitCode ? ', SOME FAILED' : ''}`);
})();
