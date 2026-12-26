#!/usr/bin/env node
/* Generates challenges.json. Every expected value is COMPUTED from a small reference model below (never typed by hand),
 * so a test can regenerate the file and prove it has not drifted:  node scripts/gen-challenges.mjs [--check] */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const POINTS = { bronze: 10, silver: 25, gold: 50 };
const BASIC = ['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR', 'BUFFER', 'AND3', 'OR3', 'AND4', 'OR4'];
const bits = (n, w) => Array.from({ length: w }, (_, i) => (n >> (w - 1 - i)) & 1);   // first label = most significant bit

function starter(inputs, outputs, clock) {
  const gates = []; let id = 1;
  inputs.forEach((l, i) => gates.push({ id: id++, type: 'INPUT', x: 60, y: 60 + i * 70, label: l, value: 0 }));
  if (clock) gates.push({ id: id++, type: 'CLOCK', x: 60, y: 60 + inputs.length * 70, label: 'CLK', value: 0 });
  outputs.forEach((l, i) => gates.push({ id: id++, type: 'OUTPUT', x: 620, y: 60 + i * 70, label: l, value: 0 }));
  return { gates, connections: [] };
}
function comb(c) {
  const n = c.inputs.length, rows = [];
  for (let m = 0; m < (1 << n); m++) { if (c.valid && !c.valid(m)) continue; const i = bits(m, n); rows.push({ in: i, out: c.fn(i).map(Number) }); }
  const { fn, valid, ...rest } = c; return { ...rest, truthTable: rows, starter: starter(c.inputs, c.outputs, false) };
}
function seqc(c) { const { steps, ...rest } = c; return { ...rest, sequence: steps, starter: starter(c.inputs, c.outputs, true) }; }
const toObj = (labels, vals) => Object.fromEntries(labels.map((l, i) => [l, vals[i]]));

/* ---------------- BRONZE ---------------- */
const C = [];
C.push(comb({ id: 'half-adder', title: 'Half Adder', tier: 'bronze', topic: 'Arithmetic',
  description: 'Add two 1-bit numbers A and B.\nSUM is the sum bit, CARRY is the carry out.\nBuild it from basic gates (the ready-made Half Adder block is not allowed).',
  inputs: ['A', 'B'], outputs: ['SUM', 'CARRY'], allowedTypes: BASIC, fn: ([a, b]) => [a ^ b, a & b] }));
C.push(comb({ id: 'xor-nand', title: 'XOR from NAND gates', tier: 'bronze', topic: 'Universal gates',
  description: 'Build Y = A XOR B using ONLY NAND gates.\nA known design needs just 4 NAND gates.',
  inputs: ['A', 'B'], outputs: ['Y'], allowedTypes: ['NAND'], gateLimit: 4, fn: ([a, b]) => [a ^ b] }));
C.push(comb({ id: 'mux2-nand', title: '2:1 Multiplexer with NAND only', tier: 'bronze', topic: 'Universal gates',
  description: 'Build a 2-to-1 multiplexer using ONLY NAND gates.\nWhen S = 0 the output Y equals A; when S = 1, Y equals B.\nFour NAND gates are enough.',
  inputs: ['A', 'B', 'S'], outputs: ['Y'], allowedTypes: ['NAND'], gateLimit: 4, fn: ([a, b, s]) => [s ? b : a] }));
C.push(comb({ id: 'majority3', title: 'Majority Vote (3 inputs)', tier: 'bronze', topic: 'Combinational logic',
  description: 'Y = 1 when at least two of the three inputs A, B, C are 1.',
  inputs: ['A', 'B', 'C'], outputs: ['Y'], allowedTypes: BASIC, fn: ([a, b, c]) => [(a + b + c) >= 2 ? 1 : 0] }));
C.push(comb({ id: 'full-subtractor', title: 'Full Subtractor', tier: 'bronze', topic: 'Arithmetic',
  description: 'Compute A − B − BIN for single bits.\nDIFF is the difference bit and BOUT is the borrow out (1 when a borrow is needed).',
  inputs: ['A', 'B', 'BIN'], outputs: ['DIFF', 'BOUT'], allowedTypes: BASIC, fn: ([a, b, bin]) => { const d = a - b - bin; return [d & 1, d < 0 ? 1 : 0]; } }));
