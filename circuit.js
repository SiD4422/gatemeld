/* circuit.js — validates & normalises circuit data from ANY untrusted source
 * (imported file, ?circuit= share link, saved circuit, K-Map hand-off, pasted JSON).
 * Pure function: nothing is applied to the live app unless sanitize() returns ok.
 * Valid circuits pass through unchanged (same ids, types, positions, labels, values, wires);
 * only unusable parts are dropped and reported in `warnings`. */
(function (root) {
  var LIMITS = { gates: 1500, wires: 6000, coord: 100000, label: 64, id: 1e9 };

  function int(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }
  function num(n, d) { return (typeof n === 'number' && isFinite(n)) ? Math.max(-LIMITS.coord, Math.min(LIMITS.coord, n)) : d; }

  /* returns { ok:true, circuit:{gates,connections,nextId}, warnings:[] } | { ok:false, error } */
  /* extraDefs: optional additional gate type definitions (e.g. from CustomIC.extraDefs()) */
  function sanitize(raw, defs, extraDefs) {
    if (!defs) return { ok: false, error: 'Internal error: gate definitions unavailable.' };
    extraDefs = extraDefs || {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Not a circuit file (expected a JSON object).' };
    if (!Array.isArray(raw.gates)) return { ok: false, error: 'Not a circuit file (missing "gates" list).' };
    var rawConns = raw.connections === undefined ? [] : raw.connections;
    if (!Array.isArray(rawConns)) return { ok: false, error: 'Not a circuit file ("connections" must be a list).' };
    if (raw.gates.length > LIMITS.gates) return { ok: false, error: 'Circuit too large (more than ' + LIMITS.gates + ' components).' };
    if (rawConns.length > LIMITS.wires) return { ok: false, error: 'Circuit too large (more than ' + LIMITS.wires + ' wires).' };

    var warnings = [], gates = [], byId = Object.create(null), dropped = { gate: 0, wire: 0 };
    raw.gates.forEach(function (g) {
      if (!g || typeof g !== 'object' || Array.isArray(g)) { dropped.gate++; return; }
      if (!int(g.id) || g.id < 1 || g.id > LIMITS.id) { dropped.gate++; return; }
      if (typeof g.type !== 'string' || (!Object.prototype.hasOwnProperty.call(defs, g.type) && !Object.prototype.hasOwnProperty.call(extraDefs, g.type))) { dropped.gate++; return; }
      if (byId[g.id]) { dropped.gate++; return; }
      var label = typeof g.label === 'string' ? g.label.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, LIMITS.label) : '';
      var clean = { id: g.id, type: g.type, x: num(g.x, 0), y: num(g.y, 0), label: label,
                    value: (g.type === 'INPUT' && g.value) ? 1 : 0, clockVal: 0, q: 0, nq: 1, prevClk: 0 };
            if (g.type === 'T_FF' && g.fallingEdge === true) clean.fallingEdge = true;   /* the only optional per-gate setting the engine reads (negative-edge toggle) */
      byId[g.id] = clean; gates.push(clean);
    });
    if (dropped.gate) warnings.push(dropped.gate + ' invalid component(s) were skipped.');
    if (raw.gates.length && !gates.length) return { ok: false, error: 'No valid components found in this file.' };

    var conns = [], seenPin = Object.create(null);
    rawConns.forEach(function (c) {
      if (!c || typeof c !== 'object') { dropped.wire++; return; }
      var fp = c.fromPin === undefined ? 0 : c.fromPin, tp = c.toPin === undefined ? 0 : c.toPin;
      var a = byId[c.fromId], b = byId[c.toId];
      if (!a || !b || !int(fp) || !int(tp)) { dropped.wire++; return; }
      if (fp < 0 || fp >= ((defs[a.type] || extraDefs[a.type]).outputs || 0) || tp < 0 || tp >= ((defs[b.type] || extraDefs[b.type]).inputs || 0)) { dropped.wire++; return; }
      var key = b.id + ':' + tp; if (seenPin[key]) { dropped.wire++; return; }   /* one wire per input pin */
      seenPin[key] = 1; conns.push({ fromId: a.id, fromPin: fp, toId: b.id, toPin: tp });
    });
    if (dropped.wire) warnings.push(dropped.wire + ' invalid wire(s) were skipped.');

    var maxId = gates.reduce(function (m, g) { return Math.max(m, g.id); }, 0);
    var nextId = (int(raw.nextId) && raw.nextId > maxId && raw.nextId < LIMITS.id) ? raw.nextId : maxId + 1;
    return { ok: true, circuit: { gates: gates, connections: conns, nextId: nextId }, warnings: warnings };
  }
  var API = { sanitize: sanitize, LIMITS: LIMITS };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.NXCircuit = API;
})(typeof window !== 'undefined' ? window : globalThis);
