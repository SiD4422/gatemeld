/* app.js — Main controller: auth guard, circuit save/load, undo/redo, clock, events */

// ===== AUTH GUARD =====
// Default first-time visitors on / directly to Guest so the simulator, deep links, and PWA open without a login wall (Sign in remains available in the nav bar).
if (!sessionStorage.getItem('lf_user')) sessionStorage.setItem('lf_user', 'Guest');
const currentUser = sessionStorage.getItem('lf_user');
const _userNameEl = document.getElementById('user-name'); if (_userNameEl) _userNameEl.textContent = currentUser || '';
const _logoutBtn = document.getElementById('btn-logout');
if (_logoutBtn) _logoutBtn.addEventListener('click', () => {
  const go = () => { sessionStorage.removeItem('lf_user'); sessionStorage.removeItem('lf_cloud'); window.location.replace('login.html'); };
  if (window.NXCloud && NXCloud.enabled) NXCloud.signOut().then(go, go); else go();
});

// ===== STATE =====
let gates       = [];
let connections = [];
let selected    = null;
let nextId      = 1;
window._conns   = connections; // used by canvas.js for pin value lookup

let dragging    = null;
let dragOffset  = { x:0, y:0 };
let pendingWire = null;
let isPanning   = false;
let panStart    = { x:0, y:0 };

// ===== MULTI-SELECT STATE =====
let multiSelected = new Set();   // ids of gates in a rubber-band / shift-click group

function clearMultiSelect() {
  multiSelected = new Set();
  const pkgBtn = document.getElementById('btn-package-ic');
  if (pkgBtn) pkgBtn.disabled = true;
}

function updatePackageBtn() {
  const pkgBtn = document.getElementById('btn-package-ic');
  if (!pkgBtn) return;
  pkgBtn.disabled = multiSelected.size < 1;
}

const view = { zoom:1, panX:0, panY:0 };

const undoStack = [], redoStack = [];
let clockOn     = false;
let clockTimer  = null;
const CLOCK_MS  = 500;

let sigVals = {};

// ===== DOM =====
const mainCanvas = document.getElementById('main-canvas');
const ctx        = mainCanvas.getContext('2d');
const miniCanvas = document.getElementById('mini-canvas');
const mCtx       = miniCanvas.getContext('2d');
const statusEl   = document.getElementById('status-msg');
const clockBadge = document.getElementById('clock-badge');
const zLabel     = document.getElementById('z-label');
const propArea   = document.getElementById('prop-area')   || { innerHTML:'' };
const ttWrap     = document.getElementById('tt-wrap')     || { innerHTML:'' };
const ttType     = document.getElementById('tt-type')     || { textContent:'' };

// ===== RESIZE =====
let _dpr = 1;
function resize() {
  const wrap = document.getElementById('canvas-area');
  _dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));   // crisp lines on HiDPI screens
  mainCanvas.width  = Math.round(wrap.clientWidth  * _dpr);
  mainCanvas.height = Math.round(wrap.clientHeight * _dpr);
  miniCanvas.width  = Math.round(140 * _dpr); miniCanvas.height = Math.round(88 * _dpr);
  render();
}
window.addEventListener('resize', resize);

// ===== COORD TRANSFORM =====
function s2w(sx, sy) { return { x:(sx-view.panX)/view.zoom, y:(sy-view.panY)/view.zoom }; }
function w2s(wx, wy) { return { x:wx*view.zoom+view.panX, y:wy*view.zoom+view.panY }; }
function getPos(e) {
  const r=mainCanvas.getBoundingClientRect();
  const cl=e.touches?e.touches[0]:e;
  return s2w(cl.clientX-r.left, cl.clientY-r.top);
}

// ===== SIMULATE =====
function simulate() {
  window._conns = connections;
  sigVals = simulateCircuit(gates, connections);
  if (typeof WF !== 'undefined') WF.push(sigVals, gates);
  if (typeof CodePanel !== 'undefined') CodePanel.push();
}

// ===== RENDER =====
function render() {
  const W=mainCanvas.clientWidth, H=mainCanvas.clientHeight;
  ctx.setTransform(_dpr,0,0,_dpr,0,0);
  ctx.clearRect(0,0,W,H);
  if (window.NXUI && NXUI.afterRender) NXUI.afterRender(view);
  ctx.save();
  ctx.translate(view.panX, view.panY);
  ctx.scale(view.zoom, view.zoom);

    // Performance: one id lookup per frame (was gates.find() twice per wire = O(wires x gates)) and skip what is off-screen.
  // Drawing only — nothing here changes the circuit or the simulation.
  const byId=new Map(); for(let i=0;i<gates.length;i++) byId.set(gates[i].id,gates[i]);
  const M=120/view.zoom, vx0=-view.panX/view.zoom-M, vy0=-view.panY/view.zoom-M, vx1=(W-view.panX)/view.zoom+M, vy1=(H-view.panY)/view.zoom+M;

  // wires
  connections.forEach(c=>{
    const fg=byId.get(c.fromId), tg=byId.get(c.toId);
    if(!fg||!tg) return;
    const fp=getOutputPins(fg)[c.fromPin??0], tp=getInputPins(tg)[c.toPin??0];
    if(!fp||!tp) return;
    if((fp.x<vx0&&tp.x<vx0)||(fp.x>vx1&&tp.x>vx1)||(fp.y<vy0&&tp.y<vy0)||(fp.y>vy1&&tp.y>vy1)) return;   // wire entirely off one side of the view
    const fv=sigVals[fg.id]?.[c.fromPin??0]??0;
    drawWire(ctx, fp.x,fp.y, tp.x,tp.y, fv);
  });

  // pending wire
  if(pendingWire && pendingWire._mouse) {
        const fg=byId.get(pendingWire.gateId);
    if(fg) {
      const fp=getOutputPins(fg)[pendingWire.pinIdx??0];
      if(fp) drawPendingWire(ctx, fp.x,fp.y, pendingWire._mouse.x, pendingWire._mouse.y);
    }
  }

  // gates
  gates.forEach(g => { const d=GATE_DEFS[g.type]; if(d && (g.x+d.w<vx0||g.x>vx1||g.y+d.h<vy0||g.y>vy1) && g.id!==selected) return; drawGate(ctx, g, sigVals, selected); });

  // multi-select highlight overlay
  if (multiSelected.size > 0) {
    ctx.save();
    ctx.strokeStyle = '#8b5cf6'; ctx.lineWidth = 1.5;
    ctx.setLineDash([5,3]);
    multiSelected.forEach(id => {
      const mg = byId.get(id); if (!mg) return;
      const md = GATE_DEFS[mg.type]; if (!md) return;
      ctx.strokeRect(mg.x - 4, mg.y - 4, md.w + 8, md.h + 8);
    });
    ctx.setLineDash([]);
    ctx.restore();
  }

  ctx.restore();
  mCtx.setTransform(_dpr,0,0,_dpr,0,0);
  drawMinimap(mCtx, gates, connections, sigVals, view, W, H, 140, 88);
}

