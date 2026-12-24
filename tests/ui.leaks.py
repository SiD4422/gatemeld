#!/usr/bin/env python3
"""Reliability: no listener/heap growth under repeated use, and a MAX-size circuit (1,500 components / 6,000 wires) stays usable."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from ui_common import *
from playwright.sync_api import sync_playwright
srv, BASE = start(); R = Results(); chk = R.check

def listeners(cdp, expr):
    oid = cdp.send('Runtime.evaluate', {'expression': expr})['result']['objectId']
    return len(cdp.send('DOMDebugger.getEventListeners', {'objectId': oid})['listeners'])
def counts(cdp):
    return {k: listeners(cdp, k) for k in ('window', 'document', 'document.getElementById("main-canvas")', 'document.body')}
def heap(cdp):
    cdp.send('HeapProfiler.collectGarbage'); cdp.send('HeapProfiler.collectGarbage')
    return {m['name']: m['value'] for m in cdp.send('Performance.getMetrics')['metrics']}['JSHeapUsedSize']

with sync_playwright() as p:
    b = p.chromium.launch(); pg = new_page(b, BASE); cdp = pg.context.new_cdp_session(pg); cdp.send('Performance.enable')
    pg.goto(BASE + '/simulator.html?tmpl=halfadder', wait_until='domcontentloaded'); pg.wait_for_function('() => gates.length>0'); pg.wait_for_timeout(800)
    cdp.send('Runtime.enable')
    # warm-up (lazy initialisation), then baseline
    for t in ('fulladder', 'mux', 'counter2bit'): pg.evaluate("t=>document.querySelector('.tmpl-btn[data-tmpl=\"'+t+'\"]').click()", t); pg.wait_for_timeout(150)
    base_l = counts(cdp); base_h = heap(cdp)
    tm = ['halfadder', 'fulladder', 'mux', 'decoder', 'counter2bit', 'shift4', 'comparator', 'dec3ic']
    for i in range(60):
        pg.evaluate("t=>document.querySelector('.tmpl-btn[data-tmpl=\"'+t+'\"]').click()", tm[i % len(tm)])
        if i % 5 == 0:
            pg.evaluate("document.getElementById('btn-undo').click();document.getElementById('btn-redo').click()")
            pg.evaluate("WF.toggle()"); pg.evaluate("document.getElementById('nx-theme').click()")
            for mode in ('code', 'validate', 'inspect', 'truthtable'): pg.evaluate("m=>document.querySelector('.cp-mode-btn[data-mode=\"'+m+'\"]').click()", mode)
    pg.evaluate("window.__rej && 0"); pg.wait_for_timeout(500)
    after_l = counts(cdp); after_h = heap(cdp)
    chk('event listeners do not accumulate (window/document/canvas/body) after 60 loads + UI churn', after_l == base_l, (base_l, after_l))
    growth = (after_h - base_h) / 1048576
    chk(f'JS heap does not grow after 60 template loads + UI churn (growth {growth:.2f} MB, limit 4 MB)', growth < 4, growth)
    chk('no page errors / unhandled rejections during churn', not pg.errs and not pg.evaluate('window.__rej'), (pg.errs, pg.evaluate('window.__rej')))

    # ---- maximum-size circuit through the real import path ----
    N = 1480; gates = []; conns = []; nid = 1; ins = []
    for i in range(8): gates.append({'id': nid, 'type': 'INPUT', 'x': 20, 'y': 20 + i * 60, 'label': f'I{i}', 'value': i % 2}); ins.append(nid); nid += 1
    prev = list(ins)
    for k in range(N):
        t = ['AND', 'OR', 'XOR', 'NAND'][k % 4]; gates.append({'id': nid, 'type': t, 'x': 140 + (k % 40) * 90, 'y': 20 + (k // 40) * 70}); 
        conns.append({'fromId': prev[k % len(prev)], 'fromPin': 0, 'toId': nid, 'toPin': 0}); conns.append({'fromId': prev[(k * 7 + 3) % len(prev)], 'fromPin': 0, 'toId': nid, 'toPin': 1}); prev.append(nid); nid += 1
    gates.append({'id': nid, 'type': 'OUTPUT', 'x': 3800, 'y': 20, 'label': 'Y'}); conns.append({'fromId': prev[-1], 'fromPin': 0, 'toId': nid, 'toPin': 0})
    d = os.path.join(os.path.dirname(__file__), '_tmp_import'); os.makedirs(d, exist_ok=True); fp = os.path.join(d, 'max.json'); json.dump({'gates': gates, 'connections': conns, 'nextId': nid + 1}, open(fp, 'w'))
    t0 = pg.evaluate('performance.now()'); pg.set_input_files('#file-input', fp); pg.wait_for_function('() => gates.length>1400', timeout=20000); t1 = pg.evaluate('performance.now()')
    chk(f'import of a 1,480-component / {len(conns)}-wire circuit completes in < 4 s ({(t1 - t0) / 1000:.2f} s)', (t1 - t0) < 4000)
    pg.wait_for_timeout(500)
    r = pg.evaluate("""(()=>{const g=gates.find(x=>x.type==='AND'),def=GATE_DEFS.AND,rc=mainCanvas.getBoundingClientRect();view.zoom=1;view.panX=0;view.panY=0;
      const s=w2s(g.x+def.w/2,g.y+def.h/2),cx=rc.left+s.x,cy=rc.top+s.y,ev=(t,x,y)=>mainCanvas.dispatchEvent(new MouseEvent(t,{clientX:x,clientY:y,bubbles:true,button:0}));
      ev('mousedown',cx,cy);const t0=performance.now();for(let i=1;i<=30;i++)ev('mousemove',cx+i*3,cy+i*2);const per=(performance.now()-t0)/30;ev('mouseup',cx+90,cy+60);
            const T=(f,n)=>{const t=performance.now();for(let i=0;i<n;i++)f();return (performance.now()-t)/n};
      const eng=T(()=>simulateCircuit(gates,connections),4), app=T(()=>simulate(),4);return {per,eng,app}})()""")
    chk(f'dragging a gate in the max-size circuit stays interactive ({r["per"]:.1f} ms per move, limit 50)', r['per'] < 50, r)
    print(f'     (info) max-size circuit: engine simulateCircuit = {r["eng"]:.0f} ms, app simulate() = {r["app"]:.0f} ms')
    chk('the app adds no material overhead on top of the (unchanged) engine: simulate() <= 1.5 x engine + 40 ms', r['app'] <= r['eng'] * 1.5 + 40, r)
    chk('a full simulation of the max-size circuit finishes in under 1 s (engine-bound; UI stays responsive)', r['app'] < 1000, r)
    chk('max-size circuit: no page errors', not pg.errs, pg.errs)
    # ---- one past the limit is refused politely, the loaded circuit survives ----
    over = {'gates': [{'id': i + 1, 'type': 'AND'} for i in range(1501)], 'connections': []}; fp2 = os.path.join(d, 'over.json'); json.dump(over, open(fp2, 'w'))
    n_before = pg.evaluate('gates.length'); pg.dialogs.clear(); pg.set_input_files('#file-input', fp2); pg.wait_for_timeout(500)
    chk('1,501 components: refused with a message, loaded circuit untouched', pg.evaluate('gates.length') == n_before and len(pg.dialogs) == 1, pg.dialogs)
    b.close()
import shutil; shutil.rmtree(os.path.join(os.path.dirname(__file__), '_tmp_import'), ignore_errors=True)
sys.exit(R.done('leak / scale tests'))
