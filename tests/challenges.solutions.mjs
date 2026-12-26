/* Reference solutions — one correct circuit per challenge. TEST-ONLY: never shipped (the build copies only the app files),
 * because published answers would defeat the challenges. They also prove every challenge is actually solvable with this engine. */
export class Circ {
  constructor() { this.gates = []; this.connections = []; this.n = 0; }
  add(type, label = '', value = 0) { const id = ++this.n; this.gates.push({ id, type, x: 100 + (id % 9) * 90, y: 60 + Math.floor(id / 9) * 70, label, value }); return id; }
  wire(src, to, pin) { const [f, fp] = Array.isArray(src) ? src : [src, 0]; this.connections.push({ fromId: f, fromPin: fp, toId: to, toPin: pin }); }
  input(l) { return this.add('INPUT', l); }
  clock() { return this.add('CLOCK', 'CLK'); }
  g(type, ...srcs) { const id = this.add(type); srcs.forEach((s, i) => this.wire(s, id, i)); return id; }
  out(l, src) { const id = this.add('OUTPUT', l); this.wire(src, id, 0); return id; }
  json() { return { gates: this.gates, connections: this.connections }; }
}
/* sum-of-products synthesis of a truth function over named source gates; minterms use the first source as MSB */
function sop(c, srcs, minterms) {
  const nots = {}; const lit = (k, one) => one ? srcs[k] : (nots[k] ??= c.g('NOT', srcs[k]));
  const terms = minterms.map(m => { const ls = srcs.map((_, k) => lit(k, (m >> (srcs.length - 1 - k)) & 1)); return reduce(c, 'AND', ls); });
  return terms.length ? reduce(c, 'OR', terms) : null;
}
function reduce(c, kind, ids) {
  while (ids.length > 1) { const take = Math.min(4, ids.length), grp = ids.splice(0, take); ids.push(grp.length === 1 ? grp[0] : c.g(kind + (grp.length === 2 ? '' : grp.length), ...grp)); }
  return ids[0];
}
const bitsOf = (n, w) => Array.from({ length: w }, (_, i) => (n >> (w - 1 - i)) & 1);