// ===== UNDO/REDO =====
function snapshot() {
  undoStack.push(JSON.stringify({ gates, connections, nextId }));
  if(undoStack.length>80) undoStack.shift();
  redoStack.length=0;
}
function undo() {
  if(!undoStack.length) return;
  redoStack.push(JSON.stringify({ gates, connections, nextId }));
  apply(JSON.parse(undoStack.pop()));
}
function redo() {
  if(!redoStack.length) return;
  undoStack.push(JSON.stringify({ gates, connections, nextId }));
  apply(JSON.parse(redoStack.pop()));
}
function apply(s) {
  gates=s.gates; connections=s.connections; nextId=s.nextId;
  window._conns=connections; selected=null; clearMultiSelect();
  simulate(); render(); updateProps(); renderCircuitTruthTable();
}

// ===== SAFE LOADING =====
// Every circuit that comes from outside the running app (file, share link, saved circuit, template store, K-Map)
// is validated by NXCircuit.sanitize before it touches the live state; if drawing it still fails we roll back.
function loadCircuitSafely(raw, opts) {
  opts = opts || {};
  const extraDefs = (window.CustomIC && CustomIC.extraDefs) ? CustomIC.extraDefs() : {};
  const r = NXCircuit.sanitize(raw, GATE_DEFS, extraDefs);
  if (!r.ok) return r;
  const prev = { gates, connections, nextId, selected };
  try {
    if (opts.snapshot) snapshot();
    gates = r.circuit.gates; connections = r.circuit.connections; nextId = r.circuit.nextId;
    window._conns = connections; selected = null; clearMultiSelect();
    if (typeof WF !== 'undefined' && WF.reset) WF.reset();
    simulate(); render(); updateProps(); renderCircuitTruthTable();
    if (opts.fit) { requestAnimationFrame(fitView); setTimeout(fitView, 60); }
    if (typeof CodePanel !== 'undefined') CodePanel.push();
    return r;
  } catch (e) {
    console.error('Circuit could not be displayed', e);
    gates = prev.gates; connections = prev.connections; nextId = prev.nextId; selected = prev.selected; window._conns = connections;
    if (opts.snapshot && undoStack.length) undoStack.pop();
    try { simulate(); render(); updateProps(); } catch (_) {}
    return { ok: false, error: 'This circuit could not be displayed.' };
  }
}

// ===== BRIDGE for the challenge page (the editor's state is in top-level `let`s, which are not window properties) =====
window.NXEditor = {
  getCircuit() {
    return { gates: gates.map(g => { const o = { id: g.id, type: g.type, x: g.x, y: g.y, label: g.label || '', value: g.type === 'INPUT' ? (g.value ? 1 : 0) : 0 }; if (g.type === 'T_FF' && g.fallingEdge) o.fallingEdge = true; return o; }),
             connections: connections.map(c => ({ fromId: c.fromId, fromPin: c.fromPin || 0, toId: c.toId, toPin: c.toPin || 0 })), nextId };
  },
  load(circuit, opts) { return loadCircuitSafely(circuit, Object.assign({ fit: true }, opts || {})); }
};

// ===== STATUS =====
function setStatus(msg) { statusEl.textContent = msg; }

