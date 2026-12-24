/* checker.js — verifies a student's circuit against a challenge, using the real simulation engine (gates.js).
 *
 *   verifyCircuit(studentGates, studentConnections, challenge [, opts])
 *     -> { passed, totalCases, passedCases, failingCase, gateCount, ... }
 *
 * Pure function: it never touches the DOM or the caller's arrays (it works on a deep copy), so the SAME file runs
 * in the browser (instant feedback) and inside the server function that records official results.
 * The engine is injected (opts.simulate) or taken from the global `simulateCircuit` that gates.js defines.
 *
 * Challenge kinds
 *   combinational : challenge.truthTable = [ { in:[0,1,…], out:[1,0,…] }, … ]  (aligned with challenge.inputs / challenge.outputs)
 *   sequential    : challenge.sequence  = [ { set:{X:1}, pre:{…}, post:{…}, low:{…} }, … ]
 *                   per step: apply `set` -> settle -> check `pre` -> clock rises -> settle -> check `post` -> clock falls -> settle -> check `low`
 *   waveform      : challenge.waveform  = { output, cycles, period, high, warmup }  -> the SHAPE of one output (period and duty), not a fixed phase
 * Constraints (all optional): gateLimit, allowedTypes, maxDepth.   gateCount = number of components that are not Input / Clock / Output / LED. */