export const solutions = {};
{ const c = new Circ(), a = c.input('A'), b = c.input('B'); c.out('SUM', c.g('XOR', a, b)); c.out('CARRY', c.g('AND', a, b)); solutions['half-adder'] = c.json(); }
{ const c = new Circ(), a = c.input('A'), b = c.input('B'), n1 = c.g('NAND', a, b), n2 = c.g('NAND', a, n1), n3 = c.g('NAND', b, n1); c.out('Y', c.g('NAND', n2, n3)); solutions['xor-nand'] = c.json(); }
{ const c = new Circ(), a = c.input('A'), b = c.input('B'), s = c.input('S'), ns = c.g('NAND', s, s), t1 = c.g('NAND', a, ns), t2 = c.g('NAND', b, s); c.out('Y', c.g('NAND', t1, t2)); solutions['mux2-nand'] = c.json(); }
{ const c = new Circ(), a = c.input('A'), b = c.input('B'), d = c.input('C'); c.out('Y', c.g('OR3', c.g('AND', a, b), c.g('AND', b, d), c.g('AND', a, d))); solutions['majority3'] = c.json(); }
{ const c = new Circ(), a = c.input('A'), b = c.input('B'), bin = c.input('BIN'), x = c.g('XOR', a, b);
  c.out('DIFF', c.g('XOR', x, bin)); c.out('BOUT', c.g('OR', c.g('AND', c.g('NOT', a), b), c.g('AND', c.g('NOT', x), bin))); solutions['full-subtractor'] = c.json(); }
{ const c = new Circ(), s = ['B3', 'B2', 'B1', 'B0'].map(l => c.input(l)); const mins = [...Array(10).keys()];
  ['E3', 'E2', 'E1', 'E0'].forEach((l, k) => c.out(l, sop(c, s, mins.filter(m => bitsOf(m + 3, 4)[k])))); solutions['bcd-excess3'] = c.json(); }
{ const c = new Circ(), d = [0, 1, 2, 3].map(k => c.input('D' + k)), s1 = c.input('S1'), s0 = c.input('S0'), n1 = c.g('NOT', s1), n0 = c.g('NOT', s0);
  const t = [c.g('AND3', d[0], n1, n0), c.g('AND3', d[1], n1, s0), c.g('AND3', d[2], s1, n0), c.g('AND3', d[3], s1, s0)]; c.out('Y', c.g('OR4', ...t)); solutions['mux4'] = c.json(); }
{ const c = new Circ(), a = c.input('A'), b = c.input('B'); c.out('GT', c.g('AND', a, c.g('NOT', b))); c.out('EQ', c.g('XNOR', a, b)); c.out('LT', c.g('AND', c.g('NOT', a), b)); solutions['comparator1'] = c.json(); }
{ const c = new Circ(), a1 = c.input('A1'), a0 = c.input('A0'), n1 = c.g('NOT', a1), n0 = c.g('NOT', a0);
  c.out('Y0', c.g('AND', n1, n0)); c.out('Y1', c.g('AND', n1, a0)); c.out('Y2', c.g('AND', a1, n0)); c.out('Y3', c.g('AND', a1, a0)); solutions['decoder2to4'] = c.json(); }
{ const c = new Circ(), en = c.input('EN'), clk = c.clock(), f0 = c.add('T_FF'), f1 = c.add('T_FF');
  c.wire(en, f0, 0); c.wire(clk, f0, 1); c.wire(c.g('AND', en, [f0, 0]), f1, 0); c.wire(clk, f1, 1); c.out('Q1', [f1, 0]); c.out('Q0', [f0, 0]); solutions['counter2-t'] = c.json(); }
{ const c = new Circ(), j = c.input('J'), k = c.input('K'), clk = c.clock(), f = c.add('D_FF');
  const d = c.g('OR', c.g('AND', j, [f, 1]), c.g('AND', c.g('NOT', k), [f, 0])); c.wire(d, f, 0); c.wire(clk, f, 1); c.out('Q', [f, 0]); solutions['jk-from-d'] = c.json(); }
{ const c = new Circ(), x = c.input('X'), clk = c.clock(), q = [c.add('D_FF'), c.add('D_FF'), c.add('D_FF')];   // q[bit]: q[0] = LSB … q[2] = MSB.  States S0..S4 = 0..4
  const NEXT = [[0, 1], [2, 1], [0, 3], [2, 4], [0, 1]], vars = [[q[2], 0], [q[1], 0], [q[0], 0], x];   // variables (q2,q1,q0,x)
  for (let bit = 2; bit >= 0; bit--) { const mins = []; for (let s = 0; s < 5; s++) for (let xv = 0; xv < 2; xv++) if ((NEXT[s][xv] >> bit) & 1) mins.push((s << 1) | xv); c.wire(sop(c, vars, mins), q[bit], 0); c.wire(clk, q[bit], 1); }
  c.out('Z', [q[2], 0]); solutions['seq-1011'] = c.json(); }
{ const c = new Circ(), a = c.input('A'), b = c.input('B'), cc = c.input('C'), d = c.input('D'); c.out('Y', c.g('AND', c.g('XOR', a, b), c.g('XOR', cc, d))); solutions['budget-xor-and'] = c.json(); }
{ const c = new Circ(); c.input('A'); const b = c.input('B'); c.input('C'); const d = c.input('D'); c.out('Y', c.g('XNOR', b, d)); solutions['budget-hidden'] = c.json(); }
{ const c = new Circ(), A = [3, 2, 1, 0].map(k => c.input('A' + k)), B = [3, 2, 1, 0].map(k => c.input('B' + k)), c0 = c.input('C0');
  const a = [A[3], A[2], A[1], A[0]], b = [B[3], B[2], B[1], B[0]];             // index = bit position
  const P = a.map((_, i) => c.g('XOR', a[i], b[i])), G = a.map((_, i) => c.g('AND', a[i], b[i]));
  c.out('C1', c.g('OR', G[0], c.g('AND', P[0], c0)));
  c.out('C2', c.g('OR3', G[1], c.g('AND', P[1], G[0]), c.g('AND3', P[1], P[0], c0)));
  c.out('C3', c.g('OR4', G[2], c.g('AND', P[2], G[1]), c.g('AND3', P[2], P[1], G[0]), c.g('AND4', P[2], P[1], P[0], c0)));
  const t5 = c.g('AND', c.g('AND4', P[3], P[2], P[1], P[0]), c0);
  c.out('C4', c.g('OR', c.g('OR4', G[3], c.g('AND', P[3], G[2]), c.g('AND3', P[3], P[2], G[1]), c.g('AND4', P[3], P[2], P[1], G[0])), t5)); solutions['cla4'] = c.json(); }
{ const c = new Circ(), clk = c.clock(), q = [c.add('D_FF'), c.add('D_FF'), c.add('D_FF')]; const vars = [[q[2], 0], [q[1], 0], [q[0], 0]];   // q2 q1 q0
  for (let bit = 2; bit >= 0; bit--) { const mins = []; for (let s = 0; s < 5; s++) if (((s + 1) % 5 >> bit) & 1) mins.push(s); c.wire(sop(c, vars, mins), q[bit], 0); c.wire(clk, q[bit], 1); }
  c.out('Q2', [q[2], 0]); c.out('Q1', [q[1], 0]); c.out('Q0', [q[0], 0]); solutions['mod5-counter'] = c.json(); }
{ const c = new Circ(), a = c.input('A'), b = c.input('B'), clk = c.clock(), f = c.add('D_FF'); const x = c.g('XOR', a, b);
  c.wire(c.g('OR3', c.g('AND', a, b), c.g('AND', a, [f, 0]), c.g('AND', b, [f, 0])), f, 0); c.wire(clk, f, 1); c.out('S', c.g('XOR', x, [f, 0])); c.out('C', [f, 0]); solutions['serial-adder'] = c.json(); }
{ const c = new Circ(), clk = c.clock(), f0 = c.add('D_FF'), f1 = c.add('D_FF'), fn = c.add('D_FF');   // mod-3 on the rising edge, P = (state 0); N samples P on the FALLING edge (clock through a NOT gate)
  const P = c.g('NOR', [f1, 0], [f0, 0]); c.wire(P, f0, 0); c.wire(clk, f0, 1); c.wire([f0, 0], f1, 0); c.wire(clk, f1, 1);
  c.wire(P, fn, 0); c.wire(c.g('NOT', clk), fn, 1); c.out('Q', c.g('OR', P, [fn, 0])); solutions['div3-50'] = c.json(); }


