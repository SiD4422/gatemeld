const assert = require('assert'), path = require('path');
const DL = require(path.join(__dirname, '..', 'deeplink.js')); let n = 0;
function t(name, fn) { try { fn(); n++; } catch (e) { console.error('FAIL', name, '\n  ', e.message); process.exitCode = 1; } }
const store = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, _m: m }; };

t('valid template id', () => assert.deepStrictEqual(DL.parse('?tmpl=halfadder'), { kind: 'tmpl', id: 'halfadder' }));
['?tmpl=../../etc/passwd', '?tmpl=a b', '?tmpl=<script>', '?tmpl=' + 'a'.repeat(41), '?tmpl=', '?tmpl=javascript:alert(1)', '?tmpl=x%00y', '', '?other=1', '?circuit=', '?circuit=%3Cscript%3E', '?circuit=' + 'A'.repeat(400001)]
  .forEach(q => t('rejects hostile/invalid query ' + q.slice(0, 30), () => assert.strictEqual(DL.parse(q), null)));
t('circuit wins over tmpl', () => assert.strictEqual(DL.parse('?tmpl=halfadder&circuit=eyJhIjoxfQ==').kind, 'circuit'));
t('invalid circuit falls back to a valid tmpl', () => assert.strictEqual(DL.parse('?circuit=!!&tmpl=mux').kind, 'tmpl'));

// '+' / '/' / '=' survive the share round trip (the old link format lost '+')
let state, q;
for (let i = 0; i < 400 && !(q && /%2B/.test(q)); i++) { state = { gates: [{ id: 1, type: 'INPUT', label: '>>>???' + i }], connections: [], nextId: 2 }; q = DL.shareQuery(state); }
t('found a state whose base64 contains "+"', () => assert(/%2B/.test(q)));
t('new share link round-trips through URLSearchParams', () => { const d = DL.parse(q); assert.strictEqual(d.kind, 'circuit'); assert.deepStrictEqual(DL.decodeCircuit(d.b64), state); });
t('OLD raw share link (unencoded "+") still loads', () => {
  const raw = DL.encodeCircuit(state); assert(raw.includes('+'));
  const d = DL.parse('?circuit=' + raw);               // URLSearchParams turns '+' into ' ' here
  assert.deepStrictEqual(DL.decodeCircuit(d.b64), state);
});
t('decodeCircuit returns null on garbage', () => { assert.strictEqual(DL.decodeCircuit('AAAA'), null); assert.strictEqual(DL.decodeCircuit('###'), null); });

t('stash -> consume restores the template link and clears it', () => { const s = store(); assert(DL.stash('?tmpl=fulladder', s)); assert.strictEqual(DL.consume(s), '?tmpl=fulladder'); assert.strictEqual(DL.consume(s), ''); });
t('stash -> consume restores a circuit link (percent-encoded)', () => { const s = store(); DL.stash(q, s); const out = DL.consume(s); assert(out.startsWith('?circuit=')); assert.deepStrictEqual(DL.decodeCircuit(DL.parse(out).b64), state); });
t('nothing valid -> nothing stashed', () => { const s = store(); assert.strictEqual(DL.stash('?tmpl=../x', s), false); assert.strictEqual(DL.consume(s), ''); });
t('expired entry is discarded', () => { const s = store(); DL.stash('?tmpl=mux', s); const o = JSON.parse(s._m[DL.KEY]); o.t -= DL.TTL_MS + 1000; s._m[DL.KEY] = JSON.stringify(o); assert.strictEqual(DL.consume(s), ''); });
t('tampered stash entry is re-validated', () => { const s = store(); s._m[DL.KEY] = JSON.stringify({ d: { kind: 'tmpl', id: '../../evil' }, t: Date.now() }); assert.strictEqual(DL.consume(s), ''); s._m[DL.KEY] = '{not json'; assert.strictEqual(DL.consume(s), ''); });
console.log(`deep-link tests: ${n} passed${process.exitCode ? ', SOME FAILED' : ''}`);