C.push(comb({ id: 'bcd-excess3', title: 'BCD to Excess-3 Converter', tier: 'bronze', topic: 'Code converters',
  description: 'Convert a BCD digit (B3 B2 B1 B0 = 0…9) to Excess-3, i.e. add 3: E3 E2 E1 E0.\nOnly the ten valid BCD inputs (0–9) are tested; inputs 10–15 are "don\'t care".',
  inputs: ['B3', 'B2', 'B1', 'B0'], outputs: ['E3', 'E2', 'E1', 'E0'], allowedTypes: BASIC, valid: m => m <= 9, fn: i => bits(i.reduce((a, b) => a * 2 + b, 0) + 3, 4) }));

/* ---------------- SILVER ---------------- */
C.push(comb({ id: 'mux4', title: '4:1 Multiplexer', tier: 'silver', topic: 'Combinational logic',
  description: 'Select one of four data inputs D0…D3 with the select lines S1 S0 (S1 is the most significant).\nY = D(S1S0). Use basic gates (the ready-made Multiplexer block is not allowed).',
  inputs: ['D0', 'D1', 'D2', 'D3', 'S1', 'S0'], outputs: ['Y'], allowedTypes: BASIC, fn: ([d0, d1, d2, d3, s1, s0]) => [[d0, d1, d2, d3][s1 * 2 + s0]] }));
C.push(comb({ id: 'comparator1', title: '1-bit Magnitude Comparator', tier: 'silver', topic: 'Combinational logic',
  description: 'Compare two bits: GT = 1 when A > B, EQ = 1 when A = B, LT = 1 when A < B.\nExactly one output is 1 at any time.',
  inputs: ['A', 'B'], outputs: ['GT', 'EQ', 'LT'], allowedTypes: BASIC, fn: ([a, b]) => [a > b, a === b, a < b] }));
C.push(comb({ id: 'decoder2to4', title: '2-to-4 Decoder', tier: 'silver', topic: 'Combinational logic',
  description: 'Decode the 2-bit number A1 A0 (A1 most significant): exactly one of Y0…Y3 is 1, the one whose number matches.',
  inputs: ['A1', 'A0'], outputs: ['Y0', 'Y1', 'Y2', 'Y3'], allowedTypes: BASIC, fn: ([a1, a0]) => [0, 1, 2, 3].map(k => k === a1 * 2 + a0 ? 1 : 0) }));
{ // 2-bit synchronous up-counter from T flip-flops, with enable
  let n = 0; const steps = []; const run = [1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 0, 1];
  for (const en of run) { const pre = toObj(['Q1', 'Q0'], bits(n, 2)); if (en) n = (n + 1) % 4; steps.push({ set: { EN: en }, pre, post: toObj(['Q1', 'Q0'], bits(n, 2)) }); }
  C.push(seqc({ id: 'counter2-t', title: '2-bit Synchronous Up-Counter (T flip-flops)', tier: 'silver', topic: 'Sequential logic',
    description: 'Build a 2-bit counter Q1 Q0 from T flip-flops that counts 0,1,2,3,0,… on every rising clock edge while EN = 1, and holds its value while EN = 0.\nBoth flip-flops share the same clock (synchronous). Power-up value is 0.',
    inputs: ['EN'], outputs: ['Q1', 'Q0'], allowedTypes: [...BASIC, 'T_FF'], steps }));
}
{ // JK behaviour from a D flip-flop
  let q = 0; const steps = []; const seq = [[1, 0], [0, 0], [1, 1], [1, 1], [0, 1], [0, 0], [1, 1], [0, 1], [1, 0], [1, 0], [0, 1]];
  for (const [j, k] of seq) { const pre = { Q: q }; q = j && k ? 1 - q : j ? 1 : k ? 0 : q; steps.push({ set: { J: j, K: k }, pre, post: { Q: q } }); }
  C.push(seqc({ id: 'jk-from-d', title: 'JK Flip-Flop from a D Flip-Flop', tier: 'silver', topic: 'Sequential logic',
    description: 'Using ONE D flip-flop and gates, make a JK flip-flop: on each rising clock edge\nJ=0,K=0 holds Q;  J=0,K=1 resets Q to 0;  J=1,K=0 sets Q to 1;  J=1,K=1 toggles Q.\n(The ready-made JK flip-flop is not allowed.)',
    inputs: ['J', 'K'], outputs: ['Q'], allowedTypes: [...BASIC, 'D_FF'], steps }));
}
{ // 1011 detector, non-overlapping, Moore output
  const NEXT = [[0, 1], [2, 1], [0, 3], [2, 4], [0, 1]]; let s = 0; const steps = [];
  const stream = [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 0, 0, 1, 0, 1, 1];
  for (const x of stream) { const pre = { Z: s === 4 ? 1 : 0 }; s = NEXT[s][x]; steps.push({ set: { X: x }, pre, post: { Z: s === 4 ? 1 : 0 } }); }
  C.push(seqc({ id: 'seq-1011', title: 'Sequence Detector 1011 (non-overlapping)', tier: 'silver', topic: 'State machines',
    description: 'Input X is applied before every rising clock edge. Z must be 1 after the edge that completes the pattern 1 0 1 1, and 0 otherwise.\nNon-overlapping: after a detection the machine starts again from scratch (the last 1 of a detected pattern cannot start the next one).\nAt power-up the machine is in its idle state.',
    inputs: ['X'], outputs: ['Z'], allowedTypes: [...BASIC, 'D_FF'], steps }));
}

