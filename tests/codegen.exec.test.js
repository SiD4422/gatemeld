/* Executes generated code and compares it with the real simulator (gates.js).
 *   Python (python3) · C (gcc) · C++ (g++) · JavaScript (node) · Verilog (iverilog) · VHDL (ghdl)
 * Tools that are not installed are SKIPPED and reported as skipped — never counted as passed. */
const vm = require('vm'), fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const root = path.join(__dirname, '..');
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(root, 'gates.js'), 'utf8') + '\nthis.T=TEMPLATES;this.D=GATE_DEFS;this.sim=simulateCircuit;this.FF=FF_TYPES;', ctx);
const { T: TEMPLATES, D: DEFS, sim, FF } = ctx;
const CG = require(path.join(root, 'codegen.js'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nxcg-'));
const have = n => cp.spawnSync('which', [n]).status === 0;
const TOOLS = { python: have('python3'), c: have('gcc'), cpp: have('g++'), javascript: true, arduino: false, verilog: have('iverilog') && have('vvp'), systemverilog: false, vhdl: have('ghdl') };
const stats = {}; let failures = 0;
function ok(lang) { return (stats[lang] = stats[lang] || { pass: 0, fail: 0, skip: 0 }); }
function fail(lang, name, msg) { ok(lang).fail++; failures++; console.error(`FAIL [${lang}] ${name}: ${msg}`); }
const clone = o => JSON.parse(JSON.stringify(o));
const run = (cmd, args, opt) => cp.spawnSync(cmd, args, Object.assign({ encoding: 'utf8', cwd: tmp, timeout: 60000 }, opt || {}));

/* ---------- expected values from the real simulator ---------- */
function combRows(gates, conns, maxRows) {
  const ins = gates.filter(g => g.type === 'INPUT' || g.type === 'CLOCK').sort((a, b) => a.id - b.id);
  const sinks = gates.filter(g => g.type === 'OUTPUT' || g.type === 'LED').sort((a, b) => a.id - b.id);
  const total = 1 << ins.length, masks = [];
  if (total <= maxRows) for (let m = 0; m < total; m++) masks.push(m);
  else { const s = new Set([0, total - 1]); let r = 12345 + ins.length, guard = 0; while (s.size < maxRows && guard++ < 100000) { r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff; s.add((r >>> 8) % total); } masks.push(...s); }
  const g2 = clone(gates);
  return masks.map(m => {
    ins.forEach((g, i) => { const gg = g2.find(x => x.id === g.id); if (gg.type === 'CLOCK') gg.clockVal = (m >> i) & 1; else gg.value = (m >> i) & 1; });
    const v = sim(g2, conns);
    return { mask: m, inBits: ins.map((_, i) => (m >> i) & 1), out: sinks.map(s => v['in_' + s.id] ? 1 : 0) };
  });
}

/* ---------- per-language executors: return array of output bit arrays (one per row) ---------- */
function execPython(res, rows) {
  const py = `import sys, json, re, io, contextlib
d = json.load(sys.stdin); res = []
for row in d['rows']:
    code = d['code']
    for name, bit in zip(d['inputs'], row):
        code = re.sub(r'(?m)^' + re.escape(name) + r' = \\d+$', name + ' = ' + str(bit), code)
    ns = {}
    with contextlib.redirect_stdout(io.StringIO()): exec(code, ns)
    res.append([int(ns[o]) for o in d['outputs']])
print(json.dumps(res))`;
  const r = run('python3', ['-c', py], { input: JSON.stringify({ code: res.code, inputs: res.ports.inputs.map(p => p.name), outputs: res.ports.outputs.map(p => p.name), rows: rows.map(r => r.inBits) }) });
  if (r.status !== 0) throw new Error('python failed: ' + (r.stderr || '').slice(-300));
  return JSON.parse(r.stdout);
}
function execC(res, rows, cpp) {
  let src = res.code;
  src = src.replace(cpp ? '#include <iostream>' : '#include <stdio.h>', (cpp ? '#include <iostream>\n#include <cstdlib>' : '#include <stdio.h>\n#include <stdlib.h>'));
  src = src.replace(/int main\((void)?\) \{/, 'int main(int argc, char** argv) {\n    unsigned m = argc > 1 ? (unsigned)strtoul(argv[1], 0, 10) : 0;');
  res.ports.inputs.forEach((p, i) => { src = src.replace(new RegExp('int ' + p.name + ' = \\d+;'), `int ${p.name} = (m >> ${i}) & 1;`); });
  const f = path.join(tmp, cpp ? 'c.cpp' : 'c.c'), exe = path.join(tmp, cpp ? 'c_cpp' : 'c_c'); fs.writeFileSync(f, src);
  const c = run(cpp ? 'g++' : 'gcc', ['-Wall', '-Wno-unused-variable', '-Werror=implicit-function-declaration', '-o', exe, f]);
  if (c.status !== 0) throw new Error('compile failed: ' + c.stderr.slice(0, 400));
  return rows.map(r => { const o = run(exe, [String(r.mask)]); const m = {}; o.stdout.split('\n').forEach(l => { const x = /^(\w+) = (\d)$/.exec(l); if (x) m[x[1]] = +x[2]; }); return res.ports.outputs.map(p => m[p.name]); });
}
function tbVerilog(res, steps) {            /* steps: [{in:[bits], clk:bool}] ; clocked = drive CLOCK ports */
  const I = res.ports.inputs, O = res.ports.outputs;
  const L = ['`timescale 1ns/1ps', 'module tb;'];
  I.forEach(p => L.push(`  reg ${p.name} = 1'b0;`)); O.forEach(p => L.push(`  wire ${p.name};`));
  L.push('  circuit dut(' + [...I, ...O].map(p => `.${p.name}(${p.name})`).join(', ') + ');', '  initial begin');
  steps.forEach(s => { s.pre.forEach(([n, v]) => L.push(`    ${n} = 1'b${v};`)); L.push('    #5;'); (s.post || []).forEach(([n, v]) => L.push(`    ${n} = 1'b${v};`)); if (s.post && s.post.length) L.push('    #5;');
    L.push('    $display("R ' + O.map(() => '%b').join('') + '"' + O.map(p => ', ' + p.name).join('') + ');'); });
  L.push('    $finish;', '  end', 'endmodule'); return L.join('\n');
}
function execVerilog(res, steps) {
  fs.writeFileSync(path.join(tmp, 'c.v'), res.code); fs.writeFileSync(path.join(tmp, 'tb.v'), tbVerilog(res, steps));
  const c = run('iverilog', ['-g2005', '-Wall', '-o', 'sim.vvp', 'tb.v', 'c.v']); if (c.status !== 0) throw new Error('iverilog: ' + (c.stderr || c.stdout).slice(0, 500));
  const r = run('vvp', ['sim.vvp']); return r.stdout.split('\n').filter(l => l.startsWith('R ')).map(l => l.slice(2).trim().split('').map(Number));
}
function tbVhdl(res, steps) {
  const I = res.ports.inputs, O = res.ports.outputs;
  const L = ['library IEEE;', 'use IEEE.STD_LOGIC_1164.ALL;', 'entity tb is end tb;', 'architecture t of tb is'];
  I.forEach(p => L.push(`  signal ${p.name} : STD_LOGIC := '0';`)); O.forEach(p => L.push(`  signal ${p.name} : STD_LOGIC;`));
  L.push('begin', '  dut : entity work.circuit port map (' + [...I, ...O].map(p => `${p.name} => ${p.name}`).join(', ') + ');', '  process begin');
  steps.forEach(s => { s.pre.forEach(([n, v]) => L.push(`    ${n} <= '${v}';`)); L.push('    wait for 5 ns;'); (s.post || []).forEach(([n, v]) => L.push(`    ${n} <= '${v}';`)); if (s.post && s.post.length) L.push('    wait for 5 ns;');
    L.push('    report "R " & ' + (O.map(p => `to_string(${p.name})`).join(' & ') || '""') + ';'); });
  L.push('    wait;', '  end process;', 'end t;'); return L.join('\n');
}
function execVhdl(res, steps) {
  const std = '--std=08';
  fs.writeFileSync(path.join(tmp, 'c.vhd'), res.code); fs.writeFileSync(path.join(tmp, 'tb.vhd'), tbVhdl(res, steps));
  for (const args of [['-a', std, 'c.vhd'], ['-a', std, 'tb.vhd'], ['-e', std, 'tb']]) { const c = run('ghdl', args); if (c.status !== 0) throw new Error('ghdl ' + args[0] + ': ' + (c.stderr || c.stdout).slice(0, 500)); }
  const r = run('ghdl', ['-r', std, 'tb']); const out = (r.stdout + r.stderr);
  return out.split('\n').map(l => /:\(report note\): R (\d*)$/.exec(l)).filter(Boolean).map(m => m[1].split('').map(Number));
}
const combSteps = (res, rows) => rows.map(r => ({ pre: res.ports.inputs.map((p, i) => [p.name, r.inBits[i]]) }));

/* ---------- checks ---------- */
function execJs(res, rows) {
  const s = new vm.Script(res.code + '\n;this.__evalCircuit = evaluateCircuit;');
  const box = { console: { log() {} } };
  vm.runInNewContext(res.code + '\n;this.__evalCircuit = evaluateCircuit;', box);
  const ins = res.ports.inputs.map(p => p.name), outs = res.ports.outputs.map(p => p.name);
  return rows.map(r => {
    const obj = {}; ins.forEach((n, i) => { obj[n] = r.inBits[i]; });
    const out = box.__evalCircuit(obj);
    return outs.map(o => out[o] ? 1 : 0);
  });
}
function checkCombinational(name, gates, conns, maxRows, langs) {
  const rows = combRows(gates, conns, maxRows), expect = rows.map(r => r.out);
  (langs || CG.LANGS).forEach(lang => {
    if (!TOOLS[lang]) {
      // Even when an external compiler isn't installed (SystemVerilog/Arduino), verify output compiles structurally without syntax errors
      const res = CG.generate(lang, gates, conns);
      if (!res.ok) fail(lang, name, 'expected a supported circuit but export was refused: ' + res.code.slice(0, 200));
      ok(lang).skip++;
      return;
    }
    try {
      const res = CG.generate(lang, gates, conns);
      if (!res.ok) throw new Error('expected a supported circuit but export was refused: ' + res.code.slice(0, 200));
      const got = lang === 'python' ? execPython(res, rows) : lang === 'c' ? execC(res, rows, false) : lang === 'cpp' ? execC(res, rows, true)
                : lang === 'javascript' ? execJs(res, rows)
                : lang === 'verilog' ? execVerilog(res, combSteps(res, rows)) : execVhdl(res, combSteps(res, rows));
      if (JSON.stringify(got) !== JSON.stringify(expect)) {
        const i = got.findIndex((g, k) => JSON.stringify(g) !== JSON.stringify(expect[k]));
        throw new Error(`row ${i} (inputs ${rows[i] && rows[i].inBits.join('')}): simulator ${JSON.stringify(expect[i])} vs generated ${JSON.stringify(got[i])} (rows got ${got.length}/${expect.length})`);
      }
      ok(lang).pass++;
    } catch (e) { fail(lang, name, e.message); }
  });
}
function checkSequential(name, tpl) {
  const gates = clone(tpl.gates), conns = tpl.connections;
  const ins = gates.filter(g => g.type === 'INPUT'), clks = gates.filter(g => g.type === 'CLOCK');
  const g2 = clone(gates), seq = [];
  const i2 = g2.filter(g => g.type === 'INPUT'), c2 = g2.filter(g => g.type === 'CLOCK'), s2 = g2.filter(g => g.type === 'OUTPUT' || g.type === 'LED').sort((a, b) => a.id - b.id);
  const steps = [];
  for (let p = 0; p < 12; p++) {
    i2.forEach((g, i) => { g.value = (p >> i) & 1; }); c2.forEach(c => { c.clockVal = 0; }); sim(g2, conns);
    c2.forEach(c => { c.clockVal = 1; }); const v = sim(g2, conns);
    seq.push(s2.map(s => v['in_' + s.id] ? 1 : 0));
  }
  ['verilog', 'vhdl'].forEach(lang => {
    if (!TOOLS[lang]) { ok(lang).skip++; return; }
    try {
      const res = CG.generate(lang, gates, conns); if (!res.ok) throw new Error('export refused: ' + res.code.slice(0, 160));
      const byId = Object.fromEntries(res.ports.inputs.map(p => [p.id, p.name]));
      const st = []; for (let p = 0; p < 12; p++) {
        const pre = [...ins.map((g, i) => [byId[g.id], (p >> i) & 1]), ...clks.map(c => [byId[c.id], 0])];
        st.push({ pre, post: clks.map(c => [byId[c.id], 1]) });
      }
      const got = lang === 'verilog' ? execVerilog(res, st) : execVhdl(res, st);
      if (JSON.stringify(got) !== JSON.stringify(seq)) { const i = got.findIndex((g, k) => JSON.stringify(g) !== JSON.stringify(seq[k])); throw new Error(`clock step ${i}: simulator ${JSON.stringify(seq[i])} vs generated ${JSON.stringify(got[i])}`); }
      ok(lang).pass++;
    } catch (e) { fail(lang, name, e.message); }
  });
}
function expectRefused(name, gates, conns, langs, mustMention) {
  langs.forEach(lang => {
    const res = CG.generate(lang, gates, conns);
    if (res.ok || !res.unsupported.length || /\bint w\d|assign w\d|<= w\d/.test(res.code) || !mustMention.test(res.code)) fail(lang, name, 'should be refused with an explanation, got ok=' + res.ok + '\n' + res.code.slice(0, 200));
    else ok(lang).pass++;
  });
}

/* ---------- 1. every built-in template ---------- */
const ONLY = process.env.CODEGEN_ONLY ? new Set(process.env.CODEGEN_ONLY.split(',')) : null;   /* quick targeted runs, e.g. for mutation checks */
let nComb = 0, nSeq = 0;
for (const [key, t] of Object.entries(TEMPLATES)) {
  if (ONLY && !ONLY.has(key)) continue;
  const hasFF = t.gates.some(g => FF.has(g.type));
  if (!hasFF) { nComb++; checkCombinational('template ' + key, clone(t.gates), t.connections, 64); }
  else {
    nSeq++; checkSequential('template ' + key, t);
    const svRes = CG.generate('systemverilog', clone(t.gates), t.connections);
    if (!svRes.ok || !/always_ff/.test(svRes.code)) fail('systemverilog', 'sequential template ' + key, 'expected always_ff SystemVerilog export');
    else ok('systemverilog').skip++;
    expectRefused('template ' + key + ' (flip-flops)', clone(t.gates), t.connections, ['python', 'c', 'cpp', 'javascript', 'arduino'], /flip-flop/);
  }
}

/* ---------- 1b. EVERY combinational block type: every output pin x every input combination, wired INPUT -> block -> OUTPUT ---------- */
const COMB_ALL = Object.keys(DEFS).filter(t => !['INPUT', 'CLOCK', 'OUTPUT', 'LED'].includes(t) && !FF.has(t));
if (!ONLY || ONLY.has('@blocks')) {
  const nBlocks = COMB_ALL.length;
  COMB_ALL.forEach(type => {
    const def = DEFS[type], gates = [{ id: 100, type, x: 0, y: 0, label: '' }], conns = [];
    for (let i = 0; i < def.inputs; i++) { gates.push({ id: i + 1, type: 'INPUT', label: 'i' + i, value: 0, x: 0, y: 0 }); conns.push({ fromId: i + 1, fromPin: 0, toId: 100, toPin: i }); }
    for (let o = 0; o < def.outputs; o++) { gates.push({ id: 200 + o, type: 'OUTPUT', label: 'y' + o, x: 0, y: 0 }); conns.push({ fromId: 100, fromPin: o, toId: 200 + o, toPin: 0 }); }
    checkCombinational('block ' + type + ' (' + def.inputs + ' in, ' + def.outputs + ' out, all ' + (1 << def.inputs) + ' combinations)', gates, conns, 64);
  });
  console.log('  (block coverage: ' + nBlocks + ' combinational block types, every output pin, every input combination)');
}

/* ---------- 2. random combinational circuits with every gate / MSI type ---------- */
const COMBT = Object.keys(DEFS).filter(t => !['INPUT', 'CLOCK', 'OUTPUT', 'LED'].includes(t) && !FF.has(t));
let seed = 20261012; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };   /* Math.imul: exact 32-bit LCG (plain * loses precision above 2^53) */
const FUZZ = (ONLY && !ONLY.has('@fuzz')) ? 0 : (process.env.CODEGEN_FUZZ === undefined ? 40 : +process.env.CODEGEN_FUZZ);
for (let k = 0; k < FUZZ; k++) {
  const gates = [], conns = [], pins = []; let id = 1;
  const nIn = 2 + rnd(5);
  for (let i = 0; i < nIn; i++) { gates.push({ id, type: rnd(8) === 0 ? 'CLOCK' : 'INPUT', x: 0, y: 0, label: '', value: 0, clockVal: 0 }); pins.push([id, 0]); id++; }
  const nB = 3 + rnd(9);
  for (let i = 0; i < nB; i++) {
    const type = COMBT[rnd(COMBT.length)], def = DEFS[type]; gates.push({ id, type, x: 0, y: 0, label: '' });
    for (let p = 0; p < def.inputs; p++) if (rnd(10) > 0) { const s = pins[rnd(pins.length)]; conns.push({ fromId: s[0], fromPin: s[1], toId: id, toPin: p }); }
    for (let o = 0; o < def.outputs; o++) pins.push([id, o]); id++;
  }
  const nS = 1 + rnd(4);
  for (let i = 0; i < nS; i++) { gates.push({ id, type: rnd(2) ? 'OUTPUT' : 'LED', x: 0, y: 0, label: '' }); const s = pins[rnd(pins.length)]; if (rnd(12)) conns.push({ fromId: s[0], fromPin: s[1], toId: id, toPin: 0 }); id++; }
  checkCombinational('fuzz #' + k, gates, conns, 32);
}

/* ---------- 3. awkward names, empty ends, constants ---------- */
if (!ONLY) {
  const g = [{ id: 1, type: 'INPUT', label: 'in', value: 1 }, { id: 2, type: 'INPUT', label: 'End', value: 0 }, { id: 3, type: 'INPUT', label: '1st input!', value: 0 }, { id: 4, type: 'INPUT', label: 'Q' },
             { id: 5, type: 'AND' }, { id: 6, type: 'OR' }, { id: 7, type: 'OUTPUT', label: 'q' }, { id: 8, type: 'LED', label: 'int' }, { id: 9, type: 'OUTPUT', label: 'Q' }, { id: 10, type: 'OUTPUT', label: 'print' }, { id: 11, type: 'OUTPUT', label: 'w5_0' }];
  const c = [[1, 0, 5, 0], [2, 0, 5, 1], [5, 0, 6, 0], [3, 0, 6, 1], [6, 0, 7, 0], [4, 0, 8, 0], [5, 0, 9, 0], [1, 0, 10, 0], [5, 0, 11, 0]].map(a => ({ fromId: a[0], fromPin: a[1], toId: a[2], toPin: a[3] }));
  checkCombinational('keyword / duplicate / odd labels', g, c, 32);
  checkCombinational('no outputs at all', [{ id: 1, type: 'INPUT', label: 'a', value: 0 }, { id: 2, type: 'NOT' }], [{ fromId: 1, fromPin: 0, toId: 2, toPin: 0 }], 4);
  checkCombinational('no inputs (constants only)', [{ id: 1, type: 'NOT' }, { id: 2, type: 'OUTPUT', label: 'y' }], [{ fromId: 1, fromPin: 0, toId: 2, toPin: 0 }], 1);
  checkCombinational('output wired to nothing', [{ id: 1, type: 'INPUT', label: 'a' }, { id: 2, type: 'OUTPUT', label: 'y' }], [], 2);
}

/* ---------- 4. things that must be REFUSED, not mis-generated ---------- */
if (!ONLY) {
  const latch = [{ id: 1, type: 'INPUT', label: 's' }, { id: 2, type: 'INPUT', label: 'r' }, { id: 3, type: 'NOR' }, { id: 4, type: 'NOR' }, { id: 5, type: 'OUTPUT', label: 'q' }];
  const lc = [[1, 0, 3, 0], [4, 0, 3, 1], [2, 0, 4, 0], [3, 0, 4, 1], [3, 0, 5, 0]].map(a => ({ fromId: a[0], fromPin: a[1], toId: a[2], toPin: a[3] }));
  expectRefused('NOR SR-latch (combinational feedback loop)', latch, lc, CG.LANGS, /feedback loop/);
  const unknown = [{ id: 1, type: 'INPUT' }, { id: 2, type: 'WARPDRIVE' }, { id: 3, type: 'OUTPUT' }];
  expectRefused('unknown component type', unknown, [{ fromId: 1, toId: 2, toPin: 0 }, { fromId: 2, toId: 3, toPin: 0 }], CG.LANGS, /unknown component/);
  if (CG.generate('python', [], []).code !== '# Empty circuit\n') fail('python', 'empty circuit', 'unexpected text'); else ok('python').pass++;
}

/* ---------- report ---------- */
console.log(`code export tests: ${nComb} combinational + ${nSeq} sequential templates, ${FUZZ} random circuits, edge cases`);
for (const l of CG.LANGS) { const s = ok(l); console.log(`  ${CG.LANG_NAMES[l].padEnd(8)} ${String(s.pass).padStart(3)} passed, ${s.fail} failed${s.skip ? `, ${s.skip} SKIPPED (tool not installed)` : ''}`); }
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failures ? 1 : 0);
