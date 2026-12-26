/* codegen.js — circuit -> Python / C / C++ / JavaScript / Arduino / Verilog / SystemVerilog / VHDL.
 * Pure functions (no DOM). Semantics are taken from evaluateGate() in gates.js and verified by tests/codegen.exec.test.js,
 * which compiles/runs the generated code (python3, node, gcc, g++, iverilog, ghdl) and compares it with simulateCircuit().
 *
 * Scope (deliberately explicit):
 *   - Combinational circuits with every gate and MSI block:           Python, C, C++, JavaScript, Arduino, Verilog, SystemVerilog, VHDL
 *   - Circuits with flip-flops (SR / D / JK / T, rising or falling):    Verilog, SystemVerilog, VHDL
 *   - Anything else (flip-flops in software/Arduino targets, combinational feedback loops) is REFUSED with an explanation,
 *     instead of producing code that looks complete but behaves differently from the simulator. */
(function (root) {
  var SEQ = { SR_FF: 1, D_FF: 1, JK_FF: 1, T_FF: 1 };
  var IO = { INPUT: 1, CLOCK: 1, OUTPUT: 1, LED: 1 };
  var COMB = { BUFFER: 1, NOT: 1, AND: 1, OR: 1, NAND: 1, NOR: 1, XOR: 1, XNOR: 1, AND3: 1, OR3: 1, AND4: 1, OR4: 1, NAND3: 1, NOR3: 1,
               MUX2: 1, MUX4: 1, DEMUX2: 1, DEMUX4: 1, DEC2: 1, DEC3: 1, ENC4: 1, PRIO4: 1, BIN2HEX: 1, SEG7: 1, COMP1: 1, COMP2: 1, HADD: 1, FADD: 1, ADD2: 1, SUB2: 1, ALU1: 1, PAR4: 1 };
  var LANG_NAMES = { python: 'Python', c: 'C', cpp: 'C++', javascript: 'JavaScript', arduino: 'Arduino', verilog: 'Verilog', systemverilog: 'SystemVerilog', vhdl: 'VHDL' };

  var KW = {
    python: 'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield int print sum min max abs all any len str float list dict set id input type object range bool',
    c: 'auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while main printf scanf puts stdio stdlib',
    cpp: 'auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while main printf scanf puts stdio stdlib alignas alignof and and_eq asm bitand bitor bool catch class compl concept constexpr const_cast decltype delete dynamic_cast explicit export false friend mutable namespace new noexcept not not_eq nullptr operator or or_eq private protected public reinterpret_cast static_cast template this thread_local throw true try typeid typename using virtual wchar_t xor xor_eq std cout cin endl string vector iostream',
    javascript: 'abstract arguments await boolean break byte case catch char class const continue debugger default delete do double else enum eval export extends false final finally float for function goto if implements import in instanceof int interface let long native new null package private protected public return short static super switch synchronized this throw throws transient true try typeof var void volatile while with yield console Math Number Boolean Object Array String evaluateCircuit',
    arduino: 'auto break case char const continue default do double else enum extern float for goto if int long register return short signed sizeof static struct switch typedef union unsigned void volatile while setup loop pinMode digitalRead digitalWrite INPUT OUTPUT HIGH LOW Serial Arduino delay',
    verilog: 'always and assign automatic begin buf case casex casez cell cmos config deassign default defparam design disable edge else end endcase endconfig endfunction endgenerate endmodule endprimitive endspecify endtable endtask event for force forever fork function generate genvar highz0 highz1 if ifnone incdir include initial inout input instance integer join large liblist library localparam macromodule medium module nand negedge nmos nor noshowcancelled not notif0 notif1 or output parameter pmos posedge primitive pull0 pull1 pulldown pullup rcmos real realtime reg release repeat rnmos rpmos rtran rtranif0 rtranif1 scalared showcancelled signed small specify specparam strong0 strong1 supply0 supply1 table task time tran tranif0 tranif1 tri tri0 tri1 triand trior trireg unsigned use uwire vectored wait wand weak0 weak1 while wire wor xnor xor circuit',
    systemverilog: 'accept_on alias always always_comb always_ff always_latch and assert assign assume automatic before begin bind bins binsof bit break buf bufif0 bufif1 byte case casex casez cell chandle checker class clocking cmos config const constraint context continue cover covergroup coverpoint cross deassign default defparam design disable dist do edge else end endcase endchecker endclass endclocking endconfig endfunction endgenerate endgroup endinterface endmodule endpackage endprimitive endprogram endproperty endspecify endsequence endtable endtask enum event eventually expect export extends extern final first_match for force foreach forever fork forkjoin function generate genvar global highz0 highz1 if iff ifnone ignore_bins illegal_bins implements implies import in incdir include initial inout input inside instance int integer interconnect interface intersect join join_any join_none large let liblist library local localparam logic longint macromodule matches medium modport module nand negedge nettype new nexttime nmos nor noshowcancelled not notif0 notif1 null or output package packed parameter pmos posedge primitive priority program property protected pull0 pull1 pulldown pullup pulsestyle_ondetect pulsestyle_onevent pure rand randc randcase randsequence rcmos real realtime ref reg reject_on release repeat restrict return rnmos rpmos rtran rtranif0 rtranif1 s_always s_eventually s_nexttime s_until s_until_with scalared sequence shortint shortreal showcancelled signed small soft solve specify specparam static string strong strong0 strong1 struct super supply0 supply1 sync_accept_on sync_reject_on table tagged task this throughout time timeprecision timeunit tran tranif0 tranif1 tri tri0 tri1 triand trior trireg type typedef union unique unique0 unsigned until until_with untyped use uwire var vectored virtual void wait wait_order wand weak weak0 weak1 while wildcard wire with within wor xnor xor circuit',
    vhdl: 'abs access after alias all and architecture array assert attribute begin block body buffer bus case component configuration constant disconnect downto else elsif end entity exit file for function generate generic group guarded if impure in inertial inout is label library linkage literal loop map mod nand new next nor not null of on open or others out package port postponed procedure process pure range record register reject rem report return rol ror select severity signal shared sla sll sra srl subtype then to transport type unaffected units until use variable wait when while with xnor xor circuit behavioral std_logic std_logic_1164 ieee low high'
  };
  Object.keys(KW).forEach(function (k) { var o = {}; KW[k].split(' ').forEach(function (w) { o[w] = 1; }); KW[k] = o; });

  /* ---------- tiny boolean AST ---------- */
  var C0 = { t: 'c', v: 0 };
  var C1 = { t: 'c', v: 1 };
  function V(n) { return { t: 'v', n: n }; }
  function AND() { return { t: 'and', a: [].slice.call(arguments) }; }
  function OR()  { return { t: 'or',  a: [].slice.call(arguments) }; }
  function XOR() { return { t: 'xor', a: [].slice.call(arguments) }; }
  function NOT(x) { return { t: 'not', a: x }; }
  function MUX(s, one, zero) { return { t: 'mux', s: s, one: one, zero: zero }; }

  function muxTree4(bits, vars) {
    function build(idx, level) {
      if (level < 0) return bits[idx] ? C1 : C0;
      var step = 1 << level;
      var hi = build(idx | step, level - 1);
      var lo = build(idx, level - 1);
      if (hi.t === 'c' && lo.t === 'c' && hi.v === lo.v) return hi;
      return MUX(vars[level], hi, lo);
    }
    return build(0, 3);
  }

  var SEG7_TABLE = [
    [1,1,1,1,1,1,0], [0,1,1,0,0,0,0], [1,1,0,1,1,0,1], [1,1,1,1,0,0,1],
    [0,1,1,0,0,1,1], [1,0,1,1,0,1,1], [1,0,1,1,1,1,1], [1,1,1,0,0,0,0],
    [1,1,1,1,1,1,1], [1,1,1,1,0,1,1], [1,1,1,0,1,1,1], [0,0,1,1,1,1,1],
    [1,0,0,1,1,1,0], [0,1,1,1,1,0,1], [1,0,0,1,1,1,1], [1,0,0,0,1,1,1],
  ];

  /* outputs of a combinational block as ASTs, given its input ASTs (pin order = GATE_DEFS / evaluateGate) */
  function blockOutputs(type, I) {
    var a = I[0] || C0, b = I[1] || C0, c = I[2] || C0, d = I[3] || C0, e = I[4] || C0;
    switch (type) {
      case 'BUFFER': return [a];
      case 'NOT': return [NOT(a)];
      case 'AND': return [AND(a, b)];       case 'AND3': return [AND(a, b, c)];  case 'AND4': return [AND(a, b, c, d)];
      case 'OR': return [OR(a, b)];         case 'OR3': return [OR(a, b, c)];    case 'OR4': return [OR(a, b, c, d)];
      case 'NAND': return [NOT(AND(a, b))]; case 'NOR': return [NOT(OR(a, b))];
      case 'NAND3': return [NOT(AND(a, b, c))]; case 'NOR3': return [NOT(OR(a, b, c))];
      case 'XOR': return [XOR(a, b)];       case 'XNOR': return [NOT(XOR(a, b))];
      case 'MUX2': return [MUX(c, b, a)];                                     /* sel ? B : A */
      case 'MUX4': { var s0 = I[4] || C0, s1 = I[5] || C0; return [MUX(s1, MUX(s0, d, c), MUX(s0, b, a))]; }   /* index = S1*2 + S0 */
      case 'DEMUX2': return [AND(NOT(b), a), AND(b, a)];                       /* Y0 = in & !sel, Y1 = in & sel */
      case 'DEMUX4': return [AND(a, NOT(c), NOT(b)), AND(a, NOT(c), b), AND(a, c, NOT(b)), AND(a, c, b)];
      case 'DEC2': { var o2 = []; for (var k = 0; k < 4; k++) o2.push(AND(k & 2 ? b : NOT(b), k & 1 ? a : NOT(a))); return o2; }   /* value = B*2 + A */
      case 'DEC3': { var o3 = []; for (var j = 0; j < 8; j++) o3.push(AND(j & 4 ? c : NOT(c), j & 2 ? b : NOT(b), j & 1 ? a : NOT(a))); return o3; }
      case 'ENC4': return [OR(d, AND(NOT(c), b)), OR(d, c)];                  /* highest active input wins; none -> 00 */
      case 'PRIO4': return [OR(d, AND(NOT(c), b)), OR(d, c), OR(a, b, c, d)]; /* A0, A1, GS */
      case 'BIN2HEX': return [a, b, c, d];
      case 'SEG7': {
        var vars = [a, b, c, d], res = [];
        for (var s = 0; s < 7; s++) res.push(muxTree4(SEG7_TABLE.map(function (row) { return row[s]; }), vars));
        return res;
      }
      case 'COMP1': return [AND(a, NOT(b)), NOT(XOR(a, b)), AND(NOT(a), b)];  /* A>B, A=B, A<B */
      case 'COMP2': {
        var eq1 = NOT(XOR(b, d)), eq0 = NOT(XOR(a, c));
        return [OR(AND(b, NOT(d)), AND(eq1, a, NOT(c))), AND(eq1, eq0), OR(AND(NOT(b), d), AND(eq1, NOT(a), c))];
      }
      case 'HADD': return [XOR(a, b), AND(a, b)];
      case 'FADD': return [XOR(a, b, c), OR(AND(a, b), AND(b, c), AND(a, c))];
      case 'ADD2': {
        var c0 = OR(AND(a, c), AND(c, e), AND(a, e));
        return [XOR(a, c, e), XOR(b, d, c0), OR(AND(b, d), AND(d, c0), AND(b, c0))];
      }
      case 'SUB2': {
        var b0 = OR(AND(NOT(a), c), AND(NOT(XOR(a, c)), e));
        return [XOR(a, c, e), XOR(b, d, b0), OR(AND(NOT(b), d), AND(NOT(XOR(b, d)), b0))];
      }
      case 'ALU1': {
        var aluF = MUX(e, MUX(d, XOR(a, b, c), XOR(a, b)), MUX(d, OR(a, b), AND(a, b)));
        var aluCo = AND(e, d, OR(AND(a, b), AND(b, c), AND(a, c)));
        return [aluF, aluCo];
      }
      case 'PAR4': return [XOR(a, b, c, d), NOT(XOR(a, b, c, d))];
    }
    return null;
  }

  /* ---------- renderers ---------- */
  function join(parts, op) { return '(' + parts.join(op) + ')'; }
  var R = {
    python: { c: function (v) { return String(v); }, not: function (x) { return '(' + x + ' ^ 1)'; }, and: function (p) { return join(p, ' & '); },
              or: function (p) { return join(p, ' | '); }, xor: function (p) { return join(p, ' ^ '); }, mux: function (s, o, z) { return '(' + o + ' if ' + s + ' else ' + z + ')'; } },
    c:      { c: function (v) { return String(v); }, not: function (x) { return '(' + x + ' ^ 1)'; }, and: function (p) { return join(p, ' & '); },
              or: function (p) { return join(p, ' | '); }, xor: function (p) { return join(p, ' ^ '); }, mux: function (s, o, z) { return '(' + s + ' ? ' + o + ' : ' + z + ')'; } },
    verilog:{ c: function (v) { return "1'b" + v; }, not: function (x) { return '(~' + x + ')'; }, and: function (p) { return join(p, ' & '); },
              or: function (p) { return join(p, ' | '); }, xor: function (p) { return join(p, ' ^ '); }, mux: function (s, o, z) { return '(' + s + ' ? ' + o + ' : ' + z + ')'; } },
    vhdl:   { c: function (v) { return v ? 'HIGH' : 'LOW'; }, not: function (x) { return '(not ' + x + ')'; }, and: function (p) { return join(p, ' and '); },
              or: function (p) { return join(p, ' or '); }, xor: function (p) { return join(p, ' xor '); },
              /* VHDL-93 has no conditional *expression*: express the mux with boolean operators */
              mux: function (s, o, z) { return '((' + s + ' and ' + o + ') or ((not ' + s + ') and ' + z + '))'; } }
  };
  R.cpp = R.c;
  R.javascript = R.c;
  R.arduino = R.c;
  R.systemverilog = R.verilog;
  function render(lang, n, names) {
    var r = R[lang];
    function go(x) {
      switch (x.t) {
        case 'c': return r.c(x.v);
        case 'v': return x.n;
        case 'not': return r.not(go(x.a));
        case 'and': return r.and(x.a.map(go));
        case 'or': return r.or(x.a.map(go));
        case 'xor': return r.xor(x.a.map(go));
        case 'mux': return r.mux(go(x.s), go(x.one), go(x.zero));
      }
    }
    return go(n);
  }
  /* no redundant outer parentheses on the right-hand side of an assignment */
  function rhs(s) { return (s.charAt(0) === '(' && s.charAt(s.length - 1) === ')' && balanced(s.slice(1, -1))) ? s.slice(1, -1) : s; }
  function balanced(s) { var d = 0; for (var i = 0; i < s.length; i++) { if (s[i] === '(') d++; else if (s[i] === ')') { if (--d < 0) return false; } } return d === 0; }

  /* ---------- names ---------- */
  function slug(s, lang) {
    var n = String(s == null ? '' : s).replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_]/g, '').toLowerCase();
    if (lang === 'vhdl') n = n.replace(/_+/g, '_').replace(/^_+|_+$/g, '');
    return n;
  }
  function makeNamer(lang) {
    var used = {};
    return {
      reserve: function (n) { used[n.toLowerCase()] = 1; },
      pick: function (label, fallback, uid) {
        var n = slug(label, lang) || fallback;
        if (/^[0-9]/.test(n)) n = 's_' + n;
        if (KW[lang][n]) n = n + '_x';
        if (used[n]) n = n + '_' + uid;
        while (used[n]) n += '_';
        if (lang === 'vhdl') n = n.replace(/_+$/g, '') || fallback;
        used[n] = 1; return n;
      }
    };
  }

  /* ---------- analysis ---------- */
  function analyse(gates, conns, lang) {
    var byId = {}; gates.forEach(function (g) { byId[g.id] = g; });
    var into = {};                               /* "toId:toPin" -> {fromId, fromPin} */
    conns.forEach(function (c) { var k = c.toId + ':' + (c.toPin || 0); if (!into[k]) into[k] = { fromId: c.fromId, fromPin: c.fromPin || 0 }; });
    var inputs = gates.filter(function (g) { return g.type === 'INPUT' || g.type === 'CLOCK'; }).sort(function (a, b) { return a.id - b.id; });
    var sinks = gates.filter(function (g) { return g.type === 'OUTPUT' || g.type === 'LED'; }).sort(function (a, b) { return a.id - b.id; });
    var blocks = gates.filter(function (g) { return !IO[g.type]; }).sort(function (a, b) { return a.id - b.id; });
    var unsupported = [];
    blocks.forEach(function (g) {
      if (SEQ[g.type]) { if (lang !== 'verilog' && lang !== 'systemverilog' && lang !== 'vhdl') unsupported.push({ id: g.id, type: g.type, reason: 'flip-flop: sequential circuits can only be exported to Verilog, SystemVerilog, or VHDL' }); }
      else if (!COMB[g.type]) unsupported.push({ id: g.id, type: g.type, reason: 'unknown component type' });
    });

    var nm = makeNamer(lang);
    blocks.forEach(function (g) { for (var k = 0; k < 8; k++) nm.reserve('w' + g.id + '_' + k); });
    nm.reserve('clk_unused');
    var inName = {}, outName = {};
    inputs.forEach(function (g) { inName[g.id] = nm.pick(g.label, g.type === 'CLOCK' ? 'clk' : 'in' + g.id, g.id); });
    sinks.forEach(function (g) { outName[g.id] = nm.pick(g.label, 'out' + g.id, g.id); });

    function sig(gid, pin) {                      /* AST for output pin `pin` of gate gid */
      var g = byId[gid]; if (!g) return C0;
      if (g.type === 'INPUT' || g.type === 'CLOCK') return V(inName[gid]);
      var def = blockOutputs(g.type, []) , cnt = SEQ[g.type] ? 2 : (def ? def.length : 0);
      if (pin >= cnt) return C0;
      return V('w' + gid + '_' + pin);
    }
    function pinAst(gid, pin) { var c = into[gid + ':' + pin]; return c ? sig(c.fromId, c.fromPin) : C0; }

    /* dependency order of the COMBINATIONAL blocks (flip-flop outputs and inputs are sources; flip-flop inputs are sinks) */
    var comb = blocks.filter(function (g) { return COMB[g.type]; }), indeg = {}, adj = {};
    comb.forEach(function (g) { indeg[g.id] = 0; adj[g.id] = []; });
    var seen = {};
    comb.forEach(function (g) {
      var n = (blockOutputs(g.type, []) || []).length; void n;
      for (var p = 0; p < 6; p++) {
        var c = into[g.id + ':' + p]; if (!c || !byId[c.fromId] || !COMB[byId[c.fromId].type]) continue;
        var key = c.fromId + '>' + g.id; if (seen[key]) continue; seen[key] = 1; adj[c.fromId].push(g.id); indeg[g.id]++;
      }
    });
    var queue = comb.filter(function (g) { return indeg[g.id] === 0; }).map(function (g) { return g.id; }), order = [];
    while (queue.length) { queue.sort(function (a, b) { return a - b; }); var id = queue.shift(); order.push(id); adj[id].forEach(function (n) { if (--indeg[n] === 0) queue.push(n); }); }
    if (order.length !== comb.length) {
      var inLoop = comb.filter(function (g) { return order.indexOf(g.id) === -1; });
      inLoop.forEach(function (g) { unsupported.push({ id: g.id, type: g.type, reason: 'part of a combinational feedback loop (e.g. a latch built from gates); the generated code would not match the simulator' }); });
    }
    return { byId: byId, inputs: inputs, sinks: sinks, blocks: blocks, comb: comb, order: order, ff: blocks.filter(function (g) { return SEQ[g.type]; }),
             inName: inName, outName: outName, sig: sig, pinAst: pinAst, unsupported: unsupported };
  }

  function blockedText(lang, A, total) {
    var cm = { python: '# ', c: '// ', cpp: '// ', javascript: '// ', arduino: '// ', verilog: '// ', systemverilog: '// ', vhdl: '-- ' }[lang];
    var L = ['GateMeld (by Nodexi) — ' + LANG_NAMES[lang] + ' export NOT generated', '',
             'This circuit contains parts the ' + LANG_NAMES[lang] + ' export cannot represent faithfully,',
             'so no code was produced (partial code would behave differently from the simulator):', ''];
    A.unsupported.forEach(function (u) { L.push('  - ' + u.type + ' #' + u.id + ': ' + u.reason); });
    L.push('');
    if (A.unsupported.some(function (u) { return /flip-flop/.test(u.reason); })) L.push('Tip: choose the Verilog, SystemVerilog, or VHDL tab for circuits with flip-flops, or the JSON tab to keep the full circuit.');
    else L.push('Tip: remove the listed parts, or choose the JSON tab to keep the full circuit.');
    return L.map(function (l) { return (cm + l).replace(/\s+$/, ''); }).join('\n') + '\n';
  }

  /* ---------- emitters ---------- */
  function initVal(g) { return g.type === 'CLOCK' ? (g.clockVal ? 1 : 0) : (g.value ? 1 : 0); }
  function blockStatements(A, lang, fmt) {      /* [ [name, astString] ... ] in dependency order */
    var out = [];
    A.order.forEach(function (id) {
      var g = A.byId[id], I = [];
      for (var p = 0; p < 6; p++) I.push(A.pinAst(id, p));
      blockOutputs(g.type, I).forEach(function (n, k) { out.push([('w' + id + '_' + k), rhs(render(lang, n, null))]); });
    });
    return out;
  }
  function header(lang, gates, conns) { return 'Gates: ' + gates.length + ' | Wires: ' + conns.length; }

  function genPython(A, gates, conns) {
    var L = ['"""', 'GateMeld (by Nodexi) Circuit — Python', header('python', gates, conns), '"""', ''];
    if (A.inputs.length) { L.push('# Inputs'); A.inputs.forEach(function (g) { L.push(A.inName[g.id] + ' = ' + initVal(g)); }); L.push(''); }
    var st = blockStatements(A, 'python'); if (st.length) { L.push('# Gates (in dependency order)'); st.forEach(function (s) { L.push(s[0] + ' = ' + s[1]); }); }
    if (A.sinks.length) {
      L.push('', '# Outputs'); A.sinks.forEach(function (g) { L.push(A.outName[g.id] + ' = ' + rhs(render('python', A.pinAst(g.id, 0)))); });
      L.push('', '# Print'); A.sinks.forEach(function (g) { var n = A.outName[g.id]; L.push('print(f"' + n + ' = {' + n + '}")'); });
    }
    return L.join('\n') + '\n';
  }
  function genC(A, gates, conns, cpp) {
    var L = ['/* GateMeld (by Nodexi) Circuit — ' + (cpp ? 'C++' : 'C') + ' */', '/* ' + header('c', gates, conns) + ' */', cpp ? '#include <iostream>' : '#include <stdio.h>', '', cpp ? 'int main() {' : 'int main(void) {'];
    A.inputs.forEach(function (g) { L.push('    int ' + A.inName[g.id] + ' = ' + initVal(g) + ';'); });
    if (A.inputs.length) L.push('');
    blockStatements(A, 'c').forEach(function (s) { L.push('    int ' + s[0] + ' = ' + s[1] + ';'); });
    if (A.sinks.length) {
      L.push(''); A.sinks.forEach(function (g) { L.push('    int ' + A.outName[g.id] + ' = ' + rhs(render('c', A.pinAst(g.id, 0))) + ';'); });
      L.push(''); A.sinks.forEach(function (g) { var n = A.outName[g.id]; L.push(cpp ? '    std::cout << "' + n + ' = " << ' + n + ' << std::endl;' : '    printf("' + n + ' = %d\\n", ' + n + ');'); });
    }
    L.push('    return 0;', '}'); return L.join('\n') + '\n';
  }
  function genJavaScript(A, gates, conns) {
    var L = ['// GateMeld (by Nodexi) Circuit — JavaScript', '// ' + header('javascript', gates, conns), '', 'function evaluateCircuit(inputs) {', '  inputs = inputs || {};'];
    A.inputs.forEach(function (g) { var n = A.inName[g.id]; L.push('  const ' + n + ' = inputs.' + n + ' ? 1 : 0;'); });
    var st = blockStatements(A, 'javascript');
    if (st.length) { if (A.inputs.length) L.push(''); st.forEach(function (s) { L.push('  const ' + s[0] + ' = (' + s[1] + ') & 1;'); }); }
    var ret = A.sinks.map(function (g) { var n = A.outName[g.id]; return n + ': (' + rhs(render('javascript', A.pinAst(g.id, 0))) + ') & 1'; });
    L.push('', '  return { ' + ret.join(', ') + ' };', '}', '');
    var defArgs = A.inputs.map(function (g) { return A.inName[g.id] + ': ' + initVal(g); }).join(', ');
    L.push('console.log(evaluateCircuit({ ' + defArgs + ' }));');
    return L.join('\n') + '\n';
  }
  function genArduino(A, gates, conns) {
    var pins = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'], pIdx = 0;
    function nextPin() { return pIdx < pins.length ? pins[pIdx++] : pIdx++; }
    var L = ['/* GateMeld (by Nodexi) Circuit — Arduino Sketch (.ino) */', '/* ' + header('arduino', gates, conns) + ' */', ''];
    var inPins = {}, outPins = {};
    A.inputs.forEach(function (g) { var p = 'PIN_' + A.inName[g.id].toUpperCase(); inPins[g.id] = p; L.push('const int ' + p + ' = ' + nextPin() + ';'); });
    A.sinks.forEach(function (g) { var p = 'PIN_' + A.outName[g.id].toUpperCase(); outPins[g.id] = p; L.push('const int ' + p + ' = ' + nextPin() + ';'); });
    L.push('', 'void setup() {');
    A.inputs.forEach(function (g) { L.push('  pinMode(' + inPins[g.id] + ', INPUT);'); });
    A.sinks.forEach(function (g) { L.push('  pinMode(' + outPins[g.id] + ', OUTPUT);'); });
    L.push('}', '', 'void loop() {');
    A.inputs.forEach(function (g) { L.push('  int ' + A.inName[g.id] + ' = digitalRead(' + inPins[g.id] + ') ? 1 : 0;'); });
    if (A.inputs.length) L.push('');
    blockStatements(A, 'arduino').forEach(function (s) { L.push('  int ' + s[0] + ' = (' + s[1] + ') & 1;'); });
    if (A.sinks.length) {
      L.push('');
      A.sinks.forEach(function (g) { L.push('  int ' + A.outName[g.id] + ' = (' + rhs(render('arduino', A.pinAst(g.id, 0))) + ') & 1;'); });
      A.sinks.forEach(function (g) { L.push('  digitalWrite(' + outPins[g.id] + ', ' + A.outName[g.id] + ' ? HIGH : LOW);'); });
    }
    L.push('}'); return L.join('\n') + '\n';
  }

  function ffLogic(g, A, lang) {                 /* returns {clk, edge, body[]} using signal strings */
    var q = 'w' + g.id + '_0', p = function (i) { return rhs(render(lang, A.pinAst(g.id, i))); };
    var V_ = lang === 'verilog';
    var one = V_ ? "1'b1" : "'1'", zero = V_ ? "1'b0" : "'0'";
    function ref(i) { return render(lang, A.pinAst(g.id, i)); }
    var body, clkIdx;
    if (g.type === 'D_FF') { clkIdx = 1; body = [q + ' <= ' + ref(0) + ';']; }
    else if (g.type === 'T_FF') { clkIdx = 1; body = V_ ? ['if (' + ref(0) + ') ' + q + ' <= ~' + q + ';'] : ['if ' + ref(0) + " = '1' then " + q + ' <= not ' + q + '; end if;']; }
    else if (g.type === 'JK_FF') {
      clkIdx = 2; var J = ref(0), K = ref(1);
      body = V_ ? ['if (' + J + ' & ' + K + ') ' + q + ' <= ~' + q + ';', 'else if (' + J + ') ' + q + ' <= ' + one + ';', 'else if (' + K + ') ' + q + ' <= ' + zero + ';']
                : ['if (' + J + ' and ' + K + ") = '1' then " + q + ' <= not ' + q + ';', 'elsif ' + J + " = '1' then " + q + " <= '1';", 'elsif ' + K + " = '1' then " + q + " <= '0';", 'end if;'];
    } else {                                      /* SR_FF: S=0 R=1 CLK=2 ; S&R together = hold */
      clkIdx = 2; var S = ref(0), Rr = ref(1);
      body = V_ ? ['if (' + S + ' & ~' + Rr + ') ' + q + ' <= ' + one + ';', 'else if (' + Rr + ' & ~' + S + ') ' + q + ' <= ' + zero + ';']
                : ['if (' + S + " and (not " + Rr + ")) = '1' then " + q + " <= '1';", 'elsif (' + Rr + ' and (not ' + S + ")) = '1' then " + q + " <= '0';", 'end if;'];
    }
    void p;
    return { clk: ref(clkIdx), falling: g.type === 'T_FF' && g.fallingEdge === true, body: body };
  }

  function genVerilog(A, gates, conns, sv) {
    var ports = [];
    A.inputs.forEach(function (g) { ports.push((sv ? '    input  logic ' : '    input  wire ') + A.inName[g.id]); });
    A.sinks.forEach(function (g) { ports.push((sv ? '    output logic ' : '    output wire ') + A.outName[g.id]); });
    var L = ['// GateMeld (by Nodexi) Circuit — ' + (sv ? 'SystemVerilog' : 'Verilog'), '// ' + header(sv ? 'systemverilog' : 'verilog', gates, conns), ''];
    L.push(ports.length ? 'module circuit (\n' + ports.join(',\n') + '\n);' : 'module circuit;', '');
    var decl = [];
    A.comb.forEach(function (g) { var n = blockOutputs(g.type, []).length, w = []; for (var k = 0; k < n; k++) w.push('w' + g.id + '_' + k); decl.push((sv ? 'logic ' : 'wire ') + w.join(', ') + ';'); });
    if (decl.length) { L = L.concat(decl, ['']); }
    if (A.ff.length) {
      L.push('// Flip-flop state (power-up value 0, like the simulator)');
      A.ff.forEach(function (g) {
        if (sv) { L.push("logic w" + g.id + "_0 = 1'b0;"); L.push('logic w' + g.id + '_1;'); L.push('assign w' + g.id + '_1 = ~w' + g.id + '_0;'); }
        else { L.push('reg w' + g.id + "_0 = 1'b0;"); L.push('wire w' + g.id + '_1 = ~w' + g.id + '_0;'); }
      });
      L.push('');
    }
    blockStatements(A, 'verilog').forEach(function (s) { L.push('assign ' + s[0] + ' = ' + s[1] + ';'); });
    A.ff.forEach(function (g) {
      var f = ffLogic(g, A, 'verilog'); L.push('', '// ' + g.type + ' #' + g.id);
      if (/^1'b/.test(f.clk)) { L.push('// clock pin is unconnected: this flip-flop never triggers'); return; }
      L.push((sv ? 'always_ff' : 'always') + ' @(' + (f.falling ? 'negedge ' : 'posedge ') + f.clk + ') begin'); f.body.forEach(function (b) { L.push('    ' + b); }); L.push('end');
    });
    if (A.sinks.length) { L.push(''); A.sinks.forEach(function (g) { L.push('assign ' + A.outName[g.id] + ' = ' + rhs(render('verilog', A.pinAst(g.id, 0))) + ';'); }); }
    L.push('', 'endmodule'); return L.join('\n') + '\n';
  }

  function genVHDL(A, gates, conns) {
    var ports = [];
    A.inputs.forEach(function (g) { ports.push('        ' + A.inName[g.id] + ' : in  STD_LOGIC'); });
    A.sinks.forEach(function (g) { ports.push('        ' + A.outName[g.id] + ' : out STD_LOGIC'); });
    var L = ['-- GateMeld (by Nodexi) Circuit — VHDL', '-- ' + header('vhdl', gates, conns), '', 'library IEEE;', 'use IEEE.STD_LOGIC_1164.ALL;', '', 'entity circuit is'];
    if (ports.length) { L.push('    port (', ports.join(';\n'), '    );'); }
    L.push('end circuit;', '', 'architecture Behavioral of circuit is', "    constant LOW  : STD_LOGIC := '0';", "    constant HIGH : STD_LOGIC := '1';");
    A.comb.forEach(function (g) { var n = blockOutputs(g.type, []).length, w = []; for (var k = 0; k < n; k++) w.push('w' + g.id + '_' + k); L.push('    signal ' + w.join(', ') + ' : STD_LOGIC;'); });
    A.ff.forEach(function (g) { L.push('    signal w' + g.id + "_0 : STD_LOGIC := '0';"); L.push('    signal w' + g.id + '_1 : STD_LOGIC;'); });
    L.push('begin');
    blockStatements(A, 'vhdl').forEach(function (s) { L.push('    ' + s[0] + ' <= ' + s[1] + ';'); });
    A.ff.forEach(function (g) {
      var f = ffLogic(g, A, 'vhdl'); L.push('', '    -- ' + g.type + ' #' + g.id, '    w' + g.id + '_1 <= not w' + g.id + '_0;');
      if (f.clk === 'LOW' || f.clk === 'HIGH') { L.push('    -- clock pin is unconnected: this flip-flop never triggers'); return; }
      L.push('    ff_' + g.id + ' : process (' + f.clk + ')', '    begin', '        if ' + (f.falling ? 'falling_edge(' : 'rising_edge(') + f.clk + ') then');
      f.body.forEach(function (b) { L.push('            ' + b); });
      if (!/end if;$/.test(f.body[f.body.length - 1])) { /* D_FF has a single assignment */ }
      L.push('        end if;', '    end process ff_' + g.id + ';');
    });
    if (A.sinks.length) { L.push(''); A.sinks.forEach(function (g) { L.push('    ' + A.outName[g.id] + ' <= ' + rhs(render('vhdl', A.pinAst(g.id, 0))) + ';'); }); }
    L.push('end Behavioral;'); return L.join('\n') + '\n';
  }

  /* generate(lang, gates, connections) -> { ok, code, unsupported:[{id,type,reason}], ports:{inputs:[{id,name}], outputs:[{id,name}]} } */
  function generate(lang, gates, conns) {
    if (!LANG_NAMES[lang]) return { ok: false, code: '', unsupported: [], ports: { inputs: [], outputs: [] }, error: 'unknown language' };
    gates = gates || []; conns = conns || [];
    var empty = { python: '# Empty circuit\n', c: '/* Empty circuit */\n', cpp: '/* Empty circuit */\n', javascript: '// Empty circuit\n', arduino: '/* Empty circuit */\n', verilog: '// Empty circuit\n', systemverilog: '// Empty circuit\n', vhdl: '-- Empty circuit\n' }[lang];
    if (!gates.length) return { ok: true, code: empty, unsupported: [], ports: { inputs: [], outputs: [] } };
    var A = analyse(gates, conns, lang);
    var ports = { inputs: A.inputs.map(function (g) { return { id: g.id, name: A.inName[g.id] }; }), outputs: A.sinks.map(function (g) { return { id: g.id, name: A.outName[g.id] }; }) };
    if (A.unsupported.length) return { ok: false, code: blockedText(lang, A, gates.length), unsupported: A.unsupported, ports: ports };
    var code = lang === 'python' ? genPython(A, gates, conns) : lang === 'c' ? genC(A, gates, conns, false) : lang === 'cpp' ? genC(A, gates, conns, true)
             : lang === 'javascript' ? genJavaScript(A, gates, conns) : lang === 'arduino' ? genArduino(A, gates, conns)
             : lang === 'verilog' ? genVerilog(A, gates, conns, false) : lang === 'systemverilog' ? genVerilog(A, gates, conns, true) : genVHDL(A, gates, conns);
    return { ok: true, code: code, unsupported: [], ports: ports };
  }

  /* generateTestbench(lang, gates, connections) -> { ok, code, filename, unsupported, ports } for verilog | systemverilog | vhdl */
  function generateTestbench(lang, gates, conns) {
    if (lang !== 'verilog' && lang !== 'systemverilog' && lang !== 'vhdl') {
      return { ok: false, code: '', filename: '', unsupported: [], ports: { inputs: [], outputs: [] }, error: 'Testbenches are available for Verilog, SystemVerilog, and VHDL.' };
    }
    var ext = lang === 'verilog' ? 'v' : (lang === 'systemverilog' ? 'sv' : 'vhd');
    var filename = 'circuit_tb.' + ext;
    gates = gates || []; conns = conns || [];
    if (!gates.length) return { ok: false, code: '', filename: filename, unsupported: [], ports: { inputs: [], outputs: [] }, error: 'Empty circuit — add gates before exporting a testbench.' };
    var A = analyse(gates, conns, lang);
    var ports = { inputs: A.inputs.map(function (g) { return { id: g.id, name: A.inName[g.id] }; }), outputs: A.sinks.map(function (g) { return { id: g.id, name: A.outName[g.id] }; }) };
    if (A.unsupported.length) return { ok: false, code: blockedText(lang, A, gates.length), filename: filename, unsupported: A.unsupported, ports: ports };

    var clocks = A.inputs.filter(function (g) { return g.type === 'CLOCK'; });
    var dataIns = A.inputs.filter(function (g) { return g.type !== 'CLOCK'; });
    var allPorts = A.inputs.map(function (g) { return A.inName[g.id]; }).concat(A.sinks.map(function (g) { return A.outName[g.id]; }));

    if (lang === 'vhdl') {
      var vhdlIn = A.inputs.map(function (g) { return '    signal ' + A.inName[g.id] + " : STD_LOGIC := '0';"; });
      var vhdlOut = A.sinks.map(function (g) { return '    signal ' + A.outName[g.id] + ' : STD_LOGIC;'; });
      var pm = allPorts.map(function (p) { return '        ' + p + ' => ' + p; });
      var VL = ['-- GateMeld (by Nodexi) Testbench — VHDL', 'library IEEE;', 'use IEEE.STD_LOGIC_1164.ALL;', 'use IEEE.NUMERIC_STD.ALL;', '', 'entity circuit_tb is', 'end entity circuit_tb;', '', 'architecture sim of circuit_tb is'];
      VL = VL.concat(vhdlIn, vhdlOut, ['begin']);
      if (pm.length) {
        VL.push('    dut : entity work.circuit', '        port map (', pm.join(',\n'), '        );', '');
      } else {
        VL.push('    dut : entity work.circuit;', '');
      }
      VL.push('    stim_proc : process');
      if (!clocks.length && dataIns.length >= 1 && dataIns.length <= 8) {
        VL.push('        variable vec : unsigned(' + (dataIns.length - 1) + ' downto 0);');
      }
      VL.push('    begin');
      if (clocks.length) {
        var clkSig = A.inName[clocks[0].id];
        for (var cyc = 0; cyc < 12; cyc++) {
          dataIns.forEach(function (g, idx) {
            var bit = (cyc >> idx) & 1;
            VL.push('        ' + A.inName[g.id] + " <= '" + bit + "';");
          });
          VL.push('        ' + clkSig + " <= '0'; wait for 5 ns;");
          VL.push('        ' + clkSig + " <= '1'; wait for 5 ns;");
        }
      } else if (dataIns.length >= 1 && dataIns.length <= 8) {
        var totalRows = 1 << dataIns.length;
        VL.push('        for i in 0 to ' + (totalRows - 1) + ' loop');
        VL.push('            vec := to_unsigned(i, ' + dataIns.length + ');');
        dataIns.forEach(function (g, idx) {
          VL.push('            ' + A.inName[g.id] + ' <= vec(' + (dataIns.length - 1 - idx) + ');');
        });
        VL.push('            wait for 10 ns;', '        end loop;');
      } else if (dataIns.length > 8) {
        for (var s = 0; s < Math.min(16, dataIns.length + 2); s++) {
          dataIns.forEach(function (g, idx) {
            var b = s === 0 ? 0 : s === 1 ? 1 : ((idx === (s - 2)) ? 1 : 0);
            VL.push('        ' + A.inName[g.id] + " <= '" + b + "';");
          });
          VL.push('        wait for 10 ns;');
        }
      } else {
        VL.push('        wait for 10 ns;');
      }
      VL.push('        wait;', '    end process stim_proc;', 'end architecture sim;');
      return { ok: true, code: VL.join('\n') + '\n', filename: filename, unsupported: [], ports: ports };
    }

    var sv = (lang === 'systemverilog');
    var regKw = sv ? 'logic' : 'reg';
    var wireKw = sv ? 'logic' : 'wire';
    var L = ['// GateMeld (by Nodexi) Testbench — ' + LANG_NAMES[lang], '`timescale 1ns/1ps', '', 'module circuit_tb;'];
    A.inputs.forEach(function (g) { L.push('  ' + regKw + ' ' + A.inName[g.id] + ';'); });
    A.sinks.forEach(function (g) { L.push('  ' + wireKw + ' ' + A.outName[g.id] + ';'); });
    if (allPorts.length) {
      L.push('', '  circuit dut (');
      L.push(allPorts.map(function (p) { return '    .' + p + '(' + p + ')'; }).join(',\n'));
      L.push('  );');
    } else {
      L.push('', '  circuit dut ();');
    }
    if (clocks.length) {
      var vClk = A.inName[clocks[0].id];
      L.push('', '  always #5 ' + vClk + ' = ~' + vClk + ';');
    }
    var dispFmt = allPorts.map(function (p) { return p + '=%b'; }).join(' ');
    var dispLine = allPorts.length ? ('    $display("' + dispFmt + '", ' + allPorts.join(', ') + ');') : '';
    L.push('', '  initial begin');
    if (!clocks.length && dataIns.length >= 1 && dataIns.length <= 8) {
      L.push('    integer i;');
    }
    L.push('    $dumpfile("circuit.vcd");', '    $dumpvars(0, circuit_tb);');
    if (clocks.length) {
      var vClk2 = A.inName[clocks[0].id];
      L.push('    ' + vClk2 + ' = 0;');
      dataIns.forEach(function (g) { L.push('    ' + A.inName[g.id] + ' = 0;'); });
      L.push('    #2;');
      for (var c2 = 0; c2 < 12; c2++) {
        dataIns.forEach(function (g, idx) { L.push('    ' + A.inName[g.id] + ' = ' + ((c2 >> idx) & 1) + ';'); });
        L.push('    @(posedge ' + vClk2 + '); #1;');
        if (dispLine) L.push(dispLine);
      }
      L.push('    #10 $finish;');
    } else if (dataIns.length >= 1 && dataIns.length <= 8) {
      var nRows = 1 << dataIns.length;
      L.push('    for (i = 0; i < ' + nRows + '; i = i + 1) begin');
      L.push('      {' + dataIns.map(function (g) { return A.inName[g.id]; }).join(', ') + '} = i[' + (dataIns.length - 1) + ':0];');
      L.push('      #10;');
      if (dispLine) L.push('  ' + dispLine);
      L.push('    end');
      L.push('    #10 $finish;');
    } else if (dataIns.length > 8) {
      for (var k = 0; k < Math.min(16, dataIns.length + 2); k++) {
        dataIns.forEach(function (g, idx) {
          var b2 = k === 0 ? 0 : k === 1 ? 1 : ((idx === (k - 2)) ? 1 : 0);
          L.push('    ' + A.inName[g.id] + ' = ' + b2 + ';');
        });
        L.push('    #10;');
        if (dispLine) L.push(dispLine);
      }
      L.push('    #10 $finish;');
    } else {
      L.push('    #10;');
      if (dispLine) L.push(dispLine);
      L.push('    $finish;');
    }
    L.push('  end', '', 'endmodule');
    return { ok: true, code: L.join('\n') + '\n', filename: filename, unsupported: [], ports: ports };
  }
  var API = { generate: generate, generateTestbench: generateTestbench, LANGS: Object.keys(LANG_NAMES), LANG_NAMES: LANG_NAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.NXCodegen = API;
})(typeof window !== 'undefined' ? window : globalThis);