(function (root) {
  'use strict';
  var IO = { INPUT: 1, CLOCK: 1, OUTPUT: 1, LED: 1 }, FF = { SR_FF: 1, D_FF: 1, JK_FF: 1, T_FF: 1 };
  var LIMITS = { maxComponents: 200, maxRows: 512, maxSteps: 400, maxFailures: 5 };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function label(g) { return String(g.label == null ? '' : g.label).trim(); }
  function bit(v) { return v ? 1 : 0; }

  /* longest chain of non-I/O gates between a source and an output; Infinity when there is a feedback loop.
     Flip-flop outputs start a new combinational stage, so feedback THROUGH a flip-flop is not a loop. */
  function depthOf(gates, conns) {
    var byId = {}, into = {}, memo = {}, busy = {};
    gates.forEach(function (g) { byId[g.id] = g; });
    conns.forEach(function (c) { (into[c.toId] = into[c.toId] || []).push(c.fromId); });
    function d(id) {
      var g = byId[id]; if (!g) return 0;
      if (g.type === 'INPUT' || g.type === 'CLOCK' || FF[g.type]) return 0;
      if (memo[id] !== undefined) return memo[id];
      if (busy[id]) return Infinity; busy[id] = 1;
      var m = 0; (into[id] || []).forEach(function (s) { m = Math.max(m, d(s)); });
      busy[id] = 0; return (memo[id] = m + (IO[g.type] ? 0 : 1));
    }
    var best = 0; gates.forEach(function (g) { if (g.type === 'OUTPUT' || g.type === 'LED') best = Math.max(best, d(g.id)); });
    return best;
  }

  function verifyCircuit(studentGates, studentConnections, challenge, opts) {
    opts = opts || {};
    var lim = Object.assign({}, LIMITS, opts.limits || {});
    var res = { passed: false, totalCases: 0, passedCases: 0, failingCase: null, gateCount: 0, wireCount: 0, depth: null, error: null, failures: [], results: [] };
    function stop(code, message, extra) { res.passed = false; res.error = Object.assign({ code: code, message: message }, extra || {}); return res; }

    if (!challenge || typeof challenge !== 'object' || !Array.isArray(challenge.inputs) || !Array.isArray(challenge.outputs)) return stop('bad_challenge', 'This challenge is not defined correctly.');
    if (!Array.isArray(studentGates) || !Array.isArray(studentConnections)) return stop('bad_circuit', 'There is no circuit to check.');
    var sim = opts.simulate || (typeof simulateCircuit === 'function' ? simulateCircuit : root.simulateCircuit);
    if (typeof sim !== 'function') return stop('no_engine', 'The simulation engine is not available.');

    var gates = clone(studentGates), conns = clone(studentConnections);
    res.wireCount = conns.length;
    var comps = gates.filter(function (g) { return !IO[g.type]; });
    res.gateCount = comps.length;
    if (comps.length > lim.maxComponents) return stop('too_large', 'This circuit is too large to check (more than ' + lim.maxComponents + ' components).');

    /* constraints first: a design that breaks the rules is rejected without being simulated */
    if (challenge.gateLimit && res.gateCount > challenge.gateLimit)
      return stop('gate_limit', 'Too many gates: you used ' + res.gateCount + ', the limit is ' + challenge.gateLimit + '.', { used: res.gateCount, limit: challenge.gateLimit });
    if (Array.isArray(challenge.allowedTypes)) {
      var bad = comps.filter(function (g) { return challenge.allowedTypes.indexOf(g.type) === -1; }).map(function (g) { return g.type; });
      if (bad.length) { var u = bad.filter(function (t, i) { return bad.indexOf(t) === i; }); return stop('disallowed_gate', 'This challenge does not allow: ' + u.join(', ') + '. Allowed: ' + challenge.allowedTypes.join(', ') + '.', { types: u }); }
    }

    /* find the labelled pins */
    var wave = challenge.waveform && typeof challenge.waveform === 'object' ? challenge.waveform : null;
    var seq = Array.isArray(challenge.sequence) || !!wave;
    function find(types, lab) { return gates.filter(function (g) { return types.indexOf(g.type) !== -1 && label(g) === lab; }); }
    var inG = {}, outG = {}, i;
    for (i = 0; i < challenge.inputs.length; i++) { var a = find(['INPUT'], challenge.inputs[i]); if (a.length !== 1) return stop(a.length ? 'duplicate_label' : 'missing_io', (a.length ? 'There is more than one input labelled "' : 'Missing input "') + challenge.inputs[i] + '". Keep the Input gates from the starter circuit.', { label: challenge.inputs[i] }); inG[challenge.inputs[i]] = a[0]; }
    for (i = 0; i < challenge.outputs.length; i++) { var o = find(['OUTPUT', 'LED'], challenge.outputs[i]); if (o.length !== 1) return stop(o.length ? 'duplicate_label' : 'missing_io', (o.length ? 'There is more than one output labelled "' : 'Missing output "') + challenge.outputs[i] + '". Keep the Output gates from the starter circuit.', { label: challenge.outputs[i] }); outG[challenge.outputs[i]] = o[0]; }
    var clocks = gates.filter(function (g) { return g.type === 'CLOCK'; });
    if (seq && clocks.length !== 1) return stop('clock', clocks.length ? 'Use exactly one Clock gate.' : 'This challenge needs the Clock gate from the starter circuit.');
    if (!seq && clocks.length) return stop('clock', 'This challenge is combinational: remove the Clock gate.');
    var clk = clocks[0];

    /* wire sanity: every wire must join two components that exist (the app guarantees it; a hand-made submission may not) */
    var ids = {}; gates.forEach(function (g) { ids[g.id] = 1; });
    for (i = 0; i < conns.length; i++) if (!ids[conns[i].fromId] || !ids[conns[i].toId]) return stop('bad_circuit', 'The circuit has a wire that is not connected to anything.');

    var dep = depthOf(gates, conns); res.depth = dep;
    if (dep === Infinity) return stop('loop', 'The circuit contains a feedback loop through gates; this challenge needs a feed-forward (or flip-flop based) design.');
    if (challenge.maxDepth && dep > challenge.maxDepth) return stop('depth_limit', 'The logic is too deep: ' + dep + ' gates in a row, the limit is ' + challenge.maxDepth + '.', { depth: dep, limit: challenge.maxDepth });

    function readOut(v) { var r = {}; challenge.outputs.forEach(function (l) { r[l] = bit(v['in_' + outG[l].id]); }); return r; }
    function apply(map) { Object.keys(map || {}).forEach(function (l) { if (inG[l]) inG[l].value = bit(map[l]); }); }
    function run() { try { return sim(gates, conns) || {}; } catch (e) { return null; } }
    function record(pass, info) {
      res.totalCases++; if (pass) res.passedCases++;
      if (res.results.length < lim.maxRows) res.results.push(Object.assign({ pass: pass }, info));
      if (!pass) { if (!res.failingCase) res.failingCase = info; if (res.failures.length < lim.maxFailures) res.failures.push(info); }
    }
    function diff(expected, actual) { return Object.keys(expected || {}).some(function (l) { return bit(expected[l]) !== actual[l]; }); }
    var SIMERR = 'The simulator could not evaluate this circuit.';

    if (wave) {
      /* waveform property: clock the circuit and look at the SHAPE of one output (half-cycle samples), not at a fixed power-up phase */
      var cyc = Math.min(+wave.cycles || 24, lim.maxSteps), per = +wave.period, hi = +wave.high, warm = +wave.warmup || 2, ol = wave.output;
      if (!outG[ol] || !(per > 1) || !(hi > 0) || cyc < warm + 2 * per) return stop('bad_challenge', 'This challenge has no valid waveform test.');
      clk.clockVal = 0; apply(challenge.initial || {}); if (!run()) return stop('simulation_error', SIMERR);
      var h = [];
      for (i = 0; i < cyc; i++) {
        clk.clockVal = 1; var w1 = run(); clk.clockVal = 0; var w2 = run();
        if (!w1 || !w2) return stop('simulation_error', SIMERR);
        h.push(bit(w1['in_' + outG[ol].id])); h.push(bit(w2['in_' + outG[ol].id]));
      }
      var shape = h.slice(warm * 2).join(''), periodic = true, k;
      for (k = 0; k + per < shape.length; k++) if (shape[k] !== shape[k + per]) { periodic = false; break; }
      var one = shape.slice(0, per), ones = (one.match(/1/g) || []).length, run1 = (one + one).match(/1+/g) || [], longest = run1.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
      var seen = 'Output ' + ol + ' (each digit = half a clock cycle): ' + shape.slice(0, 4 * per).replace(/(.{3})/g, '$1 ').trim();
      record(periodic, { index: 0, inputs: {}, expected: { rule: 'the pattern repeats every ' + per + ' half-cycles' }, actual: { seen: seen } });
      record(ones === hi && longest === hi, { index: 1, inputs: {}, expected: { rule: 'high for exactly ' + hi + ' of every ' + per + ' half-cycles, in one unbroken stretch' }, actual: { seen: seen } });
    } else if (!seq) {
      var rows = challenge.truthTable;
      if (!Array.isArray(rows) || !rows.length) return stop('bad_challenge', 'This challenge has no test cases.');
      if (rows.length > lim.maxRows) return stop('bad_challenge', 'Too many test cases.');
      for (i = 0; i < rows.length; i++) {
        var ins = {}, exp = {};
        challenge.inputs.forEach(function (l, k) { ins[l] = bit(rows[i].in[k]); });
        challenge.outputs.forEach(function (l, k) { exp[l] = bit(rows[i].out[k]); });
        apply(ins); var v = run(); if (!v) return stop('simulation_error', SIMERR);
        var act = readOut(v); record(!diff(exp, act), { index: i, inputs: ins, expected: exp, actual: act });
      }
    } else {
      var steps = challenge.sequence;
      if (!steps.length || steps.length > lim.maxSteps) return stop('bad_challenge', 'This challenge has no valid test sequence.');
      clk.clockVal = 0; apply(challenge.initial || {}); if (!run()) return stop('simulation_error', SIMERR);
      for (i = 0; i < steps.length; i++) {
        var st = steps[i], phaseFail = null;
        apply(st.set); var a1 = run(); if (!a1) return stop('simulation_error', SIMERR);
        var act1 = readOut(a1);
        if (st.pre && diff(st.pre, act1)) phaseFail = { phase: 'before the clock edge', expected: st.pre, actual: act1 };
        clk.clockVal = 1; var a2 = run(); if (!a2) return stop('simulation_error', SIMERR);
        var act2 = readOut(a2);
        if (!phaseFail && st.post && diff(st.post, act2)) phaseFail = { phase: 'after the rising clock edge', expected: st.post, actual: act2 };
        clk.clockVal = 0; var a3 = run(); if (!a3) return stop('simulation_error', SIMERR);
        var act3 = readOut(a3);
        if (!phaseFail && st.low && diff(st.low, act3)) phaseFail = { phase: 'after the falling clock edge', expected: st.low, actual: act3 };
        record(!phaseFail, Object.assign({ index: i, step: i + 1, inputs: Object.assign({}, st.set) }, phaseFail || { expected: st.post || st.pre || st.low, actual: st.post ? act2 : (st.pre ? act1 : act3) }));
      }
    }
    res.passed = res.totalCases > 0 && res.passedCases === res.totalCases;
    return res;
  }

  var API = { verifyCircuit: verifyCircuit, depthOf: depthOf, LIMITS: LIMITS };
  if (typeof window !== 'undefined') window.verifyCircuit = verifyCircuit;   /* also available as a plain global in the browser */
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.NXChecker = API;
})(typeof window !== 'undefined' ? window : globalThis);