// ===== PROPERTIES PANEL =====
function updateProps() {
  if(!selected) {
    propArea.innerHTML = '<div class="prop-empty">Select a gate<br>to inspect properties</div>';
    ttType.textContent = ''; ttWrap.innerHTML = ''; return;
  }
  const g=gates.find(g=>g.id===selected);
  if(!g) return;
  const def=GATE_DEFS[g.type];
  const outVals=sigVals[g.id]??[0];
  const out0=outVals[0]??0;

  let html=`<div class="prop-sec"><div class="prop-sec-title">Gate</div>
    <div class="prop-row"><span class="prop-lbl">Type</span><span class="prop-val">${g.type}</span></div>
    <div class="prop-row"><span class="prop-lbl">ID</span><span class="prop-val">#${g.id}</span></div>
    <div class="prop-row"><span class="prop-lbl">Inputs</span><span class="prop-val">${def.inputs}</span></div>
    <div class="prop-row"><span class="prop-lbl">Position</span><span class="prop-val">(${Math.round(g.x)}, ${Math.round(g.y)})</span></div>
  </div>`;

  if(g.type==='INPUT') {
    html+=`<div class="prop-sec"><div class="prop-sec-title">Control</div>
      <div class="prop-row"><span class="prop-lbl">Value</span><span class="prop-val ${g.value?'hi':'lo'}">${g.value}</span></div>
      <button class="toggle-btn ${g.value?'hi-btn':'lo-btn'}" id="prop-tog">
        ${g.value?'● HIGH (1) → click LOW':'○ LOW (0) → click HIGH'}
      </button>
      <div style="margin-top:8px"><div class="prop-sec-title">Label</div>
        <input class="prop-input" id="prop-lbl-inp" value="${escHtml(g.label||'')}" placeholder="A, B, Cin…"/>
      </div>
    </div>`;
  }
  if(g.type==='OUTPUT'||g.type==='LED') {
    const iv=sigVals['in_'+g.id]??0;
    html+=`<div class="prop-sec"><div class="prop-sec-title">Signal</div>
      <div class="prop-row"><span class="prop-lbl">Input</span><span class="sig-badge ${iv?'hi':'lo'}">${iv?'HIGH':'LOW'}</span></div>
      <div style="margin-top:8px"><div class="prop-sec-title">Label</div>
        <input class="prop-input" id="prop-lbl-inp" value="${escHtml(g.label||'')}" placeholder="Sum, Cout…"/>
      </div>
    </div>`;
  }
  if(!['INPUT','OUTPUT','LED','CLOCK'].includes(g.type)) {
    html+=`<div class="prop-sec"><div class="prop-sec-title">Output</div>
      <div class="prop-row"><span class="prop-lbl">Q / Out</span><span class="sig-badge ${out0?'hi':'lo'}">${out0?'HIGH':'LOW'}</span></div>`;
    if(def.outputs===2){const v1=outVals[1]??1; html+=`<div class="prop-row"><span class="prop-lbl">Q̄</span><span class="sig-badge ${v1?'hi':'lo'}">${v1?'HIGH':'LOW'}</span></div>`; }
    html+=`</div>`;
  }
  if(['SR_FF','D_FF','JK_FF','T_FF'].includes(g.type)) {
    html+=`<div class="prop-sec"><div class="prop-sec-title">FF State</div>
      <div class="prop-row"><span class="prop-lbl">Q</span><span class="prop-val ${(g.q??0)?'hi':'lo'}">${g.q??0}</span></div>
      <div class="prop-row"><span class="prop-lbl">Q̄</span><span class="prop-val ${(g.nq??1)?'hi':'lo'}">${g.nq??1}</span></div>
    </div>`;
  }

  propArea.innerHTML = html;

  const tog=document.getElementById('prop-tog');
  if(tog) tog.addEventListener('click',()=>{ snapshot(); g.value=g.value?0:1; simulate();render();updateProps();setStatus(`Input #${g.id} → ${g.value}`); });
  const li=document.getElementById('prop-lbl-inp');
  if(li) li.addEventListener('input',e=>{g.label=e.target.value;render();});

  // Gate truth table
  const rows=buildTruthTable(g.type);
  if(rows){ ttType.textContent='('+g.type+')'; ttWrap.innerHTML=renderTruthTable(g.type); }
  else { ttType.textContent=''; ttWrap.innerHTML=''; }

  // Circuit truth table
  renderCircuitTruthTable();

  // Refresh inspector panel and gate truth table if open
  if(typeof CodePanel!=='undefined' && CodePanel.refreshInspector) CodePanel.refreshInspector();
  if(typeof CodePanel!=='undefined' && CodePanel.refreshGateTT)    CodePanel.refreshGateTT();
}

// ===== MOUSE EVENTS =====
function screenPinHit(e, type) {
  const pos = getPos(e);
  const hitR = (window._nxTouch ? PIN_HIT * 1.5 : PIN_HIT) / view.zoom;   // bigger pin targets for fingers
  for(const g of [...gates].reverse()) {
    const pins = type==='out' ? getOutputPins(g) : getInputPins(g);
    for(const p of pins) {
      if(Math.hypot(pos.x - p.x, pos.y - p.y) < hitR) return {g, p};
    }
  }
  return null;
}