/* ── Advanced challenges #19–#30 ── */

/* #19 rca4: 4-bit Ripple-Carry Adder built from basic gates only (no FADD/HADD)
   Full adder: S = A XOR B XOR Cin;  Cout = (A AND B) OR (A AND Cin) OR (B AND Cin)
   A3=MSB, A0=LSB; ripple carry from bit 0 (LSB) to bit 3 (MSB) */
{ const c = new Circ();
  // inputs listed MSB-first per challenge; A3 is MSB, A0 is LSB
  const a3=c.input('A3'), a2=c.input('A2'), a1=c.input('A1'), a0=c.input('A0');
  const b3=c.input('B3'), b2=c.input('B2'), b1=c.input('B1'), b0=c.input('B0');
  const cin=c.input('Cin');
  function fa(a, b, ci) {
    const ab = c.g('XOR', a, b);
    const s  = c.g('XOR', ab, ci);
    const co = c.g('OR3', c.g('AND',a,b), c.g('AND',a,ci), c.g('AND',b,ci));
    return { s, co };
  }
  // Ripple from LSB (bit 0) to MSB (bit 3)
  const r0 = fa(a0, b0, cin);
  const r1 = fa(a1, b1, r0.co);
  const r2 = fa(a2, b2, r1.co);
  const r3 = fa(a3, b3, r2.co);
  c.out('S3', r3.s); c.out('S2', r2.s); c.out('S1', r1.s); c.out('S0', r0.s); c.out('Cout', r3.co);
  solutions['rca4'] = c.json(); }

