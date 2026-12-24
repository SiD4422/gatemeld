/* circuit.js must (a) pass every valid circuit through unchanged and (b) safely reject/clean hostile or broken data. */
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(root, 'gates.js'), 'utf8') + '\nthis.T=TEMPLATES;this.D=GATE_DEFS;', ctx);
const { sanitize, LIMITS } = require(path.join(root, 'circuit.js'));
const D = ctx.D; let n = 0;
function t(name, fn) { try { fn(); n++; } catch (e) { console.error('FAIL', name, '\n  ', e.message); process.exitCode = 1; } }

for (const [key, tpl] of Object.entries(ctx.T)) t('template passes through unchanged: ' + key, () => {
  const r = sanitize({ gates: tpl.gates, connections: tpl.connections }, D);
  assert(r.ok, r.error); assert.deepStrictEqual(r.warnings, []);
  assert.strictEqual(r.circuit.gates.length, tpl.gates.length);
  tpl.gates.forEach((g, i) => { const o = r.circuit.gates[i]; assert.strictEqual(o.id, g.id); assert.strictEqual(o.type, g.type); assert.strictEqual(o.x, g.x); assert.strictEqual(o.y, g.y); assert.strictEqual(o.label, g.label || ''); assert.strictEqual(o.value, g.type === 'INPUT' && g.value ? 1 : 0); });
  // JSON-normalise: template arrays come from the vm sandbox realm (different prototypes), the values are what matter
  assert.strictEqual(JSON.stringify(r.circuit.connections), JSON.stringify(tpl.connections.map(c => ({ fromId: c.fromId, fromPin: c.fromPin || 0, toId: c.toId, toPin: c.toPin || 0 }))));
});

