/* Engine regression harness.
 * Loads the REAL gates.js (no mocks) into a sandbox and compares behaviour with tests/golden.json.
 *   node tests/engine.test.js            -> compare against golden
 *   node tests/engine.test.js --update   -> regenerate golden (only on a verified engine change)
 */
const vm = require('vm'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(root, 'gates.js'), 'utf8') +
  '\nthis.GATE_DEFS=GATE_DEFS;this.TEMPLATES=TEMPLATES;this.evaluateGate=evaluateGate;this.simulateCircuit=simulateCircuit;this.FF_TYPES=FF_TYPES;', ctx);
const { GATE_DEFS, TEMPLATES, evaluateGate, simulateCircuit, FF_TYPES } = ctx;
const clone = o => JSON.parse(JSON.stringify(o));
const SKIP = new Set(['INPUT', 'CLOCK', 'OUTPUT', 'LED']);

const snap = {};

// 1. every combinational gate type, every input combination, evaluated directly
snap.gates = {};
for (const [type, def] of Object.entries(GATE_DEFS)) {
  if (SKIP.has(type) || FF_TYPES.has(type)) continue;
  const rows = [];
  for (let m = 0; m < (1 << def.inputs); m++) {
    const ins = Array.from({ length: def.inputs }, (_, i) => (m >> (def.inputs - 1 - i)) & 1);
    rows.push([ins.join(''), JSON.stringify(evaluateGate(type, ins, {}))]);
  }
  snap.gates[type] = rows;
}

// 2. every gate type wired INPUT->gate->OUTPUT through simulateCircuit (covers pin routing)
snap.wired = {};
for (const [type, def] of Object.entries(GATE_DEFS)) {
  if (SKIP.has(type) || FF_TYPES.has(type)) continue;
  const rows = [];
  for (let m = 0; m < (1 << def.inputs); m++) {
    const gs = [{ id: 100, type, x: 0, y: 0 }], cs = [];
    for (let i = 0; i < def.inputs; i++) {
      gs.push({ id: i + 1, type: 'INPUT', value: (m >> (def.inputs - 1 - i)) & 1, x: 0, y: 0 });
      cs.push({ fromId: i + 1, fromPin: 0, toId: 100, toPin: i });
    }
    for (let o = 0; o < def.outputs; o++) {
      gs.push({ id: 200 + o, type: 'OUTPUT', x: 0, y: 0 });
      cs.push({ fromId: 100, fromPin: o, toId: 200 + o, toPin: 0 });
    }
    const v = simulateCircuit(gs, cs);
    rows.push([m, Array.from({ length: def.outputs }, (_, o) => v['in_' + (200 + o)])]);
  }
  snap.wired[type] = rows;
}

// 3. flip-flops: drive a fixed input/clock script and record Q,Q'
snap.ff = {};
for (const type of FF_TYPES) {
  const def = GATE_DEFS[type], nData = def.inputs - 1, trace = [];
  const gs = [{ id: 50, type, q: 0, nq: 1, prevClk: 0, x: 0, y: 0 }, { id: 60, type: 'CLOCK', clockVal: 0, x: 0, y: 0 }];
  const cs = [{ fromId: 60, fromPin: 0, toId: 50, toPin: nData }];
  for (let i = 0; i < nData; i++) {
    gs.push({ id: i + 1, type: 'INPUT', value: 0, x: 0, y: 0 });
    cs.push({ fromId: i + 1, fromPin: 0, toId: 50, toPin: i });
  }
  for (let step = 0; step < 24; step++) {
    const pat = step % (1 << nData);
    for (let i = 0; i < nData; i++) gs.find(g => g.id === i + 1).value = (pat >> i) & 1;
    gs.find(g => g.id === 60).clockVal = 0; simulateCircuit(gs, cs);
    gs.find(g => g.id === 60).clockVal = 1; simulateCircuit(gs, cs);
    const f = gs[0]; trace.push([pat, f.q, f.nq]);
  }
  snap.ff[type] = trace;
}

// 4. every built-in template: all INPUT combos (<=8 inputs), then clocked runs for sequential ones
snap.templates = {};
for (const [key, t] of Object.entries(TEMPLATES)) {
  const gs = clone(t.gates), cs = clone(t.connections);
  const ins = gs.filter(g => g.type === 'INPUT');
  const sinks = gs.filter(g => g.type === 'OUTPUT' || g.type === 'LED');
  const clk = gs.filter(g => g.type === 'CLOCK');
  const readSinks = v => sinks.map(s => v['in_' + s.id]).join('');
  const rec = { gates: gs.length, wires: cs.length, rows: [] };
  if (ins.length <= 8) {
    for (let m = 0; m < (1 << ins.length); m++) {
      ins.forEach((g, i) => { g.value = (m >> i) & 1; });
      clk.forEach(c => { c.clockVal = 0; });
      rec.rows.push([m, readSinks(simulateCircuit(gs, cs))]);
    }
  }
  if (clk.length) {
    const g2 = clone(t.gates);
    const c2 = g2.filter(g => g.type === 'CLOCK'), i2 = g2.filter(g => g.type === 'INPUT'), s2 = g2.filter(g => g.type === 'OUTPUT' || g.type === 'LED');
    rec.clocked = [];
    for (let p = 0; p < 12; p++) {
      i2.forEach((g, i) => { g.value = ((p >> i) & 1); });
      c2.forEach(c => { c.clockVal = 0; }); simulateCircuit(g2, cs);
      c2.forEach(c => { c.clockVal = 1; }); const v = simulateCircuit(g2, cs);
      rec.clocked.push(s2.map(s => v['in_' + s.id]).join(''));
    }
  }
  snap.templates[key] = rec;
}

const goldenPath = path.join(__dirname, 'golden.json');
const out = JSON.stringify(snap, null, 1);
if (process.argv.includes('--update')) {
  fs.writeFileSync(goldenPath, out);
  console.log('golden written:', Object.keys(snap.gates).length, 'gate types,', Object.keys(snap.ff).length, 'FFs,', Object.keys(snap.templates).length, 'templates');
  process.exit(0);
}
const gold = JSON.parse(fs.readFileSync(goldenPath, 'utf8'));
let fail = 0, pass = 0;
function cmp(group, key) {
  const a = JSON.stringify(gold[group][key]), b = JSON.stringify(snap[group][key]);
  if (a === b) pass++; else { fail++; console.error('FAIL', group, key); }
}
for (const g of Object.keys(gold)) {
  const keys = new Set([...Object.keys(gold[g]), ...Object.keys(snap[g])]);
  keys.forEach(k => cmp(g, k));
}
console.log(`engine regression: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
