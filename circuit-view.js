/* circuit-view.js — a small READ-ONLY but INTERACTIVE circuit viewer. It reuses the editor's own drawing code (canvas.js) and the real
 * simulation engine (gates.js): you can flip the inputs and pulse the clock, but nothing can be moved, wired or edited.
 *   var v = NXCircuitView.mount(canvasElement, circuitJson);   v.toggle(inputId);  v.pulse();  v.inputs();  v.destroy(); */
(function (root) {
  'use strict';
  function mount(canvas, raw) {
    var san = NXCircuit.sanitize(raw, GATE_DEFS);
    if (!san.ok) throw new Error(san.error);
    var gates = san.circuit.gates, conns = san.circuit.connections, vals = {}, ctx = canvas.getContext('2d'), scale = 1, ox = 0, oy = 0, dead = false;
    function sim() { vals = simulateCircuit(gates, conns) || {}; }
    function bounds() {
      var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      gates.forEach(function (g) { var d = GATE_DEFS[g.type]; x0 = Math.min(x0, g.x); y0 = Math.min(y0, g.y); x1 = Math.max(x1, g.x + d.w); y1 = Math.max(y1, g.y + d.h); });
      return gates.length ? { x0: x0, y0: y0, w: x1 - x0, h: y1 - y0 } : { x0: 0, y0: 0, w: 100, h: 60 };
    }
    function layout() {
      var dpr = Math.max(1, Math.min(3, root.devicePixelRatio || 1)), w = canvas.clientWidth || 600, h = canvas.clientHeight || 300;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var b = bounds(), pad = 28; scale = Math.min((w - 2 * pad) / b.w, (h - 2 * pad) / b.h, 1.6); ox = (w - b.w * scale) / 2 - b.x0 * scale; oy = (h - b.h * scale) / 2 - b.y0 * scale; draw(w, h);
    }
    function draw(w, h) {
      var P = NX.palette(); ctx.fillStyle = P.bg; ctx.fillRect(0, 0, w, h); ctx.save(); ctx.translate(ox, oy); ctx.scale(scale, scale);
      var byId = {}; gates.forEach(function (g) { byId[g.id] = g; });
      conns.forEach(function (c) { var f = byId[c.fromId], t = byId[c.toId]; if (!f || !t) return; var fp = getOutputPins(f)[c.fromPin || 0], tp = getInputPins(t)[c.toPin || 0]; if (!fp || !tp) return; var fv = vals[f.id] && vals[f.id][c.fromPin || 0]; drawWire(ctx, fp.x, fp.y, tp.x, tp.y, fv === undefined ? 0 : fv); });
      gates.forEach(function (g) { drawGate(ctx, g, vals, null); }); ctx.restore();
    }
    function redraw() { if (!dead) draw(canvas.clientWidth || 600, canvas.clientHeight || 300); }
    function hit(ev) {
      var r = canvas.getBoundingClientRect(), x = (ev.clientX - r.left - ox) / scale, y = (ev.clientY - r.top - oy) / scale;
      for (var i = gates.length - 1; i >= 0; i--) { var g = gates[i], d = GATE_DEFS[g.type]; if (g.type === 'INPUT' && x >= g.x && x <= g.x + d.w && y >= g.y && y <= g.y + d.h) return g; }
      return null;
    }
    function toggle(id) { var g = gates.filter(function (x) { return x.id === id && x.type === 'INPUT'; })[0]; if (!g) return false; g.value = g.value ? 0 : 1; sim(); redraw(); return true; }
    function onClick(ev) { var g = hit(ev); if (g) toggle(g.id); }
    function onTheme() { redraw(); }
    canvas.addEventListener('click', onClick); root.addEventListener('nx-theme', onTheme); root.addEventListener('resize', layout);
    sim(); layout();
    return {
      toggle: toggle,
      pulse: function () { var c = gates.filter(function (g) { return g.type === 'CLOCK'; }); if (!c.length) return false; c.forEach(function (g) { g.clockVal = 1; }); sim(); c.forEach(function (g) { g.clockVal = 0; }); sim(); redraw(); return true; },
      inputs: function () { return gates.filter(function (g) { return g.type === 'INPUT'; }).map(function (g) { return { id: g.id, label: g.label || ('In' + g.id), value: g.value ? 1 : 0 }; }); },
      outputs: function () { return gates.filter(function (g) { return g.type === 'OUTPUT' || g.type === 'LED'; }).map(function (g) { return { label: g.label || ('Out' + g.id), value: vals['in_' + g.id] ? 1 : 0 }; }); },
      hasClock: function () { return gates.some(function (g) { return g.type === 'CLOCK'; }); },
      relayout: layout,
      destroy: function () { dead = true; canvas.removeEventListener('click', onClick); root.removeEventListener('nx-theme', onTheme); root.removeEventListener('resize', layout); }
    };
  }
  root.NXCircuitView = { mount: mount };
})(typeof window !== 'undefined' ? window : globalThis);
