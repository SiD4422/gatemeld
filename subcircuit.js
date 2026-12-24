/* subcircuit.js — Custom IC Packaging, Multi-Bit Buses, and runtime gate-type extensions.
 * Loads AFTER gates.js (reads GATE_DEFS) and BEFORE canvas.js / app.js.
 * Never modifies gates.js — all extensions are written into GATE_DEFS at runtime.
 *
 * Exposes:
 *   window.CustomIC   — Custom IC store, packaging, drawing, evaluation
 *   window.NXBus      — Multi-bit bus gate types (BUS4/8/16, SPLIT4/8/16)
 */

(function (root) {
  'use strict';

  /* ─────────────────────────────────────────────────────────────────
   * 1.  UTILITY HELPERS
   * ─────────────────────────────────────────────────────────────── */
  function cloneDeep(o) { return JSON.parse(JSON.stringify(o)); }

  function escHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ─────────────────────────────────────────────────────────────────
   * 2.  CUSTOM IC — PIN GEOMETRY HELPERS
   *     (mirror the logic of getInputPins / getOutputPins in gates.js
   *      for CIC_ gate types which have variable pin counts stored in
   *      their GATE_DEFS entry as _inLabels / _outLabels arrays)
   * ─────────────────────────────────────────────────────────────── */
  var CIC_PREFIX = 'CIC_';
  var BUS_TYPES  = ['BUS4','BUS8','BUS16','SPLIT4','SPLIT8','SPLIT16'];

  /* Compute {x,y,idx} arrays for a CIC_ gate on the canvas */
  function cicInputPins(g) {
    var def = GATE_DEFS[g.type];
    var n = def.inputs;
    var pins = [];
    for (var i = 0; i < n; i++) {
      pins.push({ x: g.x, y: g.y + def.h * (i + 1) / (n + 1), idx: i });
    }
    return pins;
  }

  function cicOutputPins(g) {
    var def = GATE_DEFS[g.type];
    var n = def.outputs;
    var pins = [];
    for (var i = 0; i < n; i++) {
      pins.push({ x: g.x + def.w, y: g.y + def.h * (i + 1) / (n + 1), idx: i });
    }
    return pins;
  }

  /* ─────────────────────────────────────────────────────────────────
   * 3.  CUSTOM IC — CANVAS DRAWING
   * ─────────────────────────────────────────────────────────────── */
  function drawCustomIC(ctx, g, sigVals, isSel) {
    var def = GATE_DEFS[g.type];
    var x = g.x, y = g.y, w = def.w, h = def.h;

    /* Background box */
    ctx.save();
    ctx.beginPath();
    /* rounded rect helper inline (rr may not be loaded yet at definition time) */
    var r = 6;
    ctx.moveTo(x+r,y); ctx.lineTo(x+w-r,y); ctx.arcTo(x+w,y,x+w,y+r,r);
    ctx.lineTo(x+w,y+h-r); ctx.arcTo(x+w,y+h,x+w-r,y+h,r);
    ctx.lineTo(x+r,y+h); ctx.arcTo(x,y+h,x,y+h-r,r);
    ctx.lineTo(x,y+r); ctx.arcTo(x,y,x+r,y,r);
    ctx.closePath();

    /* Use a purple-tinted "custom" colour scheme */
    var fillCol  = 'rgba(109,40,217,0.07)';
    var strkCol  = isSel ? '#2563eb' : '#6d28d9';
    ctx.fillStyle = fillCol; ctx.fill();
    ctx.strokeStyle = strkCol; ctx.lineWidth = isSel ? 2 : 1.5; ctx.stroke();

    /* Vertical divider */
    var divX = x + w * 0.36;
    ctx.beginPath(); ctx.moveTo(divX, y+6); ctx.lineTo(divX, y+h-6);
    ctx.strokeStyle = 'rgba(109,40,217,0.25)'; ctx.lineWidth = 1; ctx.stroke();

    /* IC name label at top */
    ctx.font = 'bold 9px "JetBrains Mono",monospace';
    ctx.fillStyle = '#6d28d9'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((def._icName || g.type).slice(0, 12), x + w/2, y + 10);

    /* ⬡ glyph */
    ctx.font = '10px sans-serif';
    ctx.fillText('\u29e1', x + w/2, y + 22);

    /* Input pins + labels */
    var inPins = cicInputPins(g);
    var inLabels = def._inLabels || [];
    var outVals = sigVals[g.id] || [];
    ctx.font = '500 8px "JetBrains Mono",monospace';
    inPins.forEach(function (p, i) {
      var lbl = inLabels[i] || ('I'+i);
      var conn = window._conns && window._conns.find(function (c) { return c.toId === g.id && c.toPin === i; });
      var pv = conn ? ((sigVals[conn.fromId] || [])[conn.fromPin || 0] || 0) : 0;
      ctx.strokeStyle = '#6d28d9'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, p.y); ctx.lineTo(x+5, p.y); ctx.stroke();
      ctx.fillStyle = '#475569'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(lbl.slice(0,6), x+7, p.y);
      /* pin circle */
      ctx.beginPath(); ctx.arc(p.x, p.y, pv === 1 ? 5 : 4.5, 0, Math.PI*2);
      ctx.fillStyle = pv === 1 ? '#2563eb' : '#ffffff'; ctx.fill();
      ctx.strokeStyle = pv === 1 ? '#2563eb' : '#94a3b8'; ctx.lineWidth = 1.6; ctx.stroke();
    });

    /* Output pins + labels */
    var outPins = cicOutputPins(g);
    var outLabels = def._outLabels || [];
    outPins.forEach(function (p, i) {
      var lbl = outLabels[i] || ('O'+i);
      var ov = outVals[i] || 0;
      ctx.strokeStyle = ov ? '#2563eb' : '#64748b'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x-5, p.y); ctx.stroke();
      ctx.fillStyle = ov ? '#2563eb' : '#475569';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(lbl.slice(0,6), p.x-7, p.y);
      ctx.beginPath(); ctx.arc(p.x, p.y, ov === 1 ? 5 : 4.5, 0, Math.PI*2);
      ctx.fillStyle = ov === 1 ? '#2563eb' : '#ffffff'; ctx.fill();
      ctx.strokeStyle = ov === 1 ? '#2563eb' : '#94a3b8'; ctx.lineWidth = 1.6; ctx.stroke();
    });

    ctx.restore();
  }

  /* ─────────────────────────────────────────────────────────────────
   * 4.  CUSTOM IC — SIMULATION (evaluate a CIC gate)
   *     Runs the internal sub-circuit, mapping external signals
   *     through synthetic INPUT/OUTPUT gates.
   * ─────────────────────────────────────────────────────────────── */
  function evaluateCIC(gateObj, inputSignals) {
    /* inputSignals: array of 0/1 values, one per input pin */
    var def = GATE_DEFS[gateObj.type];
    if (!def || !def._subCircuit) return new Array(def ? def.outputs : 1).fill(0);

    var sub = def._subCircuit;  /* {gates:[], connections:[], inputGateIds:[], outputGateIds:[]} */

    /* Clone the internal gates to avoid mutating the stored definition */
    var subGates = cloneDeep(sub.gates);
    var subConns = sub.connections;

    /* Inject external input values into the internal INPUT gates */
    sub.inputGateIds.forEach(function (id, i) {
      var ig = subGates.find(function (g) { return g.id === id; });
      if (ig) ig.value = inputSignals[i] || 0;
    });

    /* Run the locked engine on the cloned sub-circuit */
    var subSig = simulateCircuit(subGates, subConns);

    /* Collect output values from the internal OUTPUT gates */
    var result = [];
    sub.outputGateIds.forEach(function (id) {
      result.push(subSig['in_' + id] || 0);
    });
    return result;
  }

  /* ─────────────────────────────────────────────────────────────────
   * 5.  CUSTOM IC — PACKAGING
   *     Takes a set of selected gate ids, the full gate/connection
   *     lists, and a user-supplied name.  Returns:
   *     { def, newGate, gates (remaining), connections (remaining) }
   *     Returns null on error (sets .error message).
   * ─────────────────────────────────────────────────────────────── */
  function packageIC(selectedIds, allGates, allConns, name, nextId) {
    var ioTypes = { INPUT: 1, OUTPUT: 1, LED: 1, CLOCK: 1 };
    var byGateId = {};
    allGates.forEach(function (g) { byGateId[g.id] = g; });

    /* Keep logic/FF/MSI/IC/bus blocks inside the IC; leave canvas I/O pins outside */
    var rawSet = new Set(selectedIds);
    var selGates = allGates.filter(function (g) { return rawSet.has(g.id) && !ioTypes[g.type]; });
    var selSet = new Set(selGates.map(function (g) { return g.id; }));
    var outerGates = allGates.filter(function (g) { return !selSet.has(g.id); });

    if (selGates.length < 1) {
      return { error: 'Select at least one logic gate to package (Input, Output and Clock pins stay outside as IC connections).' };
    }

    /* Classify connections:
     *   internal  — both endpoints inside selection
     *   entering  — fromId outside, toId inside  → becomes an IC input pin
     *   leaving   — fromId inside, toId outside  → becomes an IC output pin
     */
    var internal = [], entering = [], leaving = [];
    allConns.forEach(function (c) {
      var fromIn = selSet.has(c.fromId), toIn = selSet.has(c.toId);
      if (fromIn && toIn) internal.push(c);
      else if (!fromIn && toIn) entering.push(c);
      else if (fromIn && !toIn) leaving.push(c);
    });

    var subNextId = allGates.reduce(function (m, g) { return Math.max(m, g.id); }, 0) + 1000;

    /* Clone selected gates for sub-circuit */
    var subGates = cloneDeep(selGates).map(function (g) {
      g.clockVal = 0; g.q = 0; g.nq = 1; g.prevClk = 0;
      return g;
    });
    var subConns = cloneDeep(internal);

    function cleanPinLabel(raw, fallback, usedMap) {
      var s = String(raw || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 6);
      if (!s) s = fallback;
      var base = s, k = 2;
      while (usedMap[s]) { s = (base.slice(0, 4) + k).slice(0, 6); k++; }
      usedMap[s] = true;
      return s;
    }

    /* Create synthetic INPUT gates keyed by canonical outer source (fromId:fromPin).
     * Shared fan-out wires (e.g. Input A -> XOR.0 and A -> AND.0) share ONE IC pin. */
    var inputGateIds = [];
    var inLabels = [];
    var usedInLabels = {};
    var externalInputConns = [];
    var boundaryInputs = {};  /* "fromId:fromPin" -> { icPinIdx, synInputId, label } */

    entering.forEach(function (c) {
      var fp = c.fromPin || 0;
      var key = c.fromId + ':' + fp;
      var bi = boundaryInputs[key];
      if (!bi) {
        var synId = subNextId++;
        var fg = byGateId[c.fromId];
        var hint = fg ? (fg.label || (fg.type === 'CLOCK' ? 'CLK' : '')) : '';
        var label = cleanPinLabel(hint, 'I' + inputGateIds.length, usedInLabels);
        bi = { icPinIdx: inputGateIds.length, synInputId: synId, label: label };
        boundaryInputs[key] = bi;
        inputGateIds.push(synId);
        inLabels.push(label);
        subGates.push({ id: synId, type: 'INPUT', x: 0, y: 0, value: 0, label: label, clockVal:0, q:0, nq:1, prevClk:0 });
        externalInputConns.push({ fromId: c.fromId, fromPin: fp, icPinIdx: bi.icPinIdx });
      }
      subConns.push({ fromId: bi.synInputId, fromPin: 0, toId: c.toId, toPin: c.toPin || 0 });
    });

    /* Create synthetic OUTPUT gates keyed by internal source (fromId:fromPin) */
    var outputGateIds = [];
    var outLabels = [];
    var usedOutLabels = {};
    var externalOutputConns = [];
    var boundaryOutputs = {};  /* "fromId:fromPin" -> { icPinIdx, synOutputId } */

    leaving.forEach(function (c) {
      var fp = c.fromPin || 0;
      var key = c.fromId + ':' + fp;
      var bo = boundaryOutputs[key];
      if (!bo) {
        var synId = subNextId++;
        var tg = byGateId[c.toId];
        var hint = (tg && (tg.type === 'OUTPUT' || tg.type === 'LED') && tg.label) ? tg.label : '';
        var label = cleanPinLabel(hint, 'O' + outputGateIds.length, usedOutLabels);
        bo = { icPinIdx: outputGateIds.length, synOutputId: synId, label: label };
        boundaryOutputs[key] = bo;
        outputGateIds.push(synId);
        outLabels.push(label);
        subGates.push({ id: synId, type: 'OUTPUT', x: 0, y: 0, value: 0, label: label, clockVal:0, q:0, nq:1, prevClk:0 });
        subConns.push({ fromId: c.fromId, fromPin: fp, toId: synId, toPin: 0 });
      }
      externalOutputConns.push({ icPinIdx: bo.icPinIdx, toId: c.toId, toPin: c.toPin || 0 });
    });

    /* Calculate a stable IC id from name */
    var icId = 'CIC_' + name.trim().replace(/[^a-zA-Z0-9]/g, '_').slice(0, 20) + '_' + Date.now().toString(36);

    /* Compute IC gate dimensions */
    var pinCount = Math.max(inputGateIds.length, outputGateIds.length, 1);
    var icH = Math.max(60, pinCount * 18 + 24);
    var icW = 100;

    /* Register into GATE_DEFS */
    var subDef = {
      inputs: inputGateIds.length,
      outputs: outputGateIds.length,
      w: icW, h: icH,
      label: name.trim().slice(0, 12),
      cat: 'custom',
      _icName: name.trim(),
      _inLabels: inLabels,
      _outLabels: outLabels,
      _subCircuit: {
        gates: subGates,
        connections: subConns,
        inputGateIds: inputGateIds,
        outputGateIds: outputGateIds
      }
    };
    GATE_DEFS[icId] = subDef;

    /* Compute placement position for the new IC gate (centroid of selection) */
    var cx = selGates.reduce(function (s, g) { return s + g.x; }, 0) / selGates.length;
    var cy = selGates.reduce(function (s, g) { return s + g.y; }, 0) / selGates.length;
    var snapVal = 10;
    cx = Math.round(cx / snapVal) * snapVal;
    cy = Math.round(cy / snapVal) * snapVal;

    var icGateId = nextId;
    var newGate = {
      id: icGateId, type: icId,
      x: cx - icW/2, y: cy - icH/2,
      label: name.trim().slice(0, 12),
      value: 0, clockVal: 0, q: 0, nq: 1, prevClk: 0
    };

    /* Build remaining outer connections: keep those not touching selected gates,
     * then add re-routed entering/leaving connections through the IC gate */
    var remainingConns = allConns.filter(function (c) {
      return !selSet.has(c.fromId) && !selSet.has(c.toId);
    });

    /* Reconnect entering wires: outer source → IC input pin */
    externalInputConns.forEach(function (ei) {
      /* Avoid duplicate wires to the same IC input pin */
      var existing = remainingConns.find(function (c) { return c.toId === icGateId && c.toPin === ei.icPinIdx; });
      if (!existing) {
        remainingConns.push({ fromId: ei.fromId, fromPin: ei.fromPin, toId: icGateId, toPin: ei.icPinIdx });
      }
    });

    /* Reconnect leaving wires: IC output pin → outer destination */
    externalOutputConns.forEach(function (eo) {
      remainingConns.push({ fromId: icGateId, fromPin: eo.icPinIdx, toId: eo.toId, toPin: eo.toPin });
    });

    /* Store in CustomIC store */
    var storeEntry = {
      id: icId,
      name: name.trim(),
      def: subDef,
      savedAt: new Date().toLocaleString()
    };
    CustomIC.storeEntry(storeEntry);

    return {
      icId: icId,
      newGate: newGate,
      gates: outerGates.concat([newGate]),
      connections: remainingConns,
      nextId: nextId + 1
    };
  }

  /* ─────────────────────────────────────────────────────────────────
   * 6.  CUSTOM IC — PUBLIC API
   * ─────────────────────────────────────────────────────────────── */
  var _store = [];   /* in-memory store: array of {id, name, def, savedAt} */
  var _currentUser = null;

  function _storageKey() {
    return 'nx_custom_ics_' + (_currentUser || 'guest');
  }

  var CustomIC = root.CustomIC = {
    PREFIX: CIC_PREFIX,

    setUser: function (user) { _currentUser = user; CustomIC.loadFromStorage(); },

    loadFromStorage: function () {
      try {
        var raw = localStorage.getItem(_storageKey());
        _store = raw ? JSON.parse(raw) : [];
      } catch (e) { _store = []; }
      /* Re-register all stored ICs into GATE_DEFS */
      _store.forEach(function (entry) {
        if (entry && entry.id && entry.def) {
          GATE_DEFS[entry.id] = entry.def;
        }
      });
    },

    saveToStorage: function () {
      try { localStorage.setItem(_storageKey(), JSON.stringify(_store)); } catch (e) {}
    },

    storeEntry: function (entry) {
      var existing = _store.findIndex(function (e) { return e.id === entry.id; });
      if (existing >= 0) _store[existing] = entry;
      else _store.unshift(entry);
      CustomIC.saveToStorage();
    },

    getAll: function () { return _store.slice(); },

    deleteById: function (id) {
      _store = _store.filter(function (e) { return e.id !== id; });
      delete GATE_DEFS[id];
      CustomIC.saveToStorage();
    },

    /* For circuit.js sanitizer: returns {id: def} for all stored ICs */
    extraDefs: function () {
      var d = {};
      _store.forEach(function (e) { if (e.id && e.def) d[e.id] = e.def; });
      return d;
    },

    /* Is this gate type a custom IC? */
    is: function (type) { return typeof type === 'string' && type.indexOf(CIC_PREFIX) === 0; },

    /* Pin position helpers (called by canvas.js dispatcher override) */
    getInputPins: cicInputPins,
    getOutputPins: cicOutputPins,

    /* Draw on canvas (called by canvas.js dispatcher override) */
    draw: drawCustomIC,

    /* Evaluate a CIC gate (called by simulateCircuit wrapper) */
    evaluate: evaluateCIC,

    /* Package a selection into an IC */
    package: packageIC
  };

  /* ─────────────────────────────────────────────────────────────────
   * 7.  HOOK INTO getInputPins / getOutputPins (canvas.js reads these
   *     globals).  Wrap them so CIC_ types are handled.
   * ─────────────────────────────────────────────────────────────── */
  /* These globals are defined in gates.js — we wrap them here (gates.js
   * loads first, subcircuit.js loads second, before canvas.js). */
  (function () {
    var _origGetInputPins  = root.getInputPins;
    var _origGetOutputPins = root.getOutputPins;

    root.getInputPins = function (g) {
      if (CustomIC.is(g.type)) return cicInputPins(g);
      if (NXBus.is(g.type)) return NXBus.getInputPins(g);
      return _origGetInputPins(g);
    };

    root.getOutputPins = function (g) {
      if (CustomIC.is(g.type)) return cicOutputPins(g);
      if (NXBus.is(g.type)) return NXBus.getOutputPins(g);
      return _origGetOutputPins(g);
    };
  })();

  /* ─────────────────────────────────────────────────────────────────
   * 8.  HOOK INTO simulateCircuit & buildTruthTable
   *     The locked simulateCircuit in gates.js does not know about
   *     CIC_ or BUS_ types.  When a circuit contains CIC/BUS gates,
   *     we run the exact 3-phase simulation (comb settle -> FF clock ->
   *     comb settle -> OUTPUT/LED sinks) so CIC outputs, BUS->SPLIT
   *     vectors, downstream gates, flip-flops and OUTPUTs all update.
   * ─────────────────────────────────────────────────────────────── */
  (function () {
    var _origSim = root.simulateCircuit;
    var FF_SET = { SR_FF: 1, D_FF: 1, JK_FF: 1, T_FF: 1 };

    function evalOne(g, vals, connections, evalBuiltIn) {
      var def = GATE_DEFS[g.type];
      if (!def) return [0];
      if (CustomIC.is(g.type)) {
        var cicIns = [];
        for (var i = 0; i < def.inputs; i++) {
          var cc = connections.find(function (c) { return c.toId === g.id && (c.toPin || 0) === i; });
          cicIns.push(cc ? ((vals[cc.fromId] || [])[cc.fromPin || 0] || 0) : 0);
        }
        return CustomIC.evaluate(g, cicIns);
      }
      if (NXBus.is(g.type)) {
        if (def._busKind === 'split') {
          var sc = connections.find(function (c) { return c.toId === g.id && (c.toPin || 0) === 0; });
          var rawBus = sc ? (vals[sc.fromId] || []) : [];
          var bits = [];
          for (var bi = 0; bi < def._busN; bi++) bits.push(rawBus[bi] ? 1 : 0);
          return NXBus.evaluate(g, bits);
        }
        var busIns = [];
        for (var j = 0; j < def.inputs; j++) {
          var bc = connections.find(function (c) { return c.toId === g.id && (c.toPin || 0) === j; });
          busIns.push(bc ? ((vals[bc.fromId] || [])[bc.fromPin || 0] || 0) : 0);
        }
        return NXBus.evaluate(g, busIns);
      }
      if (evalBuiltIn) {
        var stdIns = [];
        for (var k = 0; k < def.inputs; k++) {
          var rc = connections.find(function (c) { return c.toId === g.id && (c.toPin || 0) === k; });
          stdIns.push(rc ? ((vals[rc.fromId] || [])[rc.fromPin || 0] || 0) : 0);
        }
        return evalBuiltIn(g.type, stdIns, g);
      }
      return vals[g.id] || [0];
    }

    function sameVec(a, b) {
      if (!a || !b || a.length !== b.length) return false;
      for (var i = 0; i < b.length; i++) if (a[i] !== b[i]) return false;
      return true;
    }

    function settleComb(gates, connections, vals, evalBuiltIn, maxPasses) {
      for (var pass = 0; pass < maxPasses; pass++) {
        var changed = false;
        gates.forEach(function (g) {
          if (g.type === 'INPUT' || g.type === 'CLOCK' || g.type === 'OUTPUT' || g.type === 'LED' || FF_SET[g.type]) return;
          var outVals = evalOne(g, vals, connections, evalBuiltIn);
          if (!sameVec(vals[g.id], outVals)) {
            vals[g.id] = outVals;
            changed = true;
          }
        });
        if (!changed) break;
      }
    }

    root.simulateCircuit = function (gates, connections) {
      var hasCicOrBus = gates.some(function (g) {
        return CustomIC.is(g.type) || NXBus.is(g.type);
      });
      if (!hasCicOrBus) return _origSim(gates, connections);

      var evalBuiltIn = (typeof evaluateGate === 'function') ? evaluateGate
                      : (typeof root.evaluateGate === 'function' ? root.evaluateGate : null);
      if (!evalBuiltIn) return _origSim(gates, connections);

      var vals = {};
      gates.forEach(function (g) {
        if (g.type === 'INPUT') vals[g.id] = [g.value ? 1 : 0];
        if (g.type === 'CLOCK') vals[g.id] = [g.clockVal ? 1 : 0];
        if (FF_SET[g.type]) vals[g.id] = [g.q || 0, (g.nq !== undefined ? g.nq : 1)];
      });

      var combPasses = Math.max(20, gates.length + 4);
      settleComb(gates, connections, vals, evalBuiltIn, combPasses);

      /* Phase 2: evaluate flip-flops once per tick (sync snapshot, then ripple) */
      var ffGates = gates.filter(function (g) { return FF_SET[g.type]; });
      if (ffGates.length > 0) {
        var ffIds = new Set(ffGates.map(function (g) { return g.id; }));
        function getClkSource(g) {
          var def = GATE_DEFS[g.type];
          var clkPin = def.inputs - 1;
          var conn = connections.find(function (c) { return c.toId === g.id && (c.toPin || 0) === clkPin; });
          return conn ? conn.fromId : null;
        }
        function getFFIns(g) {
          var def = GATE_DEFS[g.type], ins = [];
          for (var i = 0; i < def.inputs; i++) {
            var conn = connections.find(function (c) { return c.toId === g.id && (c.toPin || 0) === i; });
            ins.push(conn ? ((vals[conn.fromId] || [])[conn.fromPin || 0] || 0) : 0);
          }
          return ins;
        }
        var syncFFs = ffGates.filter(function (g) { return !ffIds.has(getClkSource(g)); });
        var rippleFFs = ffGates.filter(function (g) { return ffIds.has(getClkSource(g)); });
        var syncSnap = syncFFs.map(function (g) { return { g: g, ins: getFFIns(g) }; });
        syncSnap.forEach(function (item) { vals[item.g.id] = evalBuiltIn(item.g.type, item.ins, item.g); });
        for (var p = 0; p < rippleFFs.length + 1; p++) {
          rippleFFs.forEach(function (g) { vals[g.id] = evalBuiltIn(g.type, getFFIns(g), g); });
        }
        /* Phase 3: settle combinational / CIC / BUS logic downstream of FFs */
        settleComb(gates, connections, vals, evalBuiltIn, combPasses);
      }

      /* Resolve OUTPUT and LED sink values */
      gates.forEach(function (g) {
        if (g.type === 'OUTPUT' || g.type === 'LED') {
          var oc = connections.find(function (c) { return c.toId === g.id && (c.toPin || 0) === 0; });
          vals['in_' + g.id] = oc ? ((vals[oc.fromId] || [])[oc.fromPin || 0] || 0) : 0;
        }
      });

      return vals;
    };

    var _origBuildTT = root.buildTruthTable;
    if (_origBuildTT) {
      root.buildTruthTable = function (type) {
        if (CustomIC.is(type)) {
          var def = GATE_DEFS[type];
          if (!def || def.inputs < 1 || def.inputs > 4) return null;
          var n = def.inputs, dummy = { id: 0, type: type }, rows = [];
          for (var mask = 0; mask < (1 << n); mask++) {
            var ins = [];
            for (var b = 0; b < n; b++) ins.push((mask >> (n - 1 - b)) & 1);
            rows.push({ ins: ins, outs: CustomIC.evaluate(dummy, ins) });
          }
          return rows;
        }
        return _origBuildTT(type);
      };
    }
  })();

  /* ─────────────────────────────────────────────────────────────────
   * 9.  MULTI-BIT BUS — NXBus
   *     BUS4/8/16 : N single-bit inputs → 1 N-bit bus output value
   *     SPLIT4/8/16: 1 N-bit bus → N single-bit outputs
   *
   *     For simulation purposes the "N-bit bus" is just the N
   *     individual bits packed into a single sigVals[id] array.
   * ─────────────────────────────────────────────────────────────── */
  var BUS_DEFS = {
    BUS4:   { n:4,  kind:'join'  },
    BUS8:   { n:8,  kind:'join'  },
    BUS16:  { n:16, kind:'join'  },
    SPLIT4: { n:4,  kind:'split' },
    SPLIT8: { n:8,  kind:'split' },
    SPLIT16:{ n:16, kind:'split' }
  };

  /* Register bus types into GATE_DEFS */
  Object.keys(BUS_DEFS).forEach(function (type) {
    var bd = BUS_DEFS[type];
    var n = bd.n;
    var isJoin = bd.kind === 'join';
    var colRows = Math.max(n, 1);
    var h = Math.max(50, colRows * 14 + 20);
    GATE_DEFS[type] = {
      inputs : isJoin ? n : 1,
      outputs: isJoin ? 1 : n,
      w: 72, h: h,
      label: (isJoin ? 'BUS' : 'SPLIT') + n,
      cat: 'msi',
      _bus: true,
      _busN: n,
      _busKind: bd.kind
    };
  });

  /* Bus pin positions */
  function busInputPins(g) {
    var def = GATE_DEFS[g.type]; var n = def.inputs;
    return Array.from({length: n}, function (_, i) {
      return { x: g.x, y: g.y + def.h * (i+1) / (n+1), idx: i };
    });
  }
  function busOutputPins(g) {
    var def = GATE_DEFS[g.type]; var n = def.outputs;
    return Array.from({length: n}, function (_, i) {
      return { x: g.x + def.w, y: g.y + def.h * (i+1) / (n+1), idx: i };
    });
  }

  /* Bus evaluation */
  function evaluateBus(g, inputVals) {
    var def = GATE_DEFS[g.type];
    if (!def || !def._bus) return [0];
    var n = def._busN;
    if (def._busKind === 'join') {
      /* Pack N bits into a 1-output array (output 0 = integer value, but
       * displayed as array for uniform sigVals format) */
      /* sigVals[id] = array of N bits (the "bus value") */
      return inputVals.slice(0, n);
    } else {
      /* Split: input 0 is presumed to be the bus array itself.
       * inputVals[0] arrives as 0 or 1 (a single-bit value from the wire).
       * Instead, we look at the entire sigVals[fromId] array for the bus gate
       * connected to our input.  But evaluate() only gets raw 0/1 values.
       * Solution: we store the bus array in sigVals keyed by id, so the
       * post-pass can read it.  For SPLIT the caller must pass the full array.
       * We handle this in the simulateCircuit wrapper by passing the full
       * sigVals[fromId] array when the source is a BUS gate. */
      var bits = inputVals;   /* inputVals is an array of bits from the joined bus */
      return bits.slice(0, n);
    }
  }

  /* Bus drawing */
  function drawBus(ctx, g, sigVals, isSel) {
    var def = GATE_DEFS[g.type];
    var x = g.x, y = g.y, w = def.w, h = def.h;
    var n = def._busN;
    var isJoin = def._busKind === 'join';

    ctx.save();
    /* Rounded rect */
    var r = 5;
    ctx.beginPath();
    ctx.moveTo(x+r,y); ctx.lineTo(x+w-r,y); ctx.arcTo(x+w,y,x+w,y+r,r);
    ctx.lineTo(x+w,y+h-r); ctx.arcTo(x+w,y+h,x+w-r,y+h,r);
    ctx.lineTo(x+r,y+h); ctx.arcTo(x,y+h,x,y+h-r,r);
    ctx.lineTo(x,y+r); ctx.arcTo(x,y,x+r,y,r); ctx.closePath();
    ctx.fillStyle = 'rgba(2,132,199,0.07)'; ctx.fill();
    ctx.strokeStyle = isSel ? '#2563eb' : '#0284c7';
    ctx.lineWidth = isSel ? 2 : 1.5; ctx.stroke();

    /* Label */
    ctx.font = 'bold 9px "JetBrains Mono",monospace';
    ctx.fillStyle = '#0284c7'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(def.label, x + w/2, y + 11);

    /* Bit indicator */
    ctx.font = '8px "JetBrains Mono",monospace';
    ctx.fillStyle = '#475569'; ctx.fillText(n+'-bit', x + w/2, y + 23);

    /* thick bus wire stub */
    ctx.lineWidth = 4; ctx.strokeStyle = '#0284c7';
    if (isJoin) {
      ctx.beginPath(); ctx.moveTo(x+w, y+h/2); ctx.lineTo(x+w+8, y+h/2); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(x, y+h/2); ctx.lineTo(x-8, y+h/2); ctx.stroke();
    }
    ctx.lineWidth = 1;

    /* Pins */
    var outVals = sigVals[g.id] || [];
    if (isJoin) {
      var inPins = busInputPins(g);
      inPins.forEach(function (p, i) {
        var conn = window._conns && window._conns.find(function (c) { return c.toId === g.id && c.toPin === i; });
        var pv = conn ? ((sigVals[conn.fromId] || [])[conn.fromPin || 0] || 0) : 0;
        ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, p.y); ctx.lineTo(x+5, p.y); ctx.stroke();
        ctx.fillStyle = '#475569'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.font = '7px "JetBrains Mono",monospace';
        ctx.fillText('b'+i, x+7, p.y);
        ctx.beginPath(); ctx.arc(p.x, p.y, pv===1?5:4.5, 0, Math.PI*2);
        ctx.fillStyle = pv===1?'#2563eb':'#fff'; ctx.fill();
        ctx.strokeStyle = pv===1?'#2563eb':'#94a3b8'; ctx.lineWidth=1.6; ctx.stroke();
      });
      /* Single output pin */
      var op = busOutputPins(g)[0];
      if (op) {
        ctx.beginPath(); ctx.arc(op.x, op.y, 5.5, 0, Math.PI*2);
        ctx.fillStyle = '#0284c7'; ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth=1.5; ctx.stroke();
      }
    } else {
      /* Single input pin */
      var ip = busInputPins(g)[0];
      if (ip) {
        ctx.beginPath(); ctx.arc(ip.x, ip.y, 5.5, 0, Math.PI*2);
        ctx.fillStyle = '#0284c7'; ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth=1.5; ctx.stroke();
      }
      /* Output pins */
      var outPins = busOutputPins(g);
      outPins.forEach(function (p, i) {
        var ov = outVals[i] || 0;
        ctx.strokeStyle = ov?'#2563eb':'#0284c7'; ctx.lineWidth=1;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x-5, p.y); ctx.stroke();
        ctx.fillStyle='#475569'; ctx.textAlign='right'; ctx.textBaseline='middle';
        ctx.font='7px "JetBrains Mono",monospace';
        ctx.fillText('b'+i, p.x-7, p.y);
        ctx.beginPath(); ctx.arc(p.x, p.y, ov===1?5:4.5, 0, Math.PI*2);
        ctx.fillStyle=ov===1?'#2563eb':'#fff'; ctx.fill();
        ctx.strokeStyle=ov===1?'#2563eb':'#94a3b8'; ctx.lineWidth=1.6; ctx.stroke();
      });
    }
    ctx.restore();
  }

  var NXBus = root.NXBus = {
    TYPES: BUS_TYPES,
    is: function (type) { return BUS_TYPES.indexOf(type) !== -1; },
    getInputPins: busInputPins,
    getOutputPins: busOutputPins,
    evaluate: evaluateBus,
    draw: drawBus
  };

  /* ─────────────────────────────────────────────────────────────────
   * 10. HOOK canvas.js drawGate dispatcher (runs before canvas.js
   *     because subcircuit.js is inserted before canvas.js in HTML)
   *     We can't modify canvas.js's drawGate directly since it's
   *     already defined.  Instead we patch it after canvas.js loads.
   *     This requires subcircuit.js to run a one-shot patch via
   *     document.addEventListener('DOMContentLoaded'…) but canvas.js
   *     defines drawGate at module-load time (not deferred).
   *
   *     Solution: canvas.js is loaded AFTER subcircuit.js.  We
   *     override drawGate / hitGate after all scripts load via a
   *     window load event (all scripts are sync, so load fires after).
   * ─────────────────────────────────────────────────────────────── */
  if (typeof root.addEventListener === 'function') {
    root.addEventListener('load', function () {
      /* Patch drawGate */
      var _origDrawGate = root.drawGate;
      if (_origDrawGate) {
        root.drawGate = function (ctx, g, sigVals, selectedId) {
          if (CustomIC.is(g.type)) {
            CustomIC.draw(ctx, g, sigVals, g.id === selectedId);
            return;
          }
          if (NXBus.is(g.type)) {
            NXBus.draw(ctx, g, sigVals, g.id === selectedId);
            return;
          }
          return _origDrawGate(ctx, g, sigVals, selectedId);
        };
      }

      /* Patch hitGate so CIC and Bus types use bbox (they have GATE_DEFS entries with w/h) */
      var _origHitGate = root.hitGate;
      if (_origHitGate) {
        root.hitGate = function (mx, my, g) {
          /* CIC and Bus gates both have GATE_DEFS entries with w/h → standard bbox */
          if (CustomIC.is(g.type) || NXBus.is(g.type)) {
            var def = GATE_DEFS[g.type];
            if (!def) return false;
            return mx >= g.x-4 && mx <= g.x+def.w+4 && my >= g.y-4 && my <= g.y+def.h+4;
          }
          return _origHitGate(mx, my, g);
        };
      }

      /* Initialise user store once app.js has set currentUser (fallback if app.js didn't) */
      var user = (typeof currentUser !== 'undefined') ? currentUser : null;
      if (user && !CustomIC.getAll().length) CustomIC.setUser(user);
    });
  }

})(typeof window !== 'undefined' ? window : globalThis);
