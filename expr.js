/* expr.js — derive a Boolean expression for each output directly from the wiring.
 * Pure functions (no DOM): used by ui.js in the browser and by tests/expr.test.js in Node.
 * Nothing is simplified or invented: every node corresponds to a real gate in the circuit. */
(function (root) {
  var SUPPORTED = { AND:'and', AND3:'and', AND4:'and', OR:'or', OR3:'or', OR4:'or', XOR:'xor', NOT:'not', BUFFER:'buf',
                    NAND:'nand', NAND3:'nand', NOR:'nor', NOR3:'nor', XNOR:'xnor' };
  var MAX_NODES = 400;
  var PREC = { or:1, xor:2, and:3, not:4, atom:5 };

  function nameMap(gates) {
    var used = {}, map = {};
    gates.filter(function (g) { return g.type === 'INPUT' || g.type === 'CLOCK'; })
      .sort(function (a, b) { return a.id - b.id; })
      .forEach(function (g) {
        var base = g.type === 'CLOCK' ? 'CLK' : String(g.label || '').trim().replace(/\s+/g, '_') || ('In' + g.id);
        var n = base; if (used[n]) n = base + '_' + g.id;
        used[n] = 1; map[g.id] = n;
      });
    return map;
  }
  function sinkName(g) { return String(g.label || '').trim() || ('Out' + g.id); }

  function flatten(op, args) {
    var out = [];
    args.forEach(function (a) { if (a.t === op) out = out.concat(a.args); else out.push(a); });
    return { t: op, args: out };
  }

  /* returns {ok:true, ast} | {ok:false, reason} */
  function build(gates, conns, sinkId) {
    var byId = {}; gates.forEach(function (g) { byId[g.id] = g; });
    var names = nameMap(gates), count = 0, stack = {};
    function src(gid, pin) {
      var c = conns.find(function (c) { return c.toId === gid && (c.toPin || 0) === pin; });
      return c ? node(c.fromId) : { t: 'const', v: 0 };
    }
    function node(id) {
      var g = byId[id]; if (!g) return { t: 'const', v: 0 };
      if (++count > MAX_NODES) throw { reason: 'Expression is too large to display.' };
      if (g.type === 'INPUT' || g.type === 'CLOCK') return { t: 'var', name: names[g.id] };
      var kind = SUPPORTED[g.type];
      if (!kind) throw { reason: 'Contains a ' + g.type.replace('_', '-') + ' block (sequential or multi-output) — no single expression.' };
      if (stack[id]) throw { reason: 'The circuit has a feedback loop — no combinational expression.' };
      stack[id] = 1;
      var D = (typeof GATE_DEFS !== 'undefined') ? GATE_DEFS : root.GATE_DEFS;
      var n = (D && D[g.type] ? D[g.type].inputs : 2), args = [];
      for (var i = 0; i < n; i++) args.push(src(g.id, i));
      delete stack[id];
      switch (kind) {
        case 'buf':  return args[0];
        case 'not':  return { t: 'not', a: args[0] };
        case 'and': case 'or': case 'xor': return flatten(kind, args);
        case 'nand': return { t: 'not', a: flatten('and', args) };
        case 'nor':  return { t: 'not', a: flatten('or', args) };
        case 'xnor': return { t: 'not', a: flatten('xor', args) };
      }
    }
    try {
      var sink = byId[sinkId];
      return { ok: true, ast: src(sink.id, 0), name: sinkName(sink) };
    } catch (e) {
      if (e && e.reason) return { ok: false, reason: e.reason, name: sinkName(byId[sinkId]) };
      throw e;
    }
  }

  function prec(n) { return n.t === 'var' || n.t === 'const' ? PREC.atom : PREC[n.t]; }
  function str(n, parent) {
    var s;
    switch (n.t) {
      case 'var': return n.name;
      case 'const': return String(n.v);
      case 'not': s = 'NOT ' + str(n.a, PREC.not); break;
      default: s = n.args.map(function (a) { return str(a, PREC[n.t] + 1); }).join(' ' + n.t.toUpperCase() + ' ');
    }
    return (parent !== undefined && prec(n) < parent) ? '(' + s + ')' : s;
  }
  function evalAst(n, env) {
    switch (n.t) {
      case 'var': return env[n.name] ? 1 : 0;
      case 'const': return n.v;
      case 'not': return evalAst(n.a, env) ? 0 : 1;
      case 'and': return n.args.every(function (a) { return evalAst(a, env); }) ? 1 : 0;
      case 'or':  return n.args.some(function (a) { return evalAst(a, env); }) ? 1 : 0;
      case 'xor': return n.args.reduce(function (acc, a) { return acc ^ evalAst(a, env); }, 0);
    }
  }
  function vars(n, acc) {
    acc = acc || {};
    if (n.t === 'var') acc[n.name] = 1; else if (n.t === 'not') vars(n.a, acc); else if (n.args) n.args.forEach(function (a) { vars(a, acc); });
    return acc;
  }
  /* all sink gates (OUTPUT / LED) with their expressions */
  function all(gates, conns) {
    return gates.filter(function (g) { return g.type === 'OUTPUT' || g.type === 'LED'; })
      .sort(function (a, b) { return a.id - b.id; })
      .map(function (g) { var r = build(gates, conns, g.id); r.id = g.id; if (r.ok) r.text = str(r.ast); return r; });
  }
  var API = { build: build, toString: function (n) { return str(n); }, evalAst: evalAst, vars: vars, all: all, nameMap: nameMap };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.NXExpr = API;
})(typeof window !== 'undefined' ? window : globalThis);