/* ---------------- GOLD ---------------- */
C.push(comb({ id: 'budget-xor-and', title: 'Gate Budget: (A XOR B)·(C XOR D)', tier: 'gold', topic: 'Optimisation',
  description: 'Realise Y = (A XOR B) AND (C XOR D) using at most 3 gates.\nA sum-of-products design needs many more — look for the structure.',
  inputs: ['A', 'B', 'C', 'D'], outputs: ['Y'], allowedTypes: BASIC, gateLimit: 3, fn: ([a, b, c, d]) => [(a ^ b) & (c ^ d)] }));
C.push(comb({ id: 'budget-hidden', title: 'Gate Budget: the hidden simplification', tier: 'gold', topic: 'Optimisation',
  description: 'Y(A,B,C,D) = Σ m(0, 2, 5, 7, 8, 10, 13, 15)  (minterm numbers, A is the most significant bit).\nRealise it with a SINGLE gate. Draw the Karnaugh map first.',
  inputs: ['A', 'B', 'C', 'D'], outputs: ['Y'], allowedTypes: BASIC, gateLimit: 1, fn: i => [[0, 2, 5, 7, 8, 10, 13, 15].includes(i.reduce((a, b) => a * 2 + b, 0)) ? 1 : 0] }));
C.push(comb({ id: 'cla4', title: '4-bit Carry-Lookahead Carries', tier: 'gold', topic: 'Arithmetic',
  description: 'Given A3…A0, B3…B0 and the carry-in C0, produce the four carries C1…C4 of a 4-bit adder.\nCarry lookahead: Pi = Ai XOR Bi, Gi = Ai AND Bi, and Ci+1 = Gi + Pi·Ci expanded so that every carry is computed directly from the P, G and C0 values.\nLimits: at most 40 gates and no more than 6 gates in a row on any path — a rippling design is too slow and will be rejected.',
  inputs: ['A3', 'A2', 'A1', 'A0', 'B3', 'B2', 'B1', 'B0', 'C0'], outputs: ['C1', 'C2', 'C3', 'C4'], allowedTypes: BASIC, gateLimit: 40, maxDepth: 6,
  fn: i => { const a = i.slice(0, 4).reverse(), b = i.slice(4, 8).reverse(); let c = i[8]; const out = []; for (let k = 0; k < 4; k++) { c = (a[k] & b[k]) | ((a[k] ^ b[k]) & c); out.push(c); } return out; } }));
{ // mod-5 counter, no inputs
  const steps = []; let n = 0; for (let k = 0; k < 13; k++) { const pre = toObj(['Q2', 'Q1', 'Q0'], bits(n, 3)); n = (n + 1) % 5; steps.push({ set: {}, pre, post: toObj(['Q2', 'Q1', 'Q0'], bits(n, 3)) }); }
  C.push(seqc({ id: 'mod5-counter', title: 'Synchronous Mod-5 Counter', tier: 'gold', topic: 'Sequential logic',
    description: 'Design a synchronous counter that counts 0,1,2,3,4,0,1,… on each rising clock edge. Q2 Q1 Q0 is the count (Q2 most significant). Power-up value is 0.\nUse flip-flops and gates; all flip-flops share the clock.',
    inputs: [], outputs: ['Q2', 'Q1', 'Q0'], allowedTypes: [...BASIC, 'D_FF', 'T_FF', 'JK_FF'], steps }));
}
{ // serial adder: carry kept in a flip-flop
  const steps = []; let c = 0; const add = (x, y) => { for (let k = 0; k < 5; k++) { const a = (x >> k) & 1, b = (y >> k) & 1; const pre = { S: a ^ b ^ c }; c = (a & b) | ((a ^ b) & c); steps.push({ set: { A: a, B: b }, pre, post: { C: c } }); } };
  add(11, 7); add(13, 15); add(21, 10);   // the carry flip-flop keeps its value between additions (each sum fits in 5 bits, so it ends at 0)
  C.push(seqc({ id: 'serial-adder', title: 'Serial Adder', tier: 'gold', topic: 'Sequential logic',
    description: 'Add two numbers one bit per clock cycle, least significant bit first. A and B carry the current bits.\nS = A XOR B XOR (stored carry) is visible BEFORE the clock edge; on the rising edge the new carry is stored in a flip-flop and shown on C.\nPower-up carry is 0.',
    inputs: ['A', 'B'], outputs: ['S', 'C'], allowedTypes: [...BASIC, 'D_FF'], steps }));
}
C.push({ id: 'div3-50', title: 'Divide-by-3 Clock with 50% Duty Cycle', tier: 'gold', topic: 'Sequential logic',
  description: 'Output Q must be the clock divided by 3 with a 50% duty cycle: the pattern repeats every 3 clock cycles and Q is high for exactly 1.5 of them (3 half-cycles out of 6, in one stretch).\nA counter on the rising edge only gives 33% — you also need something that reacts to the FALLING edge. A flip-flop clocked through a NOT gate does that.\nThe exact starting phase does not matter.',
  inputs: [], outputs: ['Q'], allowedTypes: [...BASIC, 'D_FF', 'T_FF', 'JK_FF'], waveform: { output: 'Q', cycles: 24, period: 6, high: 3, warmup: 2 }, starter: starter([], ['Q'], true) });

