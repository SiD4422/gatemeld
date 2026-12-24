/* Verifies that the displayed Boolean expressions match what the real simulator computes.
 * For every built-in combinational template and every INPUT combination:
 *    evaluate(expression)  ===  simulateCircuit(...)  at the same OUTPUT/LED.            */
const vm = require('vm'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(root, 'gates.js'), 'utf8') + '\nthis.T=TEMPLATES;this.D=GATE_DEFS;this.sim=simulateCircuit;', ctx);
globalThis.GATE_DEFS = ctx.D;
const X = require(path.join(root, 'expr.js'));
let checked = 0, skipped = [], fail = 0;
for (const [key, t] of Object.entries(ctx.T)) {
  const gs = JSON.parse(JSON.stringify(t.gates)), cs = t.connections;
  const res = X.all(gs, cs);
  const bad = res.find(r => !r.ok);
  if (bad) { skipped.push(key + ' (' + bad.reason.slice(0, 40) + '…)'); continue; }
  const ins = gs.filter(g => g.type === 'INPUT');
  const names = X.nameMap(gs);
  for (let m = 0; m < (1 << ins.length); m++) {
    const env = {}; ins.forEach((g, i) => { g.value = (m >> i) & 1; env[names[g.id]] = g.value; });
    const v = ctx.sim(gs, cs);
    for (const r of res) {
      const want = v['in_' + r.id], got = X.evalAst(r.ast, env);
      checked++;
      if (want !== got) { fail++; console.error('MISMATCH', key, r.name, 'inputs', m, 'sim', want, 'expr', got, r.text); }
    }
  }
}
// formatting checks
const mk = (type, id) => ({ id, type, x: 0, y: 0, label: '' });
const g = [{ id: 1, type: 'INPUT', label: 'A', value: 0 }, { id: 2, type: 'INPUT', label: 'B', value: 0 }, mk('NAND', 3), mk('OUTPUT', 4)];
g[3].label = 'Y';
const r = X.all(g, [{ fromId: 1, fromPin: 0, toId: 3, toPin: 0 }, { fromId: 2, fromPin: 0, toId: 3, toPin: 1 }, { fromId: 3, fromPin: 0, toId: 4, toPin: 0 }]);
if (r[0].text !== 'NOT (A AND B)') { fail++; console.error('format NAND:', r[0].text); }
const ff = X.all([{ id: 1, type: 'D_FF' }, { id: 2, type: 'OUTPUT' }], [{ fromId: 1, fromPin: 0, toId: 2, toPin: 0 }]);
if (ff[0].ok) { fail++; console.error('sequential circuit must be reported as unsupported'); }
const loop = X.all([{ id: 1, type: 'NOT' }, { id: 2, type: 'OUTPUT' }], [{ fromId: 1, fromPin: 0, toId: 1, toPin: 0 }, { fromId: 1, fromPin: 0, toId: 2, toPin: 0 }]);
if (loop[0].ok) { fail++; console.error('feedback loop must be reported'); }
console.log(`expression tests: ${checked} sim-vs-expression comparisons, ${fail} failures; skipped (no expression): ${skipped.length}`);
if (skipped.length) console.log('  skipped:', skipped.join('; '));
process.exit(fail ? 1 : 0);
