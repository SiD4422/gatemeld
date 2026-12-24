/* Generated code for a half adder (HADD) + clocked input must reference only names it declares. */
const vm = require('vm'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const win = { console, document: { getElementById: () => null, createElement: () => ({}), querySelectorAll: () => [], addEventListener() {} } };
win.window = win; const ctx = vm.createContext(win);
vm.runInContext(fs.readFileSync(path.join(root, 'gates.js'), 'utf8') + '\nthis.GATE_DEFS=GATE_DEFS;', ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'codegen.js'), 'utf8'), ctx);   // codepanel.js delegates generation to NXCodegen
let src = fs.readFileSync(path.join(root, 'codepanel.js'), 'utf8').replace('return { build:build, push:push,', 'return { gen:generate, build:build, push:push,');
vm.runInContext(src, ctx);
const G = [{ id: 1, type: 'INPUT', label: 'A', value: 0 }, { id: 2, type: 'INPUT', label: 'B', value: 0 }, { id: 3, type: 'HADD' },
  { id: 4, type: 'OUTPUT', label: 'Sum' }, { id: 5, type: 'OUTPUT', label: 'Carry' }, { id: 6, type: 'CLOCK' }, { id: 7, type: 'AND' }, { id: 8, type: 'OUTPUT', label: 'G' }];
const C = [[1, 0, 3, 0], [2, 0, 3, 1], [3, 0, 4, 0], [3, 1, 5, 0], [6, 0, 7, 0], [1, 0, 7, 1], [7, 0, 8, 0]].map(a => ({ fromId: a[0], fromPin: a[1], toId: a[2], toPin: a[3] }));
vm.runInContext('var gates,connections,nextId;', ctx); ctx.__g = G; ctx.__c = C;
vm.runInContext('gates=this.__g;connections=this.__c;', ctx);
let fail = 0;
function check(lang, declRe, useRe) {
  const out = vm.runInContext(`CodePanel.gen('${lang}')`, ctx);
  const declared = new Set(); let m; const d = new RegExp(declRe, 'g');
  while ((m = d.exec(out))) m[1].split(/[\s,]+/).filter(Boolean).forEach(n => declared.add(n));
  const used = new Set(); const u = new RegExp(useRe, 'g');
  while ((m = u.exec(out))) used.add(m[1]);
  const missing = [...used].filter(n => !declared.has(n));
  if (missing.length) { fail++; console.error(lang, 'uses undeclared names:', missing.join(', ')); }
  return out;
}
const v = vm.runInContext("CodePanel.gen('verilog')", ctx);
const used = new Set((v.match(/\bw\d+(?:_[a-z0-9]+)?\b/g) || []));
const declared = new Set(); (v.match(/wire\s+([^;]+);/g) || []).forEach(l => l.replace(/wire\s+/, '').replace(';', '').split(/[\s,]+/).filter(Boolean).forEach(n => declared.add(n)));
const missing = [...used].filter(n => !declared.has(n));
if (missing.length) { fail++; console.error('verilog: undeclared wires', missing); }
if (!/input\s+[^;]*\bclk\b/.test(v) && !/\bclk\b/.test(v)) { fail++; console.error('verilog: clock port missing'); }
const py = vm.runInContext("CodePanel.gen('python')", ctx);
if (!/^clk\s*=/m.test(py)) { fail++; console.error('python: clk not declared'); }
{ // every internal signal that is USED must have been DEFINED on an earlier line (dependency order, adder outputs named consistently)
  const defined = new Set(); let bad = [];
  py.split('\n').forEach(line => {
    const m = /^(w\d+_\d+) = (.*)$/.exec(line);
    (((m ? m[2] : line).match(/\bw\d+_\d+\b/g)) || []).forEach(n => { if (!defined.has(n)) bad.push(n); });
    if (m) defined.add(m[1]);
  });
  if (bad.length) { fail++; console.error('python: signals used before definition:', bad.join(', ')); }
  if (!defined.has('w3_0') || !defined.has('w3_1')) { fail++; console.error('python: half-adder outputs w3_0 / w3_1 not defined'); }
}

// Testbench generation & sequential clocked codegen checks
{
  const tbV = ctx.NXCodegen.generateTestbench('verilog', G, C);
  if (!tbV.ok || !/module circuit_tb;/.test(tbV.code) || !/circuit dut \(/.test(tbV.code) || !/\$dumpfile/.test(tbV.code) || !/\$finish/.test(tbV.code)) {
    fail++; console.error('verilog testbench generation failed', tbV.error);
  }
  const tbSV = ctx.NXCodegen.generateTestbench('systemverilog', G, C);
  if (!tbSV.ok || tbSV.filename !== 'circuit_tb.sv' || !/\blogic\b/.test(tbSV.code)) {
    fail++; console.error('systemverilog testbench generation failed', tbSV.error);
  }
  const tbVhdl = ctx.NXCodegen.generateTestbench('vhdl', G, C);
  if (!tbVhdl.ok || tbVhdl.filename !== 'circuit_tb.vhd' || !/entity circuit_tb is/.test(tbVhdl.code) || !/dut : entity work\.circuit/.test(tbVhdl.code)) {
    fail++; console.error('vhdl testbench generation failed', tbVhdl.error);
  }
  // Verify clocked 2-bit synchronous counter exports to Verilog & VHDL + generates sequential testbench
  const vm2 = require('vm'); const gctx = vm2.createContext({});
  vm2.runInContext(fs.readFileSync(path.join(root, 'gates.js'), 'utf8') + '\nthis.T=TEMPLATES;', gctx);
  const c2 = gctx.T.counter2bit;
  const c2V = ctx.NXCodegen.generate('verilog', c2.gates, c2.connections);
  const c2Tb = ctx.NXCodegen.generateTestbench('verilog', c2.gates, c2.connections);
  const c2VhdlTb = ctx.NXCodegen.generateTestbench('vhdl', c2.gates, c2.connections);
  if (!c2V.ok || !/always @\(posedge/.test(c2V.code)) { fail++; console.error('counter2bit Verilog export missing clocked always'); }
  if (!c2Tb.ok || !/always #5/.test(c2Tb.code) || !/@\(posedge/.test(c2Tb.code)) { fail++; console.error('counter2bit Verilog testbench missing clock stimulus'); }
  if (!c2VhdlTb.ok || !/dut : entity work\.circuit/.test(c2VhdlTb.code) || !/wait for 5 ns/.test(c2VhdlTb.code)) { fail++; console.error('counter2bit VHDL testbench missing clock stimulus'); }
}

console.log(fail ? `codegen tests: ${fail} FAILED` : 'codegen tests: all passed (Verilog wires declared, clock declared, adder outputs named consistently, HDL testbenches)');
process.exit(fail ? 1 : 0);