/* ──────────────────────────────────────────────────────────────────
 * ADVANCED CHALLENGES #19 – #30
 * ────────────────────────────────────────────────────────────────── */

/* #19 — 4-bit Ripple-Carry Adder (gate-level only) */
C.push(comb({ id: 'rca4', title: '4-bit Ripple-Carry Adder', tier: 'gold', topic: 'Arithmetic',
  description: 'Build a 4-bit adder: A3..A0 + B3..B0 + Cin = S3..S0 with Cout.\nA3/B3 are the most significant bits. Cin is the carry-in.\nUse only basic gates (HADD and FADD blocks are not allowed — build it from scratch).',
  inputs: ['A3','A2','A1','A0','B3','B2','B1','B0','Cin'], outputs: ['S3','S2','S1','S0','Cout'],
  allowedTypes: BASIC,
  fn: i => {
    const a = i.slice(0,4).reduce((acc,b)=>acc*2+b,0);
    const b = i.slice(4,8).reduce((acc,b2)=>acc*2+b2,0);
    const cin = i[8];
    const sum = a + b + cin;
    return [...bits(sum & 0xF, 4), (sum >> 4) & 1];
  }
}));

/* #20 — 2-bit Multiplier */
C.push(comb({ id: 'mult2', title: '2-bit Binary Multiplier', tier: 'gold', topic: 'Arithmetic',
  description: 'Multiply two 2-bit numbers A1A0 × B1B0 (A1, B1 most significant).\nThe product P3P2P1P0 is a 4-bit result. Use basic gates — no Multiplier block.',
  inputs: ['A1','A0','B1','B0'], outputs: ['P3','P2','P1','P0'],
  allowedTypes: BASIC,
  fn: ([a1,a0,b1,b0]) => {
    const p = (a1*2+a0) * (b1*2+b0);
    return bits(p, 4);
  }
}));