mainCanvas.addEventListener('mousedown', e=>{
  if(e.button===1||(e.button===0&&e.altKey)){
    isPanning=true; _panClient0=null; mainCanvas.style.cursor='grabbing';
    panStart={x:e.clientX-view.panX, y:e.clientY-view.panY}; return;
  }
  const pos=getPos(e);

  // ── Active wire: complete or redirect ──
  if(pendingWire){
    const inHit=screenPinHit(e,'in');
    if(inHit){
      if(inHit.g.id!==pendingWire.gateId){
        snapshot();
        connections=connections.filter(c=>!(c.toId===inHit.g.id&&c.toPin===inHit.p.idx));
        connections.push({fromId:pendingWire.gateId,fromPin:pendingWire.pinIdx,toId:inHit.g.id,toPin:inHit.p.idx});
        window._conns=connections;
        setStatus('Connected!');
      }
      pendingWire=null; mainCanvas.style.cursor='';
      simulate();render();updateProps();renderCircuitTruthTable(); return;
    }
    const outHit2=screenPinHit(e,'out');
    if(outHit2){
      pendingWire={gateId:outHit2.g.id, pinIdx:outHit2.p.idx, _mouse:pos};
      mainCanvas.style.cursor='crosshair'; return;
    }
    pendingWire=null; mainCanvas.style.cursor=''; render(); return;
  }

  // ── Check output pin — starts a wire ──
  const outHit=screenPinHit(e,'out');
  if(outHit){
    pendingWire={gateId:outHit.g.id, pinIdx:outHit.p.idx, _mouse:pos};
    mainCanvas.style.cursor='crosshair';
    setStatus('Click an input pin to connect — Esc to cancel'); return;
  }

  // ── Click input pin with no pending wire → remove connected wire ──
  const inHit=screenPinHit(e,'in');
  if(inHit){
    const existing=connections.find(c=>c.toId===inHit.g.id&&c.toPin===inHit.p.idx);
    if(existing){
      snapshot();
      connections=connections.filter(c=>!(c.toId===inHit.g.id&&c.toPin===inHit.p.idx));
      window._conns=connections;
      setStatus('Wire removed');
      simulate();render();updateProps();renderCircuitTruthTable(); return;
    }
  }

  // ── Gate body — select + prepare drag (don't start drag until mousemove) ──
  const g=[...gates].reverse().find(g=>hitGate(pos.x,pos.y,g));
  if(g){
    const nearPin = screenPinHit(e,'in') || screenPinHit(e,'out');
    // ── Shift+click: include prior selected gate if starting a group, then toggle clicked gate ──
    if (e.shiftKey) {
      if (multiSelected.size === 0 && selected && selected !== g.id) {
        const prevGate = gates.find(x => x.id === selected);
        if (prevGate) multiSelected.add(prevGate.id);
      }
      if (multiSelected.has(g.id)) multiSelected.delete(g.id);
      else multiSelected.add(g.id);
      selected = g.id;
      updatePackageBtn();
      render(); updateProps(); return;
    }
    selected=g.id;
    clearMultiSelect();
    dragging=g; dragOffset={x:pos.x-g.x,y:pos.y-g.y};
    _dragStartPos={x:pos.x,y:pos.y};
    _didDrag=false;
    _toggleOnUp = (g.type==='INPUT' && !nearPin) ? g.id : null;   // toggled on release, only if it was a click (not a drag)
    simulate();render();updateProps();renderCircuitTruthTable();
  } else {
    selected=null;
    clearMultiSelect();
    isPanning=true;
    _panClient0=(e.button===0&&!e.altKey)?{x:e.clientX,y:e.clientY}:null;
    mainCanvas.style.cursor=(window.NXUI&&NXUI.selectedChipType)?'crosshair':'grabbing';
    panStart={x:e.clientX-view.panX, y:e.clientY-view.panY};
    simulate();render();updateProps();
  }
});

let _toggleOnUp = null; // INPUT id to toggle when the press ends without a drag
let _didDrag = false; // track if gate actually moved during drag
let _dragStartPos = null; // world pos where drag started
let _panClient0 = null; // client pos where empty-canvas press started (for click-to-place palette gate)
const DRAG_THRESHOLD = 4; // world units before drag activates

mainCanvas.addEventListener('mousemove', e=>{
  if(isPanning){
    view.panX=e.clientX-panStart.x; view.panY=e.clientY-panStart.y; render(); return;
  }
  const pos=getPos(e);
  if(dragging){
    // Only start moving once mouse has crossed threshold
    if(!_didDrag && _dragStartPos){
      const dist = Math.hypot(pos.x - _dragStartPos.x, pos.y - _dragStartPos.y);
      if(dist < DRAG_THRESHOLD / view.zoom) return; // not moved enough yet
    }
    const nx=snapV(pos.x-dragOffset.x), ny=snapV(pos.y-dragOffset.y);
    if(!_didDrag) snapshot();   // state *before* the move, so Undo puts the gate back
    _didDrag=true;
    dragging.x=nx; dragging.y=ny;
    render();   /* moving a gate changes positions only, not logic: no re-simulation per mouse-move (also keeps the timing diagram free of fake ticks) */
  }
  else if(pendingWire){ pendingWire._mouse=pos; render(); }
  else {
    const hovered=[...gates].reverse().find(g=>hitGate(pos.x,pos.y,g));
    const pinHit=screenPinHit(e,'out')||screenPinHit(e,'in');
    if(!hovered&&!pinHit) mainCanvas.style.cursor='grab';
    else mainCanvas.style.cursor=pinHit?'crosshair':'default';
  }
});

function endPointer(e){
  if(dragging && _didDrag && window.CodePanel && CodePanel.push) CodePanel.push();   // refresh code/JSON panel once, with the final position
  if(dragging && !_didDrag && _toggleOnUp===dragging.id){
    snapshot(); dragging.value=dragging.value?0:1;
    setStatus(`Input ${dragging.label||('#'+dragging.id)} set to ${dragging.value}`);
    simulate();render();updateProps();renderCircuitTruthTable();
  } else if(e && isPanning && _panClient0 && Math.hypot(e.clientX-_panClient0.x, e.clientY-_panClient0.y)<5 && window.NXUI && NXUI.selectedChipType && NXUI.placeGateAt){
    const pos=getPos(e);
    NXUI.placeGateAt(NXUI.selectedChipType, pos.x, pos.y, !!e.shiftKey);
  }
  _toggleOnUp=null; dragging=null; isPanning=false; _didDrag=false; _dragStartPos=null; _panClient0=null;
  if(!pendingWire) mainCanvas.style.cursor='';
}
mainCanvas.addEventListener('mouseup', e=>endPointer(e));
window.addEventListener('mouseup', ()=>{ if(dragging||isPanning) endPointer(null); }); // released outside the canvas