/* #20 mult2: 2-bit multiplier  A1A0 × B1B0 = P3P2P1P0
   P0 = A0·B0
   P1 = A1·B0 XOR A0·B1
   P2 = A1·B1 XOR carry(A1·B0 + A0·B1)
   P3 = carry of P2 */
{ const c = new Circ(), a1=c.input('A1'), a0=c.input('A0'), b1=c.input('B1'), b0=c.input('B0');
  const p0 = c.g('AND', a0, b0);
  const ab = c.g('AND', a1, b0), ba = c.g('AND', a0, b1);
  const p1 = c.g('XOR', ab, ba);
  const c1 = c.g('AND', ab, ba);
  const ab11 = c.g('AND', a1, b1);
  const p2x = c.g('XOR', ab11, c1);
  const p3  = c.g('AND', ab11, c1);
  c.out('P3', p3); c.out('P2', p2x); c.out('P1', p1); c.out('P0', p0);
  solutions['mult2'] = c.json(); }

/* #21 comp4: 4-bit magnitude comparator via SOP */
{ const c = new Circ();
  const A = [3,2,1,0].map(k => c.input('A'+k));
  const B = [3,2,1,0].map(k => c.input('B'+k));
  // NA[i] = NOT A[i], NB[i] = NOT B[i]
  const NA = A.map(a => c.g('NOT', a));
  const NB = B.map(b => c.g('NOT', b));
  // EQ[i] = XNOR(A[i], B[i])
  const EQ = A.map((a,i) => c.g('XNOR', a, B[i]));
  // GT bit-by-bit with carry
  // GT3 = A3 AND NB3
  // GT2 = EQ3 AND A2 AND NB2
  // GT1 = EQ3 AND EQ2 AND A1 AND NB1
  // GT0 = EQ3 AND EQ2 AND EQ1 AND A0 AND NB0
  const gt3 = c.g('AND', A[0], NB[0]);
  const gt2 = c.g('AND3', EQ[0], A[1], NB[1]);
  const gt1 = c.g('AND4', EQ[0], EQ[1], A[2], NB[2]);
  const gt0base = c.g('AND4', EQ[0], EQ[1], EQ[2], A[3]);
  const gt0 = c.g('AND', gt0base, NB[3]);
  const gt  = c.g('OR4', gt3, gt2, gt1, gt0);
  const eq  = c.g('AND4', EQ[0], EQ[1], EQ[2], EQ[3]);
  const lt  = c.g('AND', c.g('NOT', gt), c.g('NOT', eq));
  c.out('GT', gt); c.out('EQ', eq); c.out('LT', lt);
  solutions['comp4'] = c.json(); }

/* #22 gray2bin: 4-bit Gray to Binary  B3=G3, B2=B3^G2, B1=B2^G1, B0=B1^G0 */
{ const c = new Circ(), g3=c.input('G3'), g2=c.input('G2'), g1=c.input('G1'), g0=c.input('G0');
  const b3=g3, b2=c.g('XOR',b3,g2), b1=c.g('XOR',b2,g1), b0=c.g('XOR',b1,g0);
  c.out('B3',b3); c.out('B2',b2); c.out('B1',b1); c.out('B0',b0);
  solutions['gray2bin'] = c.json(); }

/* #23 bin2gray: B3→G3=B3, G2=B3^B2, G1=B2^B1, G0=B1^B0 */
{ const c = new Circ(), b3=c.input('B3'), b2=c.input('B2'), b1=c.input('B1'), b0=c.input('B0');
  c.out('G3',b3); c.out('G2',c.g('XOR',b3,b2)); c.out('G1',c.g('XOR',b2,b1)); c.out('G0',c.g('XOR',b1,b0));
  solutions['bin2gray'] = c.json(); }