/* #21 — 4-bit Magnitude Comparator (outputs: GT, EQ, LT) */
C.push(comb({ id: 'comp4', title: '4-bit Magnitude Comparator', tier: 'gold', topic: 'Combinational logic',
  description: 'Compare two 4-bit numbers A3..A0 and B3..B0 (A3, B3 most significant).\nGT=1 when A>B, EQ=1 when A=B, LT=1 when A<B. Exactly one output is 1.',
  inputs: ['A3','A2','A1','A0','B3','B2','B1','B0'], outputs: ['GT','EQ','LT'],
  allowedTypes: BASIC,
  fn: i => {
    const a = i.slice(0,4).reduce((acc,b)=>acc*2+b,0);
    const b = i.slice(4,8).reduce((acc,b2)=>acc*2+b2,0);
    return [a>b?1:0, a===b?1:0, a<b?1:0];
  }
}));

/* #22 — Gray Code to Binary (4-bit) */
C.push(comb({ id: 'gray2bin', title: '4-bit Gray Code to Binary', tier: 'gold', topic: 'Code converters',
  description: 'Convert a 4-bit Gray code G3G2G1G0 to its natural binary equivalent B3B2B1B0.\nFormula: B3=G3, B2=B3 XOR G2, B1=B2 XOR G1, B0=B1 XOR G0.',
  inputs: ['G3','G2','G1','G0'], outputs: ['B3','B2','B1','B0'],
  allowedTypes: BASIC,
  fn: ([g3,g2,g1,g0]) => {
    const b3=g3, b2=b3^g2, b1=b2^g1, b0=b1^g0;
    return [b3,b2,b1,b0];
  }
}));

/* #23 — Binary to Gray Code (4-bit) */
C.push(comb({ id: 'bin2gray', title: '4-bit Binary to Gray Code', tier: 'gold', topic: 'Code converters',
  description: 'Convert a 4-bit binary number B3B2B1B0 to its Gray code G3G2G1G0.\nFormula: G3=B3, G2=B3 XOR B2, G1=B2 XOR B1, G0=B1 XOR B0.',
  inputs: ['B3','B2','B1','B0'], outputs: ['G3','G2','G1','G0'],
  allowedTypes: BASIC,
  fn: ([b3,b2,b1,b0]) => [b3, b3^b2, b2^b1, b1^b0]
}));

/* #24 — 1-bit ALU Slice */
C.push(comb({ id: 'alu1', title: '1-bit ALU Slice', tier: 'gold', topic: 'Arithmetic',
  description: 'Build a 1-bit ALU with inputs A, B, Cin, and 2-bit opcode S1S0.\nS1S0=00: F = A AND B (Cout=0).\nS1S0=01: F = A OR B (Cout=0).\nS1S0=10: F = A XOR B XOR Cin (full add), Cout = carry.\nS1S0=11: F = A XOR NOT(B) XOR Cin (subtract: A minus B using two\'s complement step), Cout = borrow carry.\nOutput F is the result bit; Cout is the carry/borrow out.',
  inputs: ['A','B','Cin','S1','S0'], outputs: ['F','Cout'],
  allowedTypes: BASIC,
  fn: ([a,b,cin,s1,s0]) => {
    const op = s1*2+s0;
    if (op===0) return [a&b, 0];
    if (op===1) return [a|b, 0];
    const bEff = op===3 ? (b^1) : b;
    const s = a + bEff + cin;
    return [s&1, (s>>1)&1];
  }
}));

/* #25 — Parity Generator (4-bit odd parity) */
C.push(comb({ id: 'parity4', title: '4-bit Odd Parity Generator', tier: 'silver', topic: 'Combinational logic',
  description: 'Generate a parity bit P for 4 data bits D3..D0 such that D3+D2+D1+D0+P has an ODD number of 1s.\nP=1 when the input has an even number of 1s; P=0 otherwise.',
  inputs: ['D3','D2','D1','D0'], outputs: ['P'],
  allowedTypes: BASIC,
  fn: ([d3,d2,d1,d0]) => [(d3^d2^d1^d0)^1]
}));

/* #26 — 3-bit Priority Encoder */
C.push(comb({ id: 'prio3', title: '3-to-2 Priority Encoder', tier: 'silver', topic: 'Combinational logic',
  description: 'Encode three request lines R2 R1 R0 (R2 has highest priority) into a 2-bit code A1A0 and a valid flag V.\nIf R2=1 → A1A0=10, V=1. Else if R1=1 → A1A0=01, V=1. Else if R0=1 → A1A0=00, V=1. Else V=0 (A1A0 don\'t care).',
  inputs: ['R2','R1','R0'], outputs: ['A1','A0','V'],
  allowedTypes: BASIC,
  fn: ([r2,r1,r0]) => {
    if (r2) return [1,0,1];
    if (r1) return [0,1,1];
    if (r0) return [0,0,1];
    return [0,0,0];
  }
}));