mainCanvas.addEventListener('wheel', e=>{
  e.preventDefault();
  const r=mainCanvas.getBoundingClientRect();
  const mx=e.clientX-r.left, my=e.clientY-r.top;
  const delta=e.deltaY>0?0.88:1.12;
  const nz=Math.max(0.2,Math.min(3.5,view.zoom*delta));
  view.panX=mx-(mx-view.panX)*(nz/view.zoom);
  view.panY=my-(my-view.panY)*(nz/view.zoom);
  view.zoom=nz; zLabel.textContent=Math.round(nz*100)+'%'; render();
},{passive:false});

window.addEventListener('keydown', e=>{
  if(e.key==='Escape'){ pendingWire=null; if(window.NXUI&&NXUI.clearChipSelection) NXUI.clearChipSelection(); mainCanvas.style.cursor=''; render(); }
  if((e.ctrlKey||e.metaKey)&&e.key==='z'&&!e.shiftKey){ e.preventDefault();undo(); }
  if((e.ctrlKey||e.metaKey)&&(e.key==='y'||(e.shiftKey&&e.key==='z'))){ e.preventDefault();redo(); }
  if((e.key==='Delete'||e.key==='Backspace')&&selected&&document.activeElement===document.body) deleteSelected();
});

// ===== DRAG FROM PANEL =====
document.querySelectorAll('.chip').forEach(chip=>{
  chip.addEventListener('dragstart', e=>e.dataTransfer.setData('gate-type', chip.dataset.type));
});
document.getElementById('canvas-area').addEventListener('dragover', e=>e.preventDefault());
document.getElementById('canvas-area').addEventListener('drop', e=>{
  e.preventDefault();
  const type=e.dataTransfer.getData('gate-type');
  if(!type||!GATE_DEFS[type]) return;
  const r=mainCanvas.getBoundingClientRect();
  const pos=s2w(e.clientX-r.left, e.clientY-r.top);
  const def=GATE_DEFS[type];
  snapshot();
  gates.push({id:nextId++,type,x:snapV(pos.x-def.w/2),y:snapV(pos.y-def.h/2),value:0,clockVal:0,q:0,nq:1,prevClk:0,label:''});
  simulate();render(); setStatus(type+' added');
});

// ===== TOOLBAR =====
function deleteSelected(){
  if(!selected) return; snapshot();
  connections=connections.filter(c=>c.fromId!==selected&&c.toId!==selected);
  gates=gates.filter(g=>g.id!==selected); window._conns=connections;
  selected=null; clearMultiSelect(); simulate();render();updateProps(); setStatus('Deleted');
}
document.getElementById('btn-delete').addEventListener('click', deleteSelected);
document.getElementById('btn-undo').addEventListener('click', undo);
document.getElementById('btn-redo').addEventListener('click', redo);

// ===== PACKAGE AS IC =====
function doPackageIC() {
  const ids = Array.from(multiSelected.size > 0 ? multiSelected : (selected ? [selected] : []));
  if (ids.length < 1) { alert('Select at least one gate to package as an IC.'); return; }
  const name = prompt('Name your custom IC:', 'MyIC');
  if (!name || !name.trim()) return;
  if (!window.CustomIC) { alert('Custom IC module not loaded.'); return; }
  const result = CustomIC.package(ids, gates, connections, name.trim(), nextId);
  if (result.error) { alert(result.error); return; }
  snapshot();
  gates       = result.gates;
  connections = result.connections;
  nextId      = result.nextId;
  window._conns = connections;
  selected = result.newGate.id;
  clearMultiSelect();
  renderCustomICList();
  const catCustom = document.getElementById('cat-custom'); if (catCustom) catCustom.open = true;
  simulate(); render(); updateProps();
  setStatus('IC "' + name.trim() + '" created and placed on canvas.');
}
const pkgIcBtn = document.getElementById('btn-package-ic');
if (pkgIcBtn) pkgIcBtn.addEventListener('click', doPackageIC);
document.getElementById('btn-new').addEventListener('click', ()=>{
  if(gates.length&&!confirm('Start new circuit? Unsaved changes will be lost.')) return;
  snapshot(); gates=[];connections=[];selected=null;nextId=1;window._conns=[];clearMultiSelect();
  if (typeof WF !== 'undefined' && WF.reset) WF.reset();
  simulate();render();updateProps(); setStatus('New circuit');
});