/* #24 alu1: 1-bit ALU slice  S1S0=00->AND, 01->OR, 10->ADD, 11->SUB(A+notB+Cin) */
{ const c = new Circ(), a=c.input('A'), b=c.input('B'), cin=c.input('Cin'), s1=c.input('S1'), s0=c.input('S0');
  // bEff = b XOR (s1 AND s0)  — only invert b when S1S0=11 (subtraction)
  const bEff = c.g('XOR', b, c.g('AND', s1, s0));
  // Full add: a + bEff + cin
  const sumXOR = c.g('XOR', a, bEff);
  const fSum   = c.g('XOR', sumXOR, cin);
  const fCout  = c.g('OR3', c.g('AND',a,bEff), c.g('AND',a,cin), c.g('AND',bEff,cin));
  // AND path, OR path
  const rAND = c.g('AND', a, b);
  const rOR  = c.g('OR',  a, b);
  // Select via: s1=0,s0=0 -> AND; s1=0,s0=1 -> OR; s1=1 -> fSum
  const ns1 = c.g('NOT', s1), ns0 = c.g('NOT', s0);
  const selAND = c.g('AND', ns1, ns0);   // s1=0 AND s0=0
  const selOR  = c.g('AND', ns1, s0);    // s1=0 AND s0=1
  // F = (selAND & rAND) | (selOR & rOR) | (s1 & fSum)
  const F = c.g('OR3', c.g('AND',selAND,rAND), c.g('AND',selOR,rOR), c.g('AND',s1,fSum));
  const Cout = c.g('AND', s1, fCout);
  c.out('F', F); c.out('Cout', Cout);
  solutions['alu1'] = c.json(); }

/* #25 parity4: odd parity P = NOT(D3 XOR D2 XOR D1 XOR D0) */
{ const c = new Circ(), d3=c.input('D3'), d2=c.input('D2'), d1=c.input('D1'), d0=c.input('D0');
  c.out('P', c.g('NOT', c.g('XOR', c.g('XOR', c.g('XOR', d3, d2), d1), d0)));
  solutions['parity4'] = c.json(); }

/* #26 prio3: 3-to-2 priority encoder */
{ const c = new Circ(), r2=c.input('R2'), r1=c.input('R1'), r0=c.input('R0');
  // A1=R2, A0=(NOT R2 AND R1), V=R2 OR R1 OR R0
  const a1 = r2;
  const a0 = c.g('AND', c.g('NOT', r2), r1);
  const v  = c.g('OR3', r2, r1, r0);
  c.out('A1', a1); c.out('A0', a0); c.out('V', v);
  solutions['prio3'] = c.json(); }

/* #27 mod6-counter: synchronous mod-6 counter, states 0-5, next = (state+1)%6
   State encoding Q2Q1Q0.  Next-state logic via SOP on 3 D-FFs. */
{ const c = new Circ(), clk = c.clock();
  const q = [c.add('D_FF'), c.add('D_FF'), c.add('D_FF')]; // q[0]=Q2 q[1]=Q1 q[2]=Q0
  const vars = [[q[0],0],[q[1],0],[q[2],0]]; // Q2, Q1, Q0
  // next states for 0..5: 1,2,3,4,5,0  (state 6 and 7 go to 0 via don't-care SOP)
  // For each output bit, compute which present states have next=1
  // Q2(next): states where next>=4: state 3→4, 4→5; Q2_next minterms: 3,4
  // Q1(next): states where next has bit1 set: 1(next=2),2(next=3),5(next=0 no)... next: 0→1(Q1=0),1→2(01),2→3(01),3→4(10),4→5(10),5→0
  //   Q2_next minterms (Q2Q1Q0): state3=011→Q2=1, state4=100→Q2=1; minterms 3,4
  //   Q1_next: state1=001→1, state2=010→1, state3=011→Q1_next=0,no; next(3)=4=100 no; next(1)=010 Q1=1, next(2)=011 Q1=1, next(5)=0 Q1=0
  //   Let me encode properly: state s, next(s)=(s+1)%6
  //   s=0(000)→1(001): Q2n=0,Q1n=0,Q0n=1 → Q0_next has minterm 0
  //   s=1(001)→2(010): Q1n=1,Q0n=0 → Q1_next minterm 1, Q0_next no
  //   s=2(010)→3(011): Q1n=1,Q0n=1 → Q1_next minterm 2, Q0_next minterm 2
  //   s=3(011)→4(100): Q2n=1 → Q2_next minterm 3
  //   s=4(100)→5(101): Q2n=1,Q0n=1 → Q2_next minterm 4, Q0_next minterm 4
  //   s=5(101)→0(000): all 0
  //   Q2_next minterms: 3,4;  Q1_next: 1,2;  Q0_next: 0,2,4
  const nxt2 = sop(c, vars, [3,4]);
  const nxt1 = sop(c, vars, [1,2]);
  const nxt0 = sop(c, vars, [0,2,4]);
  c.wire(nxt2, q[0], 0); c.wire(clk, q[0], 1);
  c.wire(nxt1, q[1], 0); c.wire(clk, q[1], 1);
  c.wire(nxt0, q[2], 0); c.wire(clk, q[2], 1);
  c.out('Q2',[q[0],0]); c.out('Q1',[q[1],0]); c.out('Q0',[q[2],0]);
  solutions['mod6-counter'] = c.json(); }