/* #27 — Synchronous Mod-6 Counter (3-bit Q2Q1Q0) */
{
  const steps = []; let n = 0;
  for (let k = 0; k < 15; k++) {
    const pre = toObj(['Q2','Q1','Q0'], bits(n, 3));
    n = (n + 1) % 6;
    steps.push({ set: {}, pre, post: toObj(['Q2','Q1','Q0'], bits(n, 3)) });
  }
  C.push(seqc({ id: 'mod6-counter', title: 'Synchronous Mod-6 Counter', tier: 'gold', topic: 'Sequential logic',
    description: 'Build a synchronous counter that counts 0,1,2,3,4,5,0,… on each rising clock edge.\nQ2Q1Q0 is the count (Q2 most significant). Power-up value is 0.',
    inputs: [], outputs: ['Q2','Q1','Q0'],
    allowedTypes: [...BASIC,'D_FF','T_FF','JK_FF'], steps }));
}

/* #28 — 3-bit Johnson Counter */
{
  const steps = [];
  // Johnson: 000→001→011→111→110→100→000...
  const seq = [[0,0,0],[0,0,1],[0,1,1],[1,1,1],[1,1,0],[1,0,0]];
  for (let k = 0; k < 12; k++) {
    const cur = seq[k % 6], nxt = seq[(k+1) % 6];
    steps.push({ set: {}, pre: toObj(['Q2','Q1','Q0'], cur), post: toObj(['Q2','Q1','Q0'], nxt) });
  }
  C.push(seqc({ id: 'johnson3', title: '3-bit Johnson (Twisted Ring) Counter', tier: 'gold', topic: 'Sequential logic',
    description: 'A Johnson counter shifts its own inverted output back in.\nThe 3-bit sequence is: 000→001→011→111→110→100→000…\nUse 3 D flip-flops. No combinational logic is needed beyond the feedback inversion.',
    inputs: [], outputs: ['Q2','Q1','Q0'],
    allowedTypes: [...BASIC,'D_FF'], steps }));
}

/* #29 — NOT from NOR, AND from NOR, OR from NOR — build a full 2-input AND using ONLY NOR gates */
C.push(comb({ id: 'and-nor', title: 'AND Gate from NOR Gates Only', tier: 'bronze', topic: 'Universal gates',
  description: 'Build Y = A AND B using ONLY NOR gates.\nHint: De Morgan\'s law: A AND B = NOT(NOT(A) OR NOT(B)). Two NOT gates (each 1 NOR) + 1 NOR for OR + 1 NOR for the final NOT = 4 NOR gates total.',
  inputs: ['A','B'], outputs: ['Y'],
  allowedTypes: ['NOR'], gateLimit: 4,
  fn: ([a,b]) => [a&b]
}));

/* #30 — 4-bit Johnson Counter */
{
  const steps = [];
  // Johnson: 0000→0001→0011→0111→1111→1110→1100→1000→0000...
  const seq = [[0,0,0,0],[0,0,0,1],[0,0,1,1],[0,1,1,1],[1,1,1,1],[1,1,1,0],[1,1,0,0],[1,0,0,0]];
  for (let k = 0; k < 16; k++) {
    const cur = seq[k % 8], nxt = seq[(k+1) % 8];
    steps.push({ set: {}, pre: toObj(['Q3','Q2','Q1','Q0'], cur), post: toObj(['Q3','Q2','Q1','Q0'], nxt) });
  }
  C.push(seqc({ id: 'johnson4', title: '4-bit Johnson Counter', tier: 'gold', topic: 'Sequential logic',
    description: 'Build a 4-bit Johnson (twisted ring) counter using 4 D flip-flops.\nSequence: 0000->0001->0011->0111->1111->1110->1100->1000->0000...\nRule: D0 = NOT Q3, D1 = Q0, D2 = Q1, D3 = Q2. Power-up at 0000.',
    inputs: [], outputs: ['Q3','Q2','Q1','Q0'],
    allowedTypes: [...BASIC,'D_FF'], steps }));
}

