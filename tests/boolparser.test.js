/* Unit tests for BoolParser (tokeniser, AST parser, circuit builder, and live simulation equivalence). */
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');

const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(root, 'gates.js'), 'utf8') + '\nthis.GATE_DEFS=GATE_DEFS;this.simulateCircuit=simulateCircuit;', ctx);
const BoolParser = require(path.join(root, 'boolparser.js'));
const { simulateCircuit } = ctx;

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; }
  catch (e) { console.error('FAIL', name, '\n ', e.message); process.exitCode = 1; }
}

function evalBuiltCircuit(expr, env) {
  const c = BoolParser.buildCircuit(expr);
  assert(!c.error, c.error);
  const gs = JSON.parse(JSON.stringify(c.gates));
  const cs = c.connections;
  gs.forEach(g => {
    if (g.type === 'INPUT' && g.label in env) g.value = env[g.label] ? 1 : 0;
  });
  const sv = simulateCircuit(gs, cs);
  const out = gs.find(g => g.type === 'OUTPUT');
  assert(out, 'missing OUTPUT gate');
  return sv['in_' + out.id] ? 1 : 0;
}

function inputVars(expr) {
  const c = BoolParser.buildCircuit(expr);
  assert(!c.error, c.error);
  return c.gates.filter(g => g.type === 'INPUT').map(g => g.label);
}

test("tokenises A'B + AB' into exactly two inputs A and B (XOR)", () => {
  const toks = BoolParser.tokenise("A'B + AB'").filter(t => t.type !== 'EOF');
  const vars = toks.filter(t => t.type === 'VAR').map(t => t.name);
  assert.deepStrictEqual(vars, ['A', 'B', 'A', 'B']);
  assert.deepStrictEqual(inputVars("A'B + AB'"), ['A', 'B']);
  for (let a = 0; a <= 1; a++) {
    for (let b = 0; b <= 1; b++) {
      assert.strictEqual(evalBuiltCircuit("A'B + AB'", { A: a, B: b }), a ^ b, `A=${a} B=${b}`);
    }
  }
});

test('builds and verifies (A+B)(A\'+C)', () => {
  assert.deepStrictEqual(inputVars("(A+B)(A'+C)"), ['A', 'B', 'C']);
  for (let a = 0; a <= 1; a++) {
    for (let b = 0; b <= 1; b++) {
      for (let c = 0; c <= 1; c++) {
        const want = ((a | b) & ((a ^ 1) | c)) ? 1 : 0;
        assert.strictEqual(evalBuiltCircuit("(A+B)(A'+C)", { A: a, B: b, C: c }), want);
      }
    }
  }
});

test("builds and verifies AB'C + A'BC' and ABCD", () => {
  assert.deepStrictEqual(inputVars("AB'C + A'BC'"), ['A', 'B', 'C']);
  for (let m = 0; m < 8; m++) {
    const A = (m >> 2) & 1, B = (m >> 1) & 1, C = m & 1;
    const want = ((A && !B && C) || (!A && B && !C)) ? 1 : 0;
    assert.strictEqual(evalBuiltCircuit("AB'C + A'BC'", { A, B, C }), want);
  }
  assert.deepStrictEqual(inputVars('ABCD'), ['A', 'B', 'C', 'D']);
  assert.strictEqual(evalBuiltCircuit('ABCD', { A: 1, B: 1, C: 1, D: 1 }), 1);
  assert.strictEqual(evalBuiltCircuit('ABCD', { A: 1, B: 1, C: 0, D: 1 }), 0);
});

test('distinguishes multi-character identifiers (Cin, Sel, in_a) from juxtaposed single-letter terms (AB, A0B1)', () => {
  assert.deepStrictEqual(inputVars('Cin & Sel'), ['Cin', 'Sel']);
  assert.deepStrictEqual(inputVars('in_a XOR data1'), ['in_a', 'data1']);
  assert.deepStrictEqual(inputVars('A0B1'), ['A0', 'B1']);
  assert.strictEqual(evalBuiltCircuit('Cin & Sel', { Cin: 1, Sel: 1 }), 1);
  assert.strictEqual(evalBuiltCircuit('Cin & Sel', { Cin: 1, Sel: 0 }), 0);
  assert.strictEqual(evalBuiltCircuit('(A+B)Cin', { A: 0, B: 1, Cin: 1 }), 1);
});

test('supports all keyword operators, parentheses negation, constants, and rejects invalid syntax', () => {
  assert.strictEqual(evalBuiltCircuit("(A NAND B)'", { A: 1, B: 1 }), 1);
  assert.strictEqual(evalBuiltCircuit("(A NAND B)'", { A: 1, B: 0 }), 0);
  assert.strictEqual(evalBuiltCircuit('A NOR B', { A: 0, B: 0 }), 1);
  assert.strictEqual(evalBuiltCircuit('A XNOR B', { A: 1, B: 1 }), 1);
  assert.strictEqual(evalBuiltCircuit('1', {}), 1);
  assert.strictEqual(evalBuiltCircuit('0', {}), 0);
  const bad = BoolParser.buildCircuit('A + * B');
  assert(bad.error, 'expected syntax error');
});

console.log(`boolparser tests: ${passed} passed`);