/* #28 johnson3: 3-bit Johnson counter using 3 D-FFs
   Sequence: 000→001→011→111→110→100→000
   D0 = NOT Q2, D1 = Q0, D2 = Q1  */
{ const c = new Circ(), clk = c.clock();
  const f0=c.add('D_FF'), f1=c.add('D_FF'), f2=c.add('D_FF');
  // D-input of f0 (Q0) = NOT Q2
  c.wire(c.g('NOT',[f2,0]), f0, 0); c.wire(clk, f0, 1);
  // D-input of f1 (Q1) = Q0
  c.wire([f0,0], f1, 0); c.wire(clk, f1, 1);
  // D-input of f2 (Q2) = Q1
  c.wire([f1,0], f2, 0); c.wire(clk, f2, 1);
  c.out('Q2',[f2,0]); c.out('Q1',[f1,0]); c.out('Q0',[f0,0]);
  solutions['johnson3'] = c.json(); }

/* #29 and-nor: AND gate from NOR gates only  Y = A AND B = NOR(NOT A, NOT B)
   na = NOR(A,A) = NOT A,  nb = NOR(B,B) = NOT B,  Y = NOR(na,nb) = A AND B  */
{ const c = new Circ(), a=c.input('A'), b=c.input('B');
  const na=c.g('NOR',a,a), nb=c.g('NOR',b,b);
  c.out('Y', c.g('NOR',na,nb));
  solutions['and-nor'] = c.json(); }

/* #30 johnson4: 4-bit Johnson counter  D0=NOT Q3, D1=Q0, D2=Q1, D3=Q2
   Sequence: 0000->0001->0011->0111->1111->1110->1100->1000->0000  */
{ const c = new Circ(), clk=c.clock();
  const f0=c.add('D_FF'), f1=c.add('D_FF'), f2=c.add('D_FF'), f3=c.add('D_FF');
  // D0 = NOT Q3
  c.wire(c.g('NOT',[f3,0]), f0, 0); c.wire(clk, f0, 1);
  // D1 = Q0
  c.wire([f0,0], f1, 0); c.wire(clk, f1, 1);
  // D2 = Q1
  c.wire([f1,0], f2, 0); c.wire(clk, f2, 1);
  // D3 = Q2
  c.wire([f2,0], f3, 0); c.wire(clk, f3, 1);
  c.out('Q3',[f3,0]); c.out('Q2',[f2,0]); c.out('Q1',[f1,0]); c.out('Q0',[f0,0]);
  solutions['johnson4'] = c.json(); }

/* #31 or-nor */
{ const c = new Circ(), a=c.input('A'), b=c.input('B'), nr=c.g('NOR',a,b);
  c.out('Y', c.g('NOR',nr,nr)); solutions['or-nor'] = c.json(); }

/* #32 xnor-nand (5 NAND gates) */
{ const c = new Circ(), a=c.input('A'), b=c.input('B');
  const t=c.g('NAND',a,b), n1=c.g('NAND',a,t), n2=c.g('NAND',b,t), xr=c.g('NAND',n1,n2);
  c.out('Y', c.g('NAND',xr,xr)); solutions['xnor-nand'] = c.json(); }

/* #33 half-subtractor */
{ const c = new Circ(), a=c.input('A'), b=c.input('B');
  c.out('DIFF', c.g('XOR',a,b)); c.out('BOUT', c.g('AND', c.g('NOT',a), b));
  solutions['half-subtractor'] = c.json(); }