/* ──────────────────────────────────────────────────────────────────
 * GATE-LEVEL EXPANSION #31 – #40
 * ────────────────────────────────────────────────────────────────── */

/* #31 — OR Gate from NOR Gates Only */
C.push(comb({ id: 'or-nor', title: 'OR Gate from NOR Gates Only', tier: 'bronze', topic: 'Universal gates',
  description: 'Build Y = A OR B using ONLY NOR gates.\nDouble-invert the NOR output with at most 2 NOR gates.',
  inputs: ['A', 'B'], outputs: ['Y'], allowedTypes: ['NOR'], gateLimit: 2,
  fn: ([a, b]) => [a | b]
}));

/* #32 — XNOR Gate from NAND Gates Only */
C.push(comb({ id: 'xnor-nand', title: 'XNOR Gate from NAND Gates Only', tier: 'bronze', topic: 'Universal gates',
  description: 'Build equivalence Y = A XNOR B using ONLY NAND gates.\nReuse the 4-NAND XOR structure and add one inverting NAND gate (5 gates total).',
  inputs: ['A', 'B'], outputs: ['Y'], allowedTypes: ['NAND'], gateLimit: 5,
  fn: ([a, b]) => [(a ^ b) ^ 1]
}));

/* #33 — Half Subtractor */
C.push(comb({ id: 'half-subtractor', title: 'Half Subtractor', tier: 'bronze', topic: 'Arithmetic',
  description: 'Subtract single bit B from A (A − B).\nDIFF is the difference bit (A XOR B) and BOUT is 1 when A < B (borrow required).',
  inputs: ['A', 'B'], outputs: ['DIFF', 'BOUT'], allowedTypes: BASIC,
  fn: ([a, b]) => [a ^ b, (a ^ 1) & b]
}));

/* #34 — 1-to-4 Demultiplexer (Gate-Level) */
C.push(comb({ id: 'demux1to4', title: '1-to-4 Demultiplexer (Gate-Level)', tier: 'silver', topic: 'Combinational logic',
  description: 'Route single data input IN to one of four outputs Y0…Y3 selected by S1 S0 (S1 most significant); all other outputs stay 0.\nBuild from basic gates (no Demux IC block).',
  inputs: ['IN', 'S1', 'S0'], outputs: ['Y0', 'Y1', 'Y2', 'Y3'], allowedTypes: BASIC,
  fn: ([inp, s1, s0]) => [0, 1, 2, 3].map(k => (s1 * 2 + s0) === k ? inp : 0)
}));

/* #35 — 2-to-4 Decoder with Active-High Enable */
C.push(comb({ id: 'decoder2to4-en', title: '2-to-4 Decoder with Enable', tier: 'silver', topic: 'Combinational logic',
  description: 'Decode A1 A0 into one-hot outputs Y0…Y3 ONLY when enable EN = 1.\nWhen EN = 0, every output Y0…Y3 must be 0.',
  inputs: ['EN', 'A1', 'A0'], outputs: ['Y0', 'Y1', 'Y2', 'Y3'], allowedTypes: BASIC,
  fn: ([en, a1, a0]) => [0, 1, 2, 3].map(k => (en && (a1 * 2 + a0) === k) ? 1 : 0)
}));

/* #36 — 4-bit Even Parity Generator */
C.push(comb({ id: 'even-parity4', title: '4-bit Even Parity Generator', tier: 'silver', topic: 'Combinational logic',
  description: 'Generate even parity bit PE for data bits D3…D0 such that D3 + D2 + D1 + D0 + PE has an EVEN number of 1s.',
  inputs: ['D3', 'D2', 'D1', 'D0'], outputs: ['PE'], allowedTypes: BASIC,
  fn: ([d3, d2, d1, d0]) => [d3 ^ d2 ^ d1 ^ d0]
}));

/* #37 — 3-bit Binary Incrementer (+1) */
C.push(comb({ id: 'inc3', title: '3-bit Binary Incrementer (+1)', tier: 'silver', topic: 'Arithmetic',
  description: 'Increment unsigned 3-bit number A2 A1 A0 by 1 (modulo 8), producing sum S2 S1 S0 and carry-out COUT when 7 wraps to 0.',
  inputs: ['A2', 'A1', 'A0'], outputs: ['S2', 'S1', 'S0', 'COUT'], allowedTypes: BASIC,
  fn: ([a2, a1, a0]) => { const s = (a2 * 4 + a1 * 2 + a0) + 1; return [(s >> 2) & 1, (s >> 1) & 1, s & 1, (s >> 3) & 1]; }
}));

