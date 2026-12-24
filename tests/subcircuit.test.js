/* Regression tests for subcircuit.js (Custom IC packaging/evaluation + Multi-Bit Bus simulation). */
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const store = {};
const ctx = vm.createContext({
  console,
  localStorage: {
    getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  }
});
ctx.window = ctx;
ctx.globalThis = ctx;

vm.runInContext(
  fs.readFileSync(path.join(root, 'gates.js'), 'utf8') +
  '\nthis.TEMPLATES=TEMPLATES;this.GATE_DEFS=GATE_DEFS;this.evaluateGate=evaluateGate;this.simulateCircuit=simulateCircuit;this.buildTruthTable=buildTruthTable;',
  ctx
);
vm.runInContext(fs.readFileSync(path.join(root, 'circuit.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'subcircuit.js'), 'utf8'), ctx);

let passed = 0;
function t(name, fn) {
  try { fn(); passed++; }
  catch (e) { console.error('FAIL', name, '\n  ', e.stack || e.message); process.exitCode = 1; }
}

function clone(o) { return JSON.parse(JSON.stringify(o)); }

t('Half Adder packaging deduplicates fan-out pins, removes both selected gates, and evaluates Sum & Carry', () => {
  const ha = clone(ctx.TEMPLATES.halfadder);
  // Find XOR and AND gate ids inside halfadder template
  const xorGate = ha.gates.find(g => g.type === 'XOR');
  const andGate = ha.gates.find(g => g.type === 'AND');
  assert(xorGate && andGate, 'halfadder template must have XOR and AND');

  const pkg = ctx.CustomIC.package([xorGate.id, andGate.id], ha.gates, ha.connections, 'HalfAdderIC', 100);
  assert(!pkg.error, pkg.error);

  // Both XOR and AND removed; A, B, Sum, Carry remain + 1 new IC gate = 5 gates
  assert.strictEqual(pkg.gates.length, 5);
  assert(!pkg.gates.some(g => g.id === xorGate.id || g.id === andGate.id));
  const icDef = ctx.GATE_DEFS[pkg.icId];
  assert.strictEqual(icDef.inputs, 2, 'shared fanout A/B should produce 2 inputs, got ' + icDef.inputs);
  assert.strictEqual(icDef.outputs, 2);

  const sumGate = pkg.gates.find(g => g.type === 'OUTPUT' && g.label === 'Sum');
  const carryGate = pkg.gates.find(g => g.type === 'OUTPUT' && g.label === 'Carry');
  const inA = pkg.gates.find(g => g.type === 'INPUT' && g.label === 'A');
  const inB = pkg.gates.find(g => g.type === 'INPUT' && g.label === 'B');
  assert(sumGate && carryGate && inA && inB);

  const expected = [
    [0, 0, 0, 0],
    [0, 1, 1, 0],
    [1, 0, 1, 0],
    [1, 1, 0, 1]
  ];
  expected.forEach(([a, b, sum, carry]) => {
    inA.value = a;
    inB.value = b;
    const vals = ctx.simulateCircuit(pkg.gates, pkg.connections);
    assert.strictEqual(vals['in_' + sumGate.id], sum, `A=${a},B=${b} Sum`);
    assert.strictEqual(vals['in_' + carryGate.id], carry, `A=${a},B=${b} Carry`);
  });

  // Per-gate truth table for custom IC works too
  const tt = ctx.buildTruthTable(pkg.icId);
  assert.strictEqual(tt.length, 4);
  assert.strictEqual(JSON.stringify(tt.map(r => r.outs)), JSON.stringify([[0, 0], [1, 0], [1, 0], [0, 1]]));
});

t('Packaging mixed selection skips INPUT/OUTPUT pins cleanly and rejects I/O-only selection', () => {
  const ha = clone(ctx.TEMPLATES.halfadder);
  const ioIds = ha.gates.filter(g => g.type === 'INPUT' || g.type === 'OUTPUT').map(g => g.id);
  const onlyIo = ctx.CustomIC.package(ioIds, ha.gates, ha.connections, 'BadIC', 200);
  assert(onlyIo.error);

  const allIds = ha.gates.map(g => g.id);
  const mixed = ctx.CustomIC.package(allIds, ha.gates, ha.connections, 'WholeHA', 200);
  assert(!mixed.error, mixed.error);
  assert.strictEqual(mixed.gates.length, 5);
});

t('Downstream combinational gates and Flip-Flops see updated Custom IC outputs', () => {
  const gates = [
    { id: 1, type: 'INPUT', value: 1, label: 'A', x: 0, y: 0 },
    { id: 2, type: 'INPUT', value: 1, label: 'B', x: 0, y: 40 },
    { id: 3, type: 'AND', x: 80, y: 0 },
    { id: 4, type: 'NOT', x: 160, y: 0 },
    { id: 5, type: 'OUTPUT', label: 'Y', x: 240, y: 0 }
  ];
  const conns = [
    { fromId: 1, fromPin: 0, toId: 3, toPin: 0 },
    { fromId: 2, fromPin: 0, toId: 3, toPin: 1 },
    { fromId: 3, fromPin: 0, toId: 4, toPin: 0 },
    { fromId: 4, fromPin: 0, toId: 5, toPin: 0 }
  ];
  const pkg = ctx.CustomIC.package([3], gates, conns, 'AndChip', 10);
  assert(!pkg.error, pkg.error);

  // Add a D_FF fed by AndChip -> Q -> OUTPUT Qout
  const icGate = pkg.newGate;
  const clk = { id: 20, type: 'CLOCK', clockVal: 0, x: 0, y: 80 };
  const dff = { id: 21, type: 'D_FF', q: 0, nq: 1, prevClk: 0, x: 200, y: 80 };
  const qOut = { id: 22, type: 'OUTPUT', label: 'Q', x: 300, y: 80 };
  pkg.gates.push(clk, dff, qOut);
  pkg.connections.push(
    { fromId: icGate.id, fromPin: 0, toId: dff.id, toPin: 0 },
    { fromId: clk.id, fromPin: 0, toId: dff.id, toPin: 1 },
    { fromId: dff.id, fromPin: 0, toId: qOut.id, toPin: 0 }
  );

  // Settle at CLK=0 (A=1, B=1 -> AndChip=1, NOT=0 -> Y=0)
  let vals = ctx.simulateCircuit(pkg.gates, pkg.connections);
  assert.strictEqual(vals['in_5'], 0, 'downstream NOT after IC should output 0');
  assert.strictEqual(vals['in_22'], 0, 'D_FF Q before rising edge should be 0');

  // Rising edge CLK=1 latches AndChip=1
  clk.clockVal = 1;
  vals = ctx.simulateCircuit(pkg.gates, pkg.connections);
  assert.strictEqual(vals['in_22'], 1, 'D_FF must capture IC output 1 on rising clock edge');
});

t('BUS4 -> SPLIT4 preserves all 4 independent bits and updates downstream gates/OUTPUTs', () => {
  const gates = [
    { id: 1, type: 'INPUT', value: 1, x: 0, y: 0 },
    { id: 2, type: 'INPUT', value: 0, x: 0, y: 40 },
    { id: 3, type: 'INPUT', value: 1, x: 0, y: 80 },
    { id: 4, type: 'INPUT', value: 1, x: 0, y: 120 },
    { id: 5, type: 'BUS4', x: 100, y: 0 },
    { id: 6, type: 'SPLIT4', x: 220, y: 0 },
    { id: 7, type: 'NOT', x: 320, y: 80 },
    { id: 8, type: 'OUTPUT', label: 'B0', x: 340, y: 0 },
    { id: 9, type: 'OUTPUT', label: 'B1', x: 340, y: 40 },
    { id: 10, type: 'OUTPUT', label: 'InvB2', x: 420, y: 80 },
    { id: 11, type: 'OUTPUT', label: 'B3', x: 340, y: 120 }
  ];
  const conns = [
    { fromId: 1, fromPin: 0, toId: 5, toPin: 0 },
    { fromId: 2, fromPin: 0, toId: 5, toPin: 1 },
    { fromId: 3, fromPin: 0, toId: 5, toPin: 2 },
    { fromId: 4, fromPin: 0, toId: 5, toPin: 3 },
    { fromId: 5, fromPin: 0, toId: 6, toPin: 0 },
    { fromId: 6, fromPin: 0, toId: 8, toPin: 0 },
    { fromId: 6, fromPin: 1, toId: 9, toPin: 0 },
    { fromId: 6, fromPin: 2, toId: 7, toPin: 0 },
    { fromId: 7, fromPin: 0, toId: 10, toPin: 0 },
    { fromId: 6, fromPin: 3, toId: 11, toPin: 0 }
  ];

  let vals = ctx.simulateCircuit(gates, conns);
  assert.strictEqual(vals['in_8'], 1, 'bit 0');
  assert.strictEqual(vals['in_9'], 0, 'bit 1');
  assert.strictEqual(vals['in_10'], 0, 'NOT(bit 2 = 1) = 0');
  assert.strictEqual(vals['in_11'], 1, 'bit 3');

  gates[2].value = 0; // bit 2 -> 0
  gates[1].value = 1; // bit 1 -> 1
  vals = ctx.simulateCircuit(gates, conns);
  assert.strictEqual(vals['in_9'], 1, 'bit 1 updated to 1');
  assert.strictEqual(vals['in_10'], 1, 'NOT(bit 2 = 0) = 1');
});

t('CustomIC persistence round-trips via localStorage and passes NXCircuit.sanitize', () => {
  ctx.CustomIC.setUser('TestUser');
  const xorGate = { id: 3, type: 'XOR', x: 100, y: 100 };
  const g1 = { id: 1, type: 'INPUT', label: 'X', value: 1, x: 0, y: 80 };
  const g2 = { id: 2, type: 'INPUT', label: 'Y', value: 0, x: 0, y: 120 };
  const g4 = { id: 4, type: 'OUTPUT', label: 'Z', x: 200, y: 100 };
  const pkg = ctx.CustomIC.package([3], [g1, g2, xorGate, g4], [
    { fromId: 1, fromPin: 0, toId: 3, toPin: 0 },
    { fromId: 2, fromPin: 0, toId: 3, toPin: 1 },
    { fromId: 3, fromPin: 0, toId: 4, toPin: 0 }
  ], 'XorWrap', 10);
  assert(!pkg.error);

  // Wipe runtime GATE_DEFS entry, reload from storage
  delete ctx.GATE_DEFS[pkg.icId];
  ctx.CustomIC.setUser('TestUser');
  assert(ctx.GATE_DEFS[pkg.icId], 'loadFromStorage re-registers CIC in GATE_DEFS');
  const san = ctx.NXCircuit.sanitize({ gates: pkg.gates, connections: pkg.connections, nextId: pkg.nextId }, ctx.GATE_DEFS, ctx.CustomIC.extraDefs());
  assert(san.ok, san.error);
  assert.strictEqual(san.circuit.gates.length, 4);
  assert.strictEqual(san.circuit.connections.length, 3);
});

console.log(`subcircuit tests: ${passed} passed${process.exitCode ? ', SOME FAILED' : ''}`);