// Export JSON
document.getElementById('btn-export').addEventListener('click', ()=>{
  const blob=new Blob([JSON.stringify({gates,connections,nextId},null,2)],{type:'application/json'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='circuit.json'; a.click();
  setStatus('Exported circuit.json');
});
// Import JSON
document.getElementById('btn-import').addEventListener('click', ()=>document.getElementById('file-input').click());
document.getElementById('file-input').addEventListener('change', e=>{
  const f=e.target.files[0]; if(!f) return;
  if(f.size>3*1024*1024){ alert('That file is too large to be a circuit (limit 3 MB).'); e.target.value=''; return; }
  const reader=new FileReader();
  reader.onload=ev=>{
    let d;
    try{ d=JSON.parse(ev.target.result); }catch{ alert('Invalid circuit file: it is not valid JSON.'); return; }
    const r=loadCircuitSafely(d,{snapshot:true,fit:true});
    if(!r.ok){ alert('Could not import this file: '+r.error); return; }
    setStatus('Imported: '+f.name+(r.warnings.length?' ('+r.warnings.join(' ')+')':''));
  };
  reader.readAsText(f); e.target.value='';
});

// Zoom controls
document.getElementById('z-in').addEventListener('click',  ()=>setZoom(view.zoom*1.2));
document.getElementById('z-out').addEventListener('click', ()=>setZoom(view.zoom*0.82));
document.getElementById('z-fit').addEventListener('click', fitView);
function setZoom(z){
  view.zoom=Math.max(0.2,Math.min(3.5,z));
  zLabel.textContent=Math.round(view.zoom*100)+'%'; render();
}
function fitView(){
  if(!gates.length) return;
  const W=mainCanvas.clientWidth,H=mainCanvas.clientHeight;
  if(!W||!H) return;
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  gates.forEach(g=>{const def=GATE_DEFS[g.type];minX=Math.min(minX,g.x-16);minY=Math.min(minY,g.y-10);maxX=Math.max(maxX,g.x+def.w+16);maxY=Math.max(maxY,g.y+def.h+18);});
  const pad=Math.min(56,Math.max(20,Math.round(Math.min(W,H)*0.11)));
  const bw=maxX-minX+pad*2,bh=maxY-minY+pad*2;
  const z=Math.max(0.2,Math.min(2.2,Math.min(W/bw,H/bh)));
  view.zoom=z; view.panX=(W-(maxX+minX)*z)/2; view.panY=(H-(maxY+minY)*z)/2;
  zLabel.textContent=Math.round(z*100)+'%'; render();
}

// Clock
document.getElementById('btn-clock').addEventListener('click', ()=>{
  clockOn=!clockOn;
  if(clockOn){
    clockBadge.className='clk-on';
    document.getElementById('btn-clock').textContent='Stop'; document.getElementById('btn-clock').setAttribute('aria-pressed','true');
    if(window.WF&&window.innerWidth>820){var wp=document.getElementById('wf-panel');if(wp&&!wp.classList.contains('wf-open'))WF.show();}
    clockTimer=setInterval(()=>{
      gates.forEach(g=>{if(g.type==='CLOCK') g.clockVal=g.clockVal?0:1;});
      simulate();render();updateProps();
    }, CLOCK_MS);
    setStatus('Clock running');
  } else {
    clearInterval(clockTimer); clockBadge.className='clk-off';
    document.getElementById('btn-clock').textContent='Clock'; document.getElementById('btn-clock').setAttribute('aria-pressed','false');
    setStatus('Clock stopped');
  }
});

// Templates (built-in)
document.querySelectorAll('.tmpl-btn').forEach(btn=>{
  btn.addEventListener('click',()=>{
    const t=TEMPLATES[btn.dataset.tmpl]; if(!t) return;
    if(gates.length&&!confirm(`Load "${t.name}"? Current circuit will be replaced.`)) return;
    snapshot();
    gates=t.gates.map(g=>({...g,clockVal:0,q:0,nq:1,prevClk:0}));
    connections=t.connections.map(c=>({...c}));
    nextId=gates.reduce((m,g)=>Math.max(m,g.id),0)+1;
    window._conns=connections; selected=null; clearMultiSelect();
    if (typeof WF !== 'undefined' && WF.reset) WF.reset();
    simulate();render();updateProps();renderCircuitTruthTable();
    requestAnimationFrame(fitView); setTimeout(fitView,60);
    setStatus('Template: '+t.name);
  });
});

// ===== CIRCUIT TRUTH TABLE =====
function renderCircuitTruthTable() {
  // ctt-wrap removed from index.html — truth table now lives in CodePanel
  // Just push to CodePanel so the Truth tab refreshes
  if (typeof CodePanel !== 'undefined') CodePanel.push();
}
// ===== CUSTOM IC PANEL =====
function renderCustomICList() {
  const wrap = document.getElementById('custom-ic-list');
  if (!wrap || !window.CustomIC) return;
  const all = CustomIC.getAll();
  const badge = document.getElementById('ic-count');
  if (badge) badge.textContent = all.length;
  if (!all.length) {
    wrap.innerHTML = '<div class="utmpl-empty">No custom ICs yet.<br>Select gates and click<br>"&#x29e1; Package IC".</div>';
    return;
  }
  wrap.innerHTML = all.map((ic, i) => `
    <div class="utmpl-item">
      <span class="utmpl-name" title="${escHtml(ic.name)}">${escHtml(ic.name)}</span>
      <div class="utmpl-btns">
        <button class="utmpl-btn load chip" data-type="${escHtml(ic.id)}" data-ic-place="${i}" draggable="true" title="Place on canvas">&#x25b6;</button>
        <button class="utmpl-btn del"  data-ic-del="${i}" title="Delete IC">&#x2715;</button>
      </div>
    </div>`).join('');

  wrap.querySelectorAll('[data-ic-place]').forEach(btn => btn.addEventListener('click', () => {
    const ic = CustomIC.getAll()[+btn.dataset.icPlace]; if (!ic) return;
    if (!GATE_DEFS[ic.id]) GATE_DEFS[ic.id] = ic.def;
    if (window.NXUI && typeof NXUI.placeGate === 'function') {
      NXUI.placeGate(ic.id);
    } else {
      snapshot();
      gates.push({ id: nextId++, type: ic.id, x: 100, y: 100, label: ic.name, value:0, clockVal:0, q:0, nq:1, prevClk:0 });
      simulate(); render();
    }
    setStatus('Placed IC: ' + ic.name);
  }));

  wrap.querySelectorAll('.chip[data-type]').forEach(chip => {
    chip.addEventListener('dragstart', e => e.dataTransfer.setData('gate-type', chip.dataset.type));
  });

  wrap.querySelectorAll('[data-ic-del]').forEach(btn => btn.addEventListener('click', () => {
    const list2 = CustomIC.getAll();
    const ic = list2[+btn.dataset.icDel]; if (!ic) return;
    if (!confirm(`Delete IC "${ic.name}"? Existing uses on canvas will be invalid.`)) return;
    CustomIC.deleteById(ic.id);
    renderCustomICList();
    setStatus('IC deleted: ' + ic.name);
  }));
}

// ===== USER TEMPLATES =====
function getUserTemplateStore() {
  return JSON.parse(localStorage.getItem('lf_user_templates_'+currentUser)||'[]');
}
function setUserTemplateStore(list) {
  localStorage.setItem('lf_user_templates_'+currentUser, JSON.stringify(list));
}
function renderUserTemplates() {
  const list  = getUserTemplateStore();
  const wrap  = document.getElementById('user-tmpl-list');
  if (!wrap) return;
  if (!list.length) {
    wrap.innerHTML = '<div class="utmpl-empty">No saved templates yet.<br>Build a circuit and click<br>"+ Save".</div>'; return;
  }
  wrap.innerHTML = list.map((t,i)=>`
    <div class="utmpl-item">
      <span class="utmpl-name" title="${escHtml(t.name)}">${escHtml(t.name)}</span>
      <div class="utmpl-btns">
        <button class="utmpl-btn load" data-i="${i}">▶</button>
        <button class="utmpl-btn del"  data-i="${i}">✕</button>
      </div>
    </div>`).join('');
  wrap.querySelectorAll('.utmpl-btn.load').forEach(btn=>btn.addEventListener('click',()=>{
    const t=getUserTemplateStore()[+btn.dataset.i]; if(!t) return;
    if(gates.length&&!confirm(`Load "${t.name}"?`)) return;
    const r=loadCircuitSafely({gates:t.gates,connections:t.connections},{snapshot:true,fit:true});
    if(!r.ok){ alert('This saved template is damaged and could not be loaded: '+r.error); return; }
    setStatus('Loaded template: '+t.name);
  }));
  wrap.querySelectorAll('.utmpl-btn.del').forEach(btn=>btn.addEventListener('click',()=>{
    const list2=getUserTemplateStore();
    const t=list2[+btn.dataset.i];
    if(!confirm(`Delete "${t.name}"?`)) return;
    list2.splice(+btn.dataset.i,1); setUserTemplateStore(list2); renderUserTemplates();
    setStatus(`Deleted: "${t.name}"`);
  }));
}
const saveTmplBtn = document.getElementById('btn-save-tmpl');
if (saveTmplBtn) saveTmplBtn.addEventListener('click',()=>{
  if(!gates.length){ alert('Nothing to save.'); return; }
  const name=prompt('Template name:','My Circuit');
  if(!name||!name.trim()) return;
  const list=getUserTemplateStore();
  const existing=list.findIndex(t=>t.name===name.trim());
  const entry={ name:name.trim(), gates:JSON.parse(JSON.stringify(gates)), connections:JSON.parse(JSON.stringify(connections)), savedAt:new Date().toLocaleString() };
  if(existing>=0){ if(!confirm(`"${name.trim()}" exists. Overwrite?`)) return; list[existing]=entry; }
  else { list.unshift(entry); }
  setUserTemplateStore(list); renderUserTemplates();
  setStatus(`Template "${name.trim()}" saved`);
});

// ===== CIRCUIT SAVE SYSTEM (localStorage) =====
function getCircuitStore() {
  const key = 'lf_circuits_' + currentUser;
  return JSON.parse(localStorage.getItem(key)||'[]');
}
function setCircuitStore(list) {
  localStorage.setItem('lf_circuits_' + currentUser, JSON.stringify(list));
}

// Open save modal
document.getElementById('btn-save-named').addEventListener('click', ()=>{
  document.getElementById('modal-save').classList.add('open');
  document.getElementById('save-name').focus();
});
document.getElementById('save-cancel').addEventListener('click', ()=>{
  document.getElementById('modal-save').classList.remove('open');
});
document.getElementById('save-ok').addEventListener('click', ()=>{
  const name=(document.getElementById('save-name').value||'').trim();
  const desc=(document.getElementById('save-desc').value||'').trim();
  if(!name){ document.getElementById('save-name').focus(); return; }
  const store=getCircuitStore();
  const existing=store.findIndex(c=>c.name===name);
  const entry={
    name, desc,
    savedAt: new Date().toLocaleString(),
    gateCount: gates.length,
    wireCount: connections.length,
    data: JSON.stringify({gates,connections,nextId})
  };
  if(existing>=0){
    if(!confirm(`"${name}" already exists. Overwrite?`)) return;
    store[existing]=entry;
  } else {
    store.unshift(entry);
  }
  setCircuitStore(store);
  document.getElementById('modal-save').classList.remove('open');
  document.getElementById('save-name').value='';
  document.getElementById('save-desc').value='';
  setStatus(`Circuit saved: "${name}"`);
});

// Enter key in save modal
document.getElementById('save-name').addEventListener('keydown', e=>{ if(e.key==='Enter') document.getElementById('save-ok').click(); });

// Open circuits modal
document.getElementById('btn-open-saved').addEventListener('click', ()=>{
  renderCircuitsList();
  document.getElementById('modal-circuits').classList.add('open');
});
document.getElementById('circuits-close').addEventListener('click', ()=>{
  document.getElementById('modal-circuits').classList.remove('open');
});

function renderCircuitsList() {
  const store=getCircuitStore();
  const list=document.getElementById('circuits-list');
  if(!store.length){
    list.innerHTML='<div class="circuit-empty">No saved circuits yet.<br>Build something and click "Save Circuit"!</div>'; return;
  }
  list.innerHTML=store.map((c,i)=>`
    <div class="circuit-item">
      <div class="ci-info">
        <div class="ci-name">${escHtml(c.name)}</div>
        <div class="ci-desc">${escHtml(c.desc||'No description')}</div>
        <div class="ci-meta">${Number(c.gateCount)||0} gates · ${Number(c.wireCount)||0} wires · ${escHtml(c.savedAt||'')}</div>
      </div>
      <div class="ci-actions">
        <button class="ci-btn load" data-i="${i}">Load</button>
        <button class="ci-btn del"  data-i="${i}">✕</button>
      </div>
    </div>
  `).join('');
  list.querySelectorAll('.ci-btn.load').forEach(btn=>btn.addEventListener('click',()=>{
    const c=store[+btn.dataset.i];
    if(gates.length&&!confirm(`Load "${c.name}"? Unsaved changes will be lost.`)) return;
    let d; try{ d=JSON.parse(c.data); }catch{ alert('This saved circuit is damaged and could not be loaded.'); return; }
    const r=loadCircuitSafely(d,{snapshot:true,fit:true});
    if(!r.ok){ alert('This saved circuit could not be loaded: '+r.error); return; }
    document.getElementById('modal-circuits').classList.remove('open');
    setStatus(`Loaded: "${c.name}"`);
  }));
  list.querySelectorAll('.ci-btn.del').forEach(btn=>btn.addEventListener('click',()=>{
    const c=store[+btn.dataset.i];
    if(!confirm(`Delete "${c.name}"?`)) return;
    store.splice(+btn.dataset.i,1); setCircuitStore(store); renderCircuitsList();
    setStatus(`Deleted: "${c.name}"`);
  }));
}

// Close modals on overlay click
document.querySelectorAll('.modal-overlay').forEach(ov=>{
  ov.addEventListener('click',e=>{if(e.target===ov)ov.classList.remove('open');});
});

function escHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ===== SHARE VIA URL =====
function shareCircuit() {
  const state = { gates, connections, nextId };
  try {
    const url = location.origin + location.pathname + NXDeepLink.shareQuery(state);   // percent-encoded: '+', '/', '=' survive
    if (url.length > 6000) setStatus('Share link is long — some chat apps may truncate it.');
    navigator.clipboard.writeText(url).then(() => {
      setStatus('Share link copied to clipboard');
    }).catch(() => {
      prompt('Copy this share link:', url);
    });
  } catch(e) {
    setStatus('Could not generate share link.');
  }
}

const shareBtn = document.getElementById('btn-share');
if (shareBtn) shareBtn.addEventListener('click', shareCircuit);

// ===== INIT =====
resize();
(function init(){
  if (window.CustomIC && CustomIC.setUser) CustomIC.setUser(currentUser);
  gates=[]; connections=[]; nextId=1;
  window._conns=connections;

  const deep = NXDeepLink.parse(location.search);
  if (new URLSearchParams(location.search).has('circuit') || new URLSearchParams(location.search).has('tmpl')) {
    history.replaceState(null, '', location.pathname);     // never leave (possibly huge) link data in the address bar
  }

  // ── Priority 1: ?circuit= share link (old raw-base64 links and new percent-encoded links) ──
  if (deep && deep.kind === 'circuit') {
    const d = NXDeepLink.decodeCircuit(deep.b64);
    const r = d ? loadCircuitSafely(d, { fit: true }) : { ok: false, error: 'The share link is damaged.' };
    if (r.ok) {
      renderUserTemplates();
      renderCustomICList();
      setStatus('Shared circuit loaded: ' + gates.length + ' components, ' + connections.length + ' wires' + (r.warnings.length ? ' (' + r.warnings.join(' ') + ')' : ''));
      return;
    }
    setStatus('That share link could not be opened (' + r.error + ')');
  }

  // ── Priority 2: ?tmpl= (gallery / learn links). Own-property check: ids like "constructor" must not match. ──
  if (deep && deep.kind === 'tmpl' && Object.prototype.hasOwnProperty.call(TEMPLATES, deep.id)) {
    const t = TEMPLATES[deep.id];
    const r = loadCircuitSafely({ gates: t.gates, connections: t.connections }, { fit: true });
    if (r.ok) { renderUserTemplates(); renderCustomICList(); setStatus('Template loaded: ' + t.name); return; }
  }

  // ── Priority 3: K-Map export (only consumed once the user is logged in) ──
  const pending = localStorage.getItem('lf_kmap_export');
  if (pending) {
    localStorage.removeItem('lf_kmap_export');
    let d = null; try { d = JSON.parse(pending); } catch (e) {}
    const r = d ? loadCircuitSafely(d, { fit: true }) : { ok: false };
    if (r.ok) { renderUserTemplates(); renderCustomICList(); setStatus('K-Map circuit loaded: ' + gates.length + ' components, ' + connections.length + ' wires'); return; }
  }

  simulate(); render();
  renderUserTemplates();
  renderCustomICList();
  renderCircuitTruthTable();
  if (typeof CodePanel !== 'undefined') CodePanel.push();
  setStatus('Welcome, ' + currentUser + '! Drag components from the panel to start');
})();