/* #34 demux1to4 */
{ const c = new Circ(), inp=c.input('IN'), s1=c.input('S1'), s0=c.input('S0');
  const ns1=c.g('NOT',s1), ns0=c.g('NOT',s0);
  c.out('Y0', c.g('AND3',inp,ns1,ns0)); c.out('Y1', c.g('AND3',inp,ns1,s0));
  c.out('Y2', c.g('AND3',inp,s1,ns0));  c.out('Y3', c.g('AND3',inp,s1,s0));
  solutions['demux1to4'] = c.json(); }

/* #35 decoder2to4-en */
{ const c = new Circ(), en=c.input('EN'), a1=c.input('A1'), a0=c.input('A0');
  const na1=c.g('NOT',a1), na0=c.g('NOT',a0);
  c.out('Y0', c.g('AND3',en,na1,na0)); c.out('Y1', c.g('AND3',en,na1,a0));
  c.out('Y2', c.g('AND3',en,a1,na0));  c.out('Y3', c.g('AND3',en,a1,a0));
  solutions['decoder2to4-en'] = c.json(); }

/* #36 even-parity4 */
{ const c = new Circ(), d3=c.input('D3'), d2=c.input('D2'), d1=c.input('D1'), d0=c.input('D0');
  c.out('PE', c.g('XOR', c.g('XOR',d3,d2), c.g('XOR',d1,d0)));
  solutions['even-parity4'] = c.json(); }

/* #37 inc3 */
{ const c = new Circ(), a2=c.input('A2'), a1=c.input('A1'), a0=c.input('A0');
  const s0=c.g('NOT',a0), s1=c.g('XOR',a1,a0), c2=c.g('AND',a1,a0);
  c.out('S2', c.g('XOR',a2,c2)); c.out('S1', s1); c.out('S0', s0); c.out('COUT', c.g('AND',a2,c2));
  solutions['inc3'] = c.json(); }

/* #38 comparator2 */
{ const c = new Circ(), a1=c.input('A1'), a0=c.input('A0'), b1=c.input('B1'), b0=c.input('B0');
  const eq1=c.g('XNOR',a1,b1), eq0=c.g('XNOR',a0,b0);
  c.out('GT', c.g('OR', c.g('AND',a1,c.g('NOT',b1)), c.g('AND3',eq1,a0,c.g('NOT',b0))));
  c.out('EQ', c.g('AND',eq1,eq0));
  c.out('LT', c.g('OR', c.g('AND',c.g('NOT',a1),b1), c.g('AND3',eq1,c.g('NOT',a0),b0)));
  solutions['comparator2'] = c.json(); }

/* #39 bcd-7seg */
{ const c = new Circ(), b3=c.input('B3'), b2=c.input('B2'), b1=c.input('B1'), b0=c.input('B0');
  const nb2=c.g('NOT',b2), nb1=c.g('NOT',b1), nb0=c.g('NOT',b0);
  c.out('A', c.g('OR4', b3, b1, c.g('AND',b2,b0), c.g('AND',nb2,nb0)));
  c.out('B', c.g('OR3', nb2, c.g('AND',b1,b0), c.g('AND',nb1,nb0)));
  c.out('C', c.g('OR3', b2, nb1, b0));
  c.out('D', c.g('OR', c.g('OR4', b3, c.g('AND',nb2,nb0), c.g('AND',nb2,b1), c.g('AND',b1,nb0)), c.g('AND3',b2,nb1,b0)));
  c.out('E', c.g('AND', nb0, c.g('OR',nb2,b1)));
  c.out('F', c.g('OR4', b3, c.g('AND',nb1,nb0), c.g('AND',b2,nb1), c.g('AND',b2,nb0)));
  c.out('G', c.g('OR4', b3, c.g('AND',b2,nb1), c.g('AND',nb2,b1), c.g('AND',b1,nb0)));
  solutions['bcd-7seg'] = c.json(); }

/* #40 updown2 */
{ const c = new Circ(), up=c.input('UP'), clk=c.clock();
  const f1=c.add('D_FF'), f0=c.add('D_FF');
  c.wire(c.g('NOT',[f0,0]), f0, 0); c.wire(clk, f0, 1);
  c.wire(c.g('XOR', c.g('XNOR',[f0,0],up), [f1,0]), f1, 0); c.wire(clk, f1, 1);
  c.out('Q1',[f1,0]); c.out('Q0',[f0,0]);
  solutions['updown2'] = c.json(); }