const bad = [null, undefined, 5, 'x', [], {}, { gates: 'x' }, { gates: {} }, { gates: [], connections: 7 }, { gates: [{ id: 1, type: 'NOPE' }] }, { gates: [null, 3, 'a'] }];
bad.forEach((b, i) => t('rejects malformed input #' + i, () => { const r = sanitize(b, D); assert.strictEqual(r.ok && r.circuit.gates.length > 0, false); }));
t('empty circuit is valid', () => { const r = sanitize({ gates: [], connections: [] }, D); assert(r.ok); assert.strictEqual(r.circuit.nextId, 1); });
t('missing connections list is tolerated (old exports)', () => { assert(sanitize({ gates: [{ id: 1, type: 'INPUT', x: 0, y: 0 }] }, D).ok); });
t('unknown / prototype-ish types are dropped', () => {
  const r = sanitize({ gates: [{ id: 1, type: 'constructor' }, { id: 2, type: '__proto__' }, { id: 3, type: 'toString' }, { id: 4, type: 'AND', x: 0, y: 0 }] }, D);
  assert(r.ok); assert.deepStrictEqual(r.circuit.gates.map(g => g.id), [4]); assert(r.warnings.length);
});
t('duplicate ids keep the first', () => { const r = sanitize({ gates: [{ id: 1, type: 'AND' }, { id: 1, type: 'OR' }] }, D); assert.strictEqual(r.circuit.gates.length, 1); assert.strictEqual(r.circuit.gates[0].type, 'AND'); });
t('bad ids rejected (0, negative, float, string, huge)', () => { const r = sanitize({ gates: [{ id: 0, type: 'AND' }, { id: -3, type: 'AND' }, { id: 1.5, type: 'AND' }, { id: '7', type: 'AND' }, { id: 2e9, type: 'AND' }, { id: 5, type: 'AND' }] }, D); assert.deepStrictEqual(r.circuit.gates.map(g => g.id), [5]); });
t('coordinates are finite and clamped', () => {
  const r = sanitize(JSON.parse('{"gates":[{"id":1,"type":"AND","x":1e999,"y":-1e999},{"id":2,"type":"AND","x":9999999,"y":"abc"},{"id":3,"type":"AND","x":null,"y":NaN2}]}'.replace('NaN2', '1')), D);
  const g = r.circuit.gates; assert.strictEqual(g[0].x, 0); assert.strictEqual(g[0].y, 0); assert.strictEqual(g[1].x, LIMITS.coord); assert.strictEqual(g[1].y, 0); assert.strictEqual(g[2].x, 0);
});
t('labels: non-strings dropped, control chars stripped, length capped (markup is kept as inert text)', () => {
  const r = sanitize({ gates: [{ id: 1, type: 'INPUT', label: 5 }, { id: 2, type: 'INPUT', label: 'a\u0000b\nc' }, { id: 3, type: 'INPUT', label: 'x'.repeat(500) }, { id: 4, type: 'INPUT', label: '<img src=x onerror=alert(1)>' }] }, D);
  assert.strictEqual(r.circuit.gates[0].label, ''); assert.strictEqual(r.circuit.gates[1].label, 'abc'); assert.strictEqual(r.circuit.gates[2].label.length, LIMITS.label); assert(r.circuit.gates[3].label.includes('<img'));
});
t('only known fields survive (no prototype pollution, no extras)', () => {
  const r = sanitize(JSON.parse('{"__proto__":{"polluted":1},"gates":[{"id":1,"type":"AND","x":0,"y":0,"__proto__":{"evil":1},"constructor":"x","onclick":"alert(1)"}]}'), D);
  assert.deepStrictEqual(Object.keys(r.circuit.gates[0]).sort(), ['clockVal', 'id', 'label', 'nq', 'prevClk', 'q', 'type', 'value', 'x', 'y']);
  assert.strictEqual({}.polluted, undefined); assert.strictEqual({}.evil, undefined);
});
t('wires: missing gates, bad pins, wire into an INPUT, second wire into the same pin are dropped', () => {
  const g = [{ id: 1, type: 'INPUT' }, { id: 2, type: 'INPUT' }, { id: 3, type: 'AND' }, { id: 4, type: 'OUTPUT' }];
  const c = [{ fromId: 1, toId: 3, toPin: 0 }, { fromId: 2, toId: 3, toPin: 0 }, { fromId: 2, toId: 3, toPin: 1 }, { fromId: 9, toId: 3 }, { fromId: 1, toId: 3, toPin: 5 }, { fromId: 1, toId: 3, toPin: -1 }, { fromId: 3, fromPin: 1, toId: 4 }, { fromId: 3, toId: 1 }, { fromId: 3, toId: 4 }, { fromId: 'a', toId: 4 }, 7, null];
  const r = sanitize({ gates: g, connections: c }, D);
  assert.deepStrictEqual(r.circuit.connections.map(x => [x.fromId, x.toId, x.toPin]), [[1, 3, 0], [2, 3, 1], [3, 4, 0]]); assert(r.warnings.some(w => /wire/.test(w)));
});
t('nextId is always above every id', () => {
  assert.strictEqual(sanitize({ gates: [{ id: 7, type: 'AND' }], nextId: 3 }, D).circuit.nextId, 8);
  assert.strictEqual(sanitize({ gates: [{ id: 7, type: 'AND' }], nextId: 50 }, D).circuit.nextId, 50);
  assert.strictEqual(sanitize({ gates: [{ id: 7, type: 'AND' }], nextId: 'x' }, D).circuit.nextId, 8);
});
t('size limits are enforced', () => {
  const many = Array.from({ length: LIMITS.gates + 1 }, (_, i) => ({ id: i + 1, type: 'AND' }));
  assert.strictEqual(sanitize({ gates: many }, D).ok, false);
  assert.strictEqual(sanitize({ gates: [{ id: 1, type: 'AND' }], connections: new Array(LIMITS.wires + 1).fill({}) }, D).ok, false);
  assert(sanitize({ gates: many.slice(0, LIMITS.gates) }, D).ok);
});
t('T_FF fallingEdge setting is preserved (only for T_FF, only when strictly true)', () => {
  const r = sanitize({ gates: [{ id: 1, type: 'T_FF', fallingEdge: true }, { id: 2, type: 'T_FF', fallingEdge: 'yes' }, { id: 3, type: 'D_FF', fallingEdge: true }] }, D);
  assert.strictEqual(r.circuit.gates[0].fallingEdge, true); assert.strictEqual(r.circuit.gates[1].fallingEdge, undefined); assert.strictEqual(r.circuit.gates[2].fallingEdge, undefined);
});
t('INPUT value is normalised to 0/1', () => { assert.strictEqual(sanitize({ gates: [{ id: 1, type: 'INPUT', value: 'yes' }] }, D).circuit.gates[0].value, 1); assert.strictEqual(sanitize({ gates: [{ id: 1, type: 'AND', value: 1 }] }, D).circuit.gates[0].value, 0); });
console.log(`circuit validator tests: ${n} passed${process.exitCode ? ', SOME FAILED' : ''}`);