/* #38 — 2-bit Magnitude Comparator (Gate-Level) */
C.push(comb({ id: 'comparator2', title: '2-bit Magnitude Comparator', tier: 'gold', topic: 'Combinational logic',
  description: 'Compare two 2-bit unsigned numbers A1 A0 and B1 B0 (A1, B1 most significant).\nGT = 1 if A > B, EQ = 1 if A = B, LT = 1 if A < B. Build from basic gates only.',
  inputs: ['A1', 'A0', 'B1', 'B0'], outputs: ['GT', 'EQ', 'LT'], allowedTypes: BASIC,
  fn: ([a1, a0, b1, b0]) => { const A = a1 * 2 + a0, B = b1 * 2 + b0; return [A > B ? 1 : 0, A === B ? 1 : 0, A < B ? 1 : 0]; }
}));

/* #39 — BCD to 7-Segment Display Decoder */
{
  const BCD_SEG7 = [
    [1,1,1,1,1,1,0], [0,1,1,0,0,0,0], [1,1,0,1,1,0,1], [1,1,1,1,0,0,1], [0,1,1,0,0,1,1],
    [1,0,1,1,0,1,1], [1,0,1,1,1,1,1], [1,1,1,0,0,0,0], [1,1,1,1,1,1,1], [1,1,1,1,0,1,1],
  ];
  C.push(comb({ id: 'bcd-7seg', title: 'BCD to 7-Segment Display Decoder', tier: 'gold', topic: 'Code converters',
    description: 'Convert valid BCD digit B3 B2 B1 B0 (0…9, B3 MSB) into active-high 7-segment display outputs A, B, C, D, E, F, G.\nBuild using basic gates (inputs 10–15 are don\'t care).',
    inputs: ['B3', 'B2', 'B1', 'B0'], outputs: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], allowedTypes: BASIC,
    valid: m => m <= 9,
    fn: ([b3, b2, b1, b0]) => BCD_SEG7[b3 * 8 + b2 * 4 + b1 * 2 + b0]
  }));
}

/* #40 — 2-bit Synchronous Up/Down Counter */
{
  let n = 0; const steps = []; const seq = [1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 1, 1];
  for (const up of seq) {
    const pre = toObj(['Q1', 'Q0'], bits(n, 2));
    n = up ? (n + 1) % 4 : (n + 3) % 4;
    steps.push({ set: { UP: up }, pre, post: toObj(['Q1', 'Q0'], bits(n, 2)) });
  }
  C.push(seqc({ id: 'updown2', title: '2-bit Synchronous Up/Down Counter', tier: 'gold', topic: 'Sequential logic',
    description: 'Build a synchronous 2-bit counter Q1 Q0 using D flip-flops.\nCount up (0→1→2→3→0) when UP = 1 and count down (0→3→2→1→0) when UP = 0. Power-up at 00.',
    inputs: ['UP'], outputs: ['Q1', 'Q0'], allowedTypes: [...BASIC, 'D_FF'], steps }));
}

const out = { schema: 1, points: POINTS, tiers: { bronze: 'Logic Associate', silver: 'Systems Specialist', gold: 'Hardware Architecture Master' }, challenges: C };
const json = JSON.stringify(out, null, 1).replace(/\[\s*((?:-?\d+\s*,?\s*)+)\]/g, (m, inner) => '[' + inner.replace(/\s+/g, '') + ']') + '\n';   // keep number arrays on one line
const target = path.join(root, 'challenges.json');
if (process.argv.includes('--check')) { const cur = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : ''; if (cur !== json) { console.error('challenges.json is out of date: run node scripts/gen-challenges.mjs'); process.exit(1); } console.log('challenges.json is up to date (' + C.length + ' challenges)'); }
else { fs.writeFileSync(target, json); console.log('wrote challenges.json:', C.length, 'challenges,', ['bronze', 'silver', 'gold'].map(t => C.filter(c => c.tier === t).length + ' ' + t).join(', ')); }
