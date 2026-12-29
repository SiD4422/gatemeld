/* ui.js — presentation layer for the simulator page.
 * Reads the live simulator state (gates / connections / sigVals) and drives the *same* functions the canvas uses
 * (snapshot, simulate, render, …). It never evaluates logic itself and never changes the circuit model. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var NXUI = window.NXUI = {};
  var isDesktop = function () { return window.innerWidth > 1080; };

  /* ---------------- toast + log ---------------- */
  var toastEl = $('nx-toast'), toastT = 0;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove('show'); }, 2200);
  }
  var logEl = $('nx-log');
  function stamp() { var d = new Date(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(function (n) { return String(n).padStart(2, '0'); }).join(':'); }
  function log(msg, kind) {
    if (!logEl) return;
    var first = logEl.firstElementChild; if (first && first.className === 'empty') logEl.removeChild(first);
    var li = document.createElement('li');
    var dot = document.createElement('span'); dot.className = 'dot ' + (kind || '');
    var m = document.createElement('span'); m.className = 'msg'; m.textContent = msg; m.title = msg;
    var t = document.createElement('time'); t.textContent = stamp();
    li.appendChild(dot); li.appendChild(m); li.appendChild(t); logEl.appendChild(li);
    while (logEl.children.length > 100) logEl.removeChild(logEl.firstChild);
    logEl.scrollTop = logEl.scrollHeight;
  }
  function logClear() { logEl.innerHTML = '<li class="empty">Log cleared.</li>'; }
  $('log-clear').addEventListener('click', logClear);
  var _setStatus = window.setStatus;
  window.setStatus = function (m) {
    _setStatus.call(window, m); log(m, /rror|nvalid|ail/.test(m) ? 'err' : 'info');
    if (!/^Input |^Clock/.test(m)) toast(m);
  };
  NXUI.log = log; NXUI.toast = toast;

  /* ---------------- scheduling (coalesce to one update per frame) ---------------- */
  var pending = false;
  function schedule() { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; refresh(); }); }
  var _simulate = window.simulate, _render = window.render;
  window.simulate = function () { var r = _simulate.apply(this, arguments); schedule(); return r; };
  window.render = function () { var r = _render.apply(this, arguments); schedule(); return r; };

  /* ---------------- grid + empty state (called from render) ---------------- */
  var area = $('canvas-area'), emptyEl = $('canvas-empty'), lastGrid = '';
  NXUI.afterRender = function (v) {
    var gs = Math.max(8, 20 * v.zoom), gx = ((v.panX % gs) + gs) % gs, gy = ((v.panY % gs) + gs) % gs;
    var key = gs.toFixed(2) + gx.toFixed(1) + gy.toFixed(1);
    if (key !== lastGrid) { lastGrid = key; area.style.setProperty('--gs', gs + 'px'); area.style.setProperty('--gx', gx + 'px'); area.style.setProperty('--gy', gy + 'px'); }
    var empty = gates.length === 0; if (emptyEl.hidden !== !empty) emptyEl.hidden = !empty;
  };
  window.addEventListener('nx-theme', function () { render(); });
  if (window.ResizeObserver) new ResizeObserver(function () { resize(); }).observe(area);

  /* ---------------- simulation panel ---------------- */
  var inList = $('nx-sim-inputs'), outList = $('nx-sim-outputs'), pill = $('nx-sim-status'), info = $('nx-sim-info');
  var simSig = '', prevOut = null, lastClock = false;
  function toggleInput(g) {
    snapshot(); g.value = g.value ? 0 : 1;
    setStatus('Input ' + (g.label || '#' + g.id) + ' set to ' + g.value);
    simulate(); render(); updateProps(); renderCircuitTruthTable();
  }
  function renderSim() {
    var names = NXExpr.nameMap(gates);
    var ins = gates.filter(function (g) { return g.type === 'INPUT'; }).sort(function (a, b) { return a.id - b.id; });
    var clks = gates.filter(function (g) { return g.type === 'CLOCK'; });
    var outs = gates.filter(function (g) { return g.type === 'OUTPUT' || g.type === 'LED'; }).sort(function (a, b) { return a.id - b.id; });
    var sig = ins.map(function (g) { return g.id + names[g.id]; }).join() + '|' + clks.map(function (g) { return g.id; }).join() + '|' +
              outs.map(function (g) { return g.id + (g.label || ''); }).join();
    if (sig !== simSig) {   /* structure changed -> rebuild rows */
      simSig = sig; inList.innerHTML = ''; outList.innerHTML = '';
      ins.forEach(function (g) {
        var li = document.createElement('li'); li.dataset.id = g.id;
        var nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = names[g.id];
        var sw = document.createElement('button'); sw.type = 'button'; sw.className = 'sw'; sw.setAttribute('role', 'switch');
        sw.setAttribute('aria-label', 'Input ' + names[g.id]);
        sw.innerHTML = '<span class="v v1">1</span><span class="v v0">0</span>';
        sw.addEventListener('click', function () { var gg = gates.find(function (x) { return x.id === g.id; }); if (gg) toggleInput(gg); });
        li.appendChild(nm); li.appendChild(sw); inList.appendChild(li);
      });
      clks.forEach(function (g) {
        var li = document.createElement('li'); li.dataset.clk = g.id;
        var nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = 'Clock';
        var right = document.createElement('span'); right.style.cssText = 'display:flex;gap:8px;align-items:center';
        var val = document.createElement('span'); val.className = 'outv'; val.dataset.clkval = '1';
        var b = document.createElement('button'); b.type = 'button'; b.className = 'tb-btn'; b.style.height = '30px';
        b.addEventListener('click', function () { $('btn-clock').click(); });
        b.dataset.clkbtn = '1';
        right.appendChild(val); right.appendChild(b); li.appendChild(nm); li.appendChild(right); inList.appendChild(li);
      });
      if (!ins.length && !clks.length) inList.innerHTML = '<li><span class="none">No inputs yet — add an Input component.</span></li>';
      outs.forEach(function (g) {
        var li = document.createElement('li'); li.dataset.out = g.id;
        var nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = g.label || ('Out' + g.id);
        var v = document.createElement('span'); v.className = 'outv'; v.setAttribute('role', 'status');
        li.appendChild(nm); li.appendChild(v); outList.appendChild(li);
      });
      if (!outs.length) outList.innerHTML = '<li><span class="none">No outputs yet — add an Output or LED.</span></li>';
      prevOut = null;
    }
    /* cheap in-place value updates */
    ins.forEach(function (g) {
      var sw = inList.querySelector('li[data-id="' + g.id + '"] .sw'); if (sw) sw.setAttribute('aria-checked', g.value ? 'true' : 'false');
    });
    clks.forEach(function (g) {
      var li = inList.querySelector('li[data-clk="' + g.id + '"]'); if (!li) return;
      li.querySelector('[data-clkval]').textContent = g.clockVal ? '1' : '0';
      li.querySelector('[data-clkval]').classList.toggle('hi', !!g.clockVal);
      var b = li.querySelector('[data-clkbtn]'); b.textContent = clockOn ? 'Stop' : 'Start'; b.setAttribute('aria-pressed', clockOn ? 'true' : 'false');
    });
    var cur = {};
    outs.forEach(function (g) {
      var v = sigVals['in_' + g.id] ? 1 : 0; cur[g.id] = v;
      var el = outList.querySelector('li[data-out="' + g.id + '"] .outv');
      if (el) { el.textContent = v; el.classList.toggle('hi', !!v); el.setAttribute('aria-label', (g.label || 'Output') + ' is ' + v); }
    });
    if (prevOut && !clockOn) outs.forEach(function (g) { if (prevOut[g.id] !== undefined && prevOut[g.id] !== cur[g.id]) log('Output ' + (g.label || 'Out' + g.id) + ' = ' + cur[g.id], 'ok'); });
    prevOut = cur;
    /* status pill + counts (real numbers from the model) */
    var st = !gates.length ? ['idle', 'Empty'] : (clockOn ? ['run', 'Clock running'] : ['run', 'Live']);
    pill.className = 'pill ' + st[0]; pill.textContent = st[1];
    if (clockOn !== lastClock) { lastClock = clockOn; $('btn-clock').classList.toggle('running', clockOn); }
    info.textContent = gates.length + ' components · ' + connections.length + ' wires · ' + (ins.length + clks.length) + ' inputs · ' + outs.length + ' outputs';
  }

  /* ---------------- logic expression ---------------- */
  var exprEl = $('nx-expr'), exprSig = '', exprText = '';
  function renderExpr() {
    var sig = gates.map(function (g) { return g.id + g.type + (g.label || ''); }).join() + '|' +
              connections.map(function (c) { return c.fromId + '.' + (c.fromPin || 0) + '>' + c.toId + '.' + c.toPin; }).join();
    if (sig === exprSig) return; exprSig = sig;
    exprEl.innerHTML = ''; var lines = [];
    var res = NXExpr.all(gates, connections);
    if (!res.length) { exprEl.innerHTML = '<p class="expr-msg">Add an Output or LED to see its expression.</p>'; exprText = ''; return; }
    res.forEach(function (r) {
      if (r.ok) {
        var d = document.createElement('div'); d.className = 'expr-line';
        var o = document.createElement('span'); o.className = 'o'; o.textContent = r.name;
        var eq = document.createElement('span'); eq.className = 'kw'; eq.textContent = ' = ';
        d.appendChild(o); d.appendChild(eq); d.appendChild(document.createTextNode(r.text.length > 600 ? r.text.slice(0, 600) + ' …' : r.text));
        exprEl.appendChild(d); lines.push(r.name + ' = ' + r.text);
      } else {
        var p = document.createElement('p'); p.className = 'expr-msg'; p.textContent = r.name + ': ' + r.reason; exprEl.appendChild(p);
      }
    });
    exprText = lines.join('\n');
  }
  $('expr-copy').addEventListener('click', function () {
    if (!exprText) { toast('No expression to copy'); return; }
    (navigator.clipboard ? navigator.clipboard.writeText(exprText) : Promise.reject()).then(function () { toast('Expression copied'); }, function () { toast('Copy failed — select the text manually'); });
  });

  function refresh() { try { renderSim(); renderExpr(); } catch (e) { console.error('GateMeld UI refresh failed', e); } }
  NXUI.refresh = refresh;

  /* ---------------- component library: search, accordion, placement ---------------- */
  var search = $('lp-search'), scroll = $('lp-scroll'), emptyMsg = $('lp-empty');
  function applySearch() {
    var q = search.value.trim().toLowerCase(), any = false;
    scroll.querySelectorAll('.nx-cat').forEach(function (cat) {
      var items = cat.querySelectorAll('.chip, .tmpl-btn'), hit = 0;
      items.forEach(function (it) {
        var ok = !q || (it.dataset.search || it.textContent.toLowerCase()).indexOf(q) !== -1;
        it.hidden = !ok; if (ok) hit++;
      });
      cat.querySelectorAll('.nx-sub').forEach(function (s) { var n = s.querySelectorAll('.tmpl-btn:not([hidden])').length; s.hidden = !!q && !n; if (q && n) s.open = true; });
      var isMine = cat.id === 'cat-mine';
      cat.hidden = !!q && !hit && !isMine;
      if (q) { if (cat.dataset.was === undefined) cat.dataset.was = cat.open ? '1' : '0'; if (hit) cat.open = true; }
      else if (cat.dataset.was !== undefined) { cat.open = cat.dataset.was === '1'; delete cat.dataset.was; }
      if (!cat.hidden && hit > 0) any = true;
    });
    emptyMsg.hidden = any || !q;
  }
  search.addEventListener('input', applySearch);
  search.addEventListener('keydown', function (e) { if (e.key === 'Escape') { search.value = ''; applySearch(); } });

  var chipSel = null;
  NXUI.selectedChipType = null;
  function selectChip(c) {
    if (chipSel) chipSel.classList.remove('selected');
    chipSel = c;
    NXUI.selectedChipType = (c && c.dataset) ? c.dataset.type : null;
    if (c) c.classList.add('selected');
    document.body.classList.toggle('nx-placing', !!NXUI.selectedChipType);
  }
  function placeGate(type, wx, wy) {
    var def = GATE_DEFS[type]; if (!def) return;
    var r = mainCanvas.getBoundingClientRect();
    var pos = (typeof wx === 'number' && typeof wy === 'number') ? { x: wx, y: wy } : s2w(r.width / 2, r.height / 2);
    var n = 0, x, y;
    do { x = snapV(pos.x - def.w / 2 + (typeof wx === 'number' ? 0 : n * 20)); y = snapV(pos.y - def.h / 2 + (typeof wy === 'number' ? 0 : n * 20)); n++; }
    while (gates.some(function (g) { return g.x === x && g.y === y; }) && n < 25);
    snapshot();
    var id = nextId++;
    gates.push({ id: id, type: type, x: x, y: y, value: 0, clockVal: 0, q: 0, nq: 1, prevClk: 0, label: '' });
    selected = id; simulate(); render(); updateProps();
    setStatus(def.label + ' added to canvas'); closeDrawer();
  }
  NXUI.placeGate = placeGate;
  NXUI.placeGateAt = function (type, wx, wy, keepSel) {
    placeGate(type, wx, wy);
    if (!keepSel) selectChip(null);
  };
  NXUI.clearChipSelection = function () { selectChip(null); };
  scroll.addEventListener('click', function (e) {
    var c = e.target.closest('.chip'); if (!c) return;
    if (!isDesktop() || window._nxTouch) {
      placeGate(c.dataset.type);
      selectChip(null);
      return;
    }
    if (chipSel === c && e.detail <= 1) {
      placeGate(c.dataset.type);
      selectChip(null);
      return;
    }
    selectChip(c);
    var def = GATE_DEFS[c.dataset.type];
    setStatus((def ? def.label : c.dataset.type) + ' selected — click on canvas or click again to place');
  });
  scroll.addEventListener('dblclick', function (e) { var c = e.target.closest('.chip'); if (c) { placeGate(c.dataset.type); selectChip(null); } });
  scroll.addEventListener('keydown', function (e) {
    var c = e.target.closest && e.target.closest('.chip');
    if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); placeGate(c.dataset.type); }
  });
  scroll.addEventListener('dragstart', function (e) { var c = e.target.closest && e.target.closest('.chip'); if (c) c.classList.add('dragging'); });
  scroll.addEventListener('dragend', function (e) { var c = e.target.closest && e.target.closest('.chip'); if (c) c.classList.remove('dragging'); });
  scroll.addEventListener('click', function (e) { if (e.target.closest('.tmpl-btn') && !isDesktop()) setTimeout(closeDrawer, 80); });

  /* drawer (small screens) */
  var lp = $('left-panel'), scrim = $('lp-scrim'), openBtn = $('btn-comp');
  function openDrawer() { lp.classList.add('open'); scrim.hidden = false; openBtn.setAttribute('aria-expanded', 'true'); search.focus(); }
  function closeDrawer() { if (!lp.classList.contains('open')) return; lp.classList.remove('open'); scrim.hidden = true; openBtn.setAttribute('aria-expanded', 'false'); openBtn.focus(); }
  openBtn.addEventListener('click', openDrawer); $('lp-close').addEventListener('click', closeDrawer); scrim.addEventListener('click', closeDrawer);

  /* empty-state shortcuts */
  document.querySelectorAll('[data-tmpl-load]').forEach(function (b) {
    b.addEventListener('click', function () { var t = document.querySelector('.tmpl-btn[data-tmpl="' + b.dataset.tmplLoad + '"]'); if (t) t.click(); });
  });
  $('ce-bool').addEventListener('click', function () { $('btn-bool-parser').click(); });

  /* file menu: close after use / outside click / Escape */
  var fm = $('file-menu');
  fm.addEventListener('click', function (e) { if (e.target.closest('.nx-menu-pop button')) fm.open = false; });
  document.addEventListener('click', function (e) { if (fm.open && !fm.contains(e.target)) fm.open = false; });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (fm.open) { fm.open = false; fm.querySelector('summary').focus(); }
    closeDrawer();
  });

  /* ---------------- canvas: keyboard + touch ---------------- */
  var nudgeT = 0;
  mainCanvas.addEventListener('keydown', function (e) {
    if (!selected) return;
    var g = gates.find(function (x) { return x.id === selected; }); if (!g) return;
    var step = e.shiftKey ? 50 : SNAP, dx = 0, dy = 0;
    if (e.key === 'ArrowLeft') dx = -step; else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step; else if (e.key === 'ArrowDown') dy = step;
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); return; }
    else return;
    e.preventDefault();
    if (!nudgeT) snapshot(); clearTimeout(nudgeT); nudgeT = setTimeout(function () { nudgeT = 0; }, 700);
    g.x += dx; g.y += dy; simulate(); render();
  });
  /* Touch: one finger = the same actions as the mouse (tap, drag, tap pins to wire); two fingers = pinch-zoom + pan.
     While two fingers are down no gate is dragged and no input is toggled. */
  var pinch = null, touchGestureActive = false, lastTouchPt = { x: 0, y: 0 };
  var held = null, holdTimer = 0, pressed = false, pre = null;   /* held: first-finger press not yet sent to the canvas */
  function emit(type, x, y) {
    var ev = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 });
    ev.__nxFromTouch = true; mainCanvas.dispatchEvent(ev);
  }
  function two(e) {
    var r = mainCanvas.getBoundingClientRect(), a = e.touches[0], b = e.touches[1];
    return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, mx: (a.clientX + b.clientX) / 2 - r.left, my: (a.clientY + b.clientY) / 2 - r.top };
  }
  /* A press is only forwarded as mousedown once we know it is not the start of a two-finger gesture
     (a pinch must never start a wire, toggle an input or delete a wire just because the first finger landed on one). */
  function sendPress() {
    if (!held) return; clearTimeout(holdTimer); var p = held; held = null;
    pre = { pending: pendingWire, undo: undoStack.length, redo: redoStack.length, sel: selected };
    pressed = true; emit('mousedown', p.x, p.y);
  }
  function abortPress() {                      /* a second finger arrived after the press was already sent: undo its effects */
    if (held) { clearTimeout(holdTimer); held = null; return; }
    if (!pressed) return;
    _toggleOnUp = null; dragging = null; isPanning = false; _didDrag = false; _dragStartPos = null;
    pendingWire = pre.pending; selected = pre.sel;
    if (undoStack.length > pre.undo) { undo(); redoStack.length = pre.redo; }   /* e.g. the press had removed a wire */
    pressed = false; render();
  }
  mainCanvas.addEventListener('mousedown', function (e) { if (!e.__nxFromTouch) window._nxTouch = false; }, true);   /* real mouse -> normal pin hit size */
  mainCanvas.addEventListener('touchstart', function (e) {
    window._nxTouch = true; e.preventDefault();
    if (e.touches.length >= 2) {
      if (!touchGestureActive) abortPress();
      touchGestureActive = true;
      var p = two(e); pinch = { d0: p.d, z0: view.zoom, wx: (p.mx - view.panX) / view.zoom, wy: (p.my - view.panY) / view.zoom };
      return;
    }
    if (touchGestureActive) return;
    var t = e.touches[0]; lastTouchPt = { x: t.clientX, y: t.clientY };
    held = { x: t.clientX, y: t.clientY }; clearTimeout(holdTimer); holdTimer = setTimeout(sendPress, 70);
  }, { passive: false });
  mainCanvas.addEventListener('touchmove', function (e) {
    e.preventDefault();
    if (touchGestureActive && e.touches.length >= 2 && pinch) {
      var p = two(e), z = Math.max(0.2, Math.min(3.5, pinch.z0 * (p.d / pinch.d0)));
      view.zoom = z; view.panX = p.mx - pinch.wx * z; view.panY = p.my - pinch.wy * z;   /* the point under the fingers stays under the fingers */
      var zl = $('z-label'); if (zl) zl.textContent = Math.round(z * 100) + '%';
      render(); return;
    }
    if (touchGestureActive) return;
    var t = e.touches[0]; if (!t) return; lastTouchPt = { x: t.clientX, y: t.clientY };
    sendPress(); emit('mousemove', t.clientX, t.clientY);
  }, { passive: false });
  function touchEnd(e) {
    e.preventDefault();
    if (touchGestureActive) { if (e.touches.length === 0) { touchGestureActive = false; pinch = null; pressed = false; } return; }   /* ignore the lifted fingers of a gesture */
    var t = e.changedTouches[0]; sendPress(); emit('mouseup', t ? t.clientX : lastTouchPt.x, t ? t.clientY : lastTouchPt.y); pressed = false;
  }
  mainCanvas.addEventListener('touchend', touchEnd, { passive: false });
  mainCanvas.addEventListener('touchcancel', function (e) { if (!touchGestureActive) { abortPress(); } touchEnd(e); }, { passive: false });

  /* ---------------- bottom log toggle / maximize ---------------- */
  var bottomEl = $('nx-bottom');
  var logToggleBtn = $('btn-log-toggle');
  var logCloseBtn = $('btn-log-close');

  function updateLogUI(isOpen) {
    if (!bottomEl) return;
    if (isOpen) {
      bottomEl.classList.remove('no-log');
    } else {
      bottomEl.classList.add('no-log');
    }
    if (logToggleBtn) {
      logToggleBtn.setAttribute('aria-pressed', isOpen ? 'true' : 'false');
    }
    var wfMaxBtn = $('wf-bmax');
    if (wfMaxBtn) {
      if (isOpen) {
        wfMaxBtn.textContent = '⤢ Full';
        wfMaxBtn.title = 'Maximize timing diagram (full width)';
      } else {
        wfMaxBtn.textContent = '⤡ Split';
        wfMaxBtn.title = 'Restore split view with simulation log';
      }
    }
    if (window.WF && typeof WF.resize === 'function') {
      WF.resize();
    }
    if (typeof resize === 'function') {
      resize();
    }
  }

  function setLogOpen(open) {
    try { localStorage.setItem('nx_log_open', open ? '1' : '0'); } catch (e) {}
    updateLogUI(open);
  }

  function toggleLogPanel() {
    var isOpen = !bottomEl || !bottomEl.classList.contains('no-log');
    setLogOpen(!isOpen);
  }
  window.toggleLogPanel = toggleLogPanel;
  window.setLogOpen = setLogOpen;

  if (logToggleBtn) {
    logToggleBtn.addEventListener('click', toggleLogPanel);
  }
  if (logCloseBtn) {
    logCloseBtn.addEventListener('click', function () { setLogOpen(false); });
  }

  var savedLogPref = '1';
  try { savedLogPref = localStorage.getItem('nx_log_open'); } catch (e) {}
  if (savedLogPref === '0') {
    updateLogUI(false);
  } else {
    updateLogUI(true);
  }

  /* ---------------- side panel collapse / expand ---------------- */
  var shellEl = $('main-content');
  var isEmbed = document.documentElement.classList.contains('nx-embed');
  function syncLayoutAfterPanel() {
    if (window.WF && typeof WF.resize === 'function') WF.resize();
    if (typeof resize === 'function') resize();
  }
  /** Bind collapse/expand buttons and persistent state for a workspace sidebar. */
  function bindSidePanel(cls, storageKey, collapseId, expandId) {
    var colBtn = $(collapseId), expBtn = $(expandId);
    if (!shellEl || !colBtn || !expBtn || isEmbed) return;
    function apply(open, moveFocus) {
      shellEl.classList.toggle(cls, !open);
      colBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      expBtn.hidden = open;
      if (moveFocus) (open ? colBtn : expBtn).focus();
      syncLayoutAfterPanel();
      requestAnimationFrame(syncLayoutAfterPanel);
    }
    function setOpen(open) {
      try { localStorage.setItem(storageKey, open ? '1' : '0'); } catch (e) {}
      apply(open, true);
    }
    colBtn.addEventListener('click', function () { setOpen(false); });
    expBtn.addEventListener('click', function () { setOpen(true); });
    var saved = '1';
    try { saved = localStorage.getItem(storageKey); } catch (e) {}
    apply(saved !== '0', false);
  }
  bindSidePanel('no-left', 'nx_left_open', 'btn-left-collapse', 'btn-left-expand');
  bindSidePanel('no-right', 'nx_right_open', 'btn-right-collapse', 'btn-right-expand');

  /* ---------------- first paint ---------------- */
  var wfBtn = $('btn-waveform'), wfPanel = $('wf-panel');
  if (wfPanel) new MutationObserver(function () { wfBtn.setAttribute('aria-pressed', wfPanel.classList.contains('wf-open') ? 'true' : 'false'); resize(); }).observe(wfPanel, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('load', function () {
    var tt = document.querySelector('.cp-mode-btn[data-mode="truthtable"]'); if (tt) tt.click();
    var hasSeq = typeof gates !== 'undefined' && gates.some(function (g) { return g.type === 'CLOCK' || (typeof FF_TYPES !== 'undefined' && FF_TYPES.has(g.type)); });
    if (isDesktop() && hasSeq && window.WF && wfPanel && !wfPanel.classList.contains('wf-open')) WF.show();
    updateLogUI(savedLogPref !== '0');
    resize(); log('Circuit initialized', 'ok'); refresh();
    if (typeof gates !== 'undefined' && gates.length && typeof fitView === 'function') {
      requestAnimationFrame(fitView);
    }
  });
})();
