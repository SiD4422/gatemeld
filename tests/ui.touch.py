#!/usr/bin/env python3
"""Touch + pointer behaviour. Touch uses Chrome's real multi-touch input path (CDP Input.dispatchTouchEvent) at phone size.
   NOTE: this is emulation in headless Chromium, not a physical device."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from ui_common import *
from playwright.sync_api import sync_playwright
srv, BASE = start(); R = Results(); chk = R.check

def setup(b, touch=True, w=390, h=844, tmpl='halfadder'):
    pg = new_page(b, BASE, w=w, h=h, touch=touch)
    pg.goto(BASE + '/simulator.html?tmpl=' + tmpl, wait_until='domcontentloaded'); pg.wait_for_function('typeof gates!=="undefined" && gates.length>0'); pg.wait_for_timeout(500)
    pg.evaluate("document.getElementById('canvas-area').scrollIntoView()"); pg.wait_for_timeout(200)
    return pg
def scr(pg, expr):   # screen coordinates (page viewport) of a world point returned by expr -> {x,y}
    return pg.evaluate("(()=>{const w=%s;const r=mainCanvas.getBoundingClientRect();const s=w2s(w.x,w.y);return {x:r.left+s.x,y:r.top+s.y}})()" % expr)
def gate_c(pg, t, k=0): return scr(pg, "(()=>{const g=gates.filter(x=>x.type==='%s')[%d];const d=GATE_DEFS[g.type];return {x:g.x+d.w/2,y:g.y+d.h/2}})()" % (t, k))
def pin(pg, t, kind, idx, k=0): return scr(pg, "(()=>{const g=gates.filter(x=>x.type==='%s')[%d];const p=%s(g)[%d];return {x:p.x,y:p.y}})()" % (t, k, 'getOutputPins' if kind == 'out' else 'getInputPins', idx))
def tp(cdp, kind, pts): cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i + 1} for i, (x, y) in enumerate(pts)]})
def tap(cdp, x, y): tp(cdp, 'touchStart', [(x, y)]); tp(cdp, 'touchEnd', [])
def drag(cdp, x, y, dx, dy, n=8):
    tp(cdp, 'touchStart', [(x, y)])
    for i in range(1, n + 1): tp(cdp, 'touchMove', [(x + dx * i / n, y + dy * i / n)])
    tp(cdp, 'touchEnd', [])
def zoom(pg): return pg.evaluate('view.zoom')
def snapshot(pg): return pg.evaluate("JSON.stringify(gates.map(g=>[g.id,g.x,g.y,g.value]))")

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = setup(b); cdp = pg.context.new_cdp_session(pg)
    chk('phone layout: no page errors on load', not pg.errs, pg.errs)

    # --- single finger ---
    c = gate_c(pg, 'INPUT'); v0 = pg.evaluate("gates.find(g=>g.type==='INPUT').value")
    tap(cdp, c['x'], c['y']); pg.wait_for_timeout(150)
    chk('tap on an INPUT gate toggles it exactly once', pg.evaluate("gates.find(g=>g.type==='INPUT').value") == (0 if v0 else 1))
    c = gate_c(pg, 'INPUT'); v1 = pg.evaluate("gates.find(g=>g.type==='INPUT').value"); x0 = pg.evaluate("gates.find(g=>g.type==='INPUT').x")
    drag(cdp, c['x'], c['y'], 60, 40); pg.wait_for_timeout(150)
    chk('finger-dragging an INPUT gate moves it', pg.evaluate("gates.find(g=>g.type==='INPUT').x") != x0)
    chk('finger-dragging an INPUT gate does NOT toggle it', pg.evaluate("gates.find(g=>g.type==='INPUT').value") == v1)
    c = gate_c(pg, 'AND'); a0 = pg.evaluate("(g=>[g.x,g.y])(gates.find(g=>g.type==='AND'))")
    drag(cdp, c['x'], c['y'], 50, 30); pg.wait_for_timeout(150)
    chk('finger-dragging a gate moves it', pg.evaluate("(g=>[g.x,g.y])(gates.find(g=>g.type==='AND'))") != a0)
    pg.click('#btn-undo'); pg.wait_for_timeout(150)
    chk('Undo restores the touch-dragged gate in one step', pg.evaluate("(g=>[g.x,g.y])(gates.find(g=>g.type==='AND'))") == a0)

    # --- pinch / pan ---
    base_state = snapshot(pg); z0 = zoom(pg); r = pg.evaluate("(()=>{const r=mainCanvas.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
    cx, cy = r
    tp(cdp, 'touchStart', [(cx - 40, cy), (cx + 40, cy)])
    for i in range(1, 9): tp(cdp, 'touchMove', [(cx - 40 - 12 * i, cy), (cx + 40 + 12 * i, cy)])
    tp(cdp, 'touchEnd', []); pg.wait_for_timeout(150)
    z1 = zoom(pg)
    chk('pinch-out zooms in', z1 > z0 * 1.5, (z0, z1))
    chk('zoom label follows the pinch', pg.evaluate("document.getElementById('z-label').textContent") == f'{round(z1 * 100)}%', pg.evaluate("document.getElementById('z-label').textContent"))
    chk('pinch does not move gates or toggle inputs', snapshot(pg) == base_state)
    tp(cdp, 'touchStart', [(cx - 120, cy), (cx + 120, cy)])
    for i in range(1, 9): tp(cdp, 'touchMove', [(cx - 120 + 10 * i, cy), (cx + 120 - 10 * i, cy)])
    tp(cdp, 'touchEnd', []); pg.wait_for_timeout(150)
    chk('pinch-in zooms out', zoom(pg) < z1 * 0.8, (z1, zoom(pg)))
    chk('zoom stays within limits (0.2 - 3.5)', 0.2 <= zoom(pg) <= 3.5)
    zz = zoom(pg); pan0 = pg.evaluate('[view.panX,view.panY]')
    tp(cdp, 'touchStart', [(cx - 40, cy), (cx + 40, cy)])
    for i in range(1, 9): tp(cdp, 'touchMove', [(cx - 40 + 5 * i, cy + 4 * i), (cx + 40 + 5 * i, cy + 4 * i)])
    tp(cdp, 'touchEnd', []); pg.wait_for_timeout(150)
    pan1 = pg.evaluate('[view.panX,view.panY]')
    chk('two-finger drag pans the canvas without changing zoom', abs(zoom(pg) - zz) < 0.02 and pan1[0] - pan0[0] > 20 and pan1[1] - pan0[1] > 15, (pan0, pan1, zz, zoom(pg)))
    chk('pan gesture does not touch the circuit', snapshot(pg) == base_state)
    # --- a pinch must NEVER act on whatever the first finger landed on ---
    def fresh():
        pg.evaluate("document.querySelector('.tmpl-btn[data-tmpl=\"halfadder\"]').click()"); pg.wait_for_timeout(300)
        pg.evaluate("window._nxTouch=false;pendingWire=null"); pg.click('#z-fit'); pg.wait_for_timeout(250)
    def state(): return pg.evaluate("JSON.stringify({g:gates.map(g=>[g.id,g.x,g.y,g.value]),c:connections.map(c=>[c.fromId,c.fromPin,c.toId,c.toPin]),u:undoStack.length,p:!!pendingWire})")
    def pinch_from(first, away=(90, 0), late=False):
        x, y = first['x'], first['y']; other = (x + away[0], y + away[1])
        if late:
            tp(cdp, 'touchStart', [(x, y)]); pg.wait_for_timeout(220)               # press already forwarded to the canvas
            tp(cdp, 'touchStart', [(x, y), other])
        else: tp(cdp, 'touchStart', [(x, y), other])
        for i in range(1, 7): tp(cdp, 'touchMove', [(x - 8 * i, y), (other[0] + 8 * i, other[1])])
        tp(cdp, 'touchEnd', []); pg.wait_for_timeout(200)
    for late in (False, True):
        tag = 'late second finger' if late else 'simultaneous fingers'
        fresh(); s0 = state(); pinch_from(gate_c(pg, 'INPUT'), late=late)
        chk(f'pinch starting ON an INPUT gate does not toggle it ({tag})', state() == s0, (s0, state()))
        fresh(); s0 = state(); pinch_from(pin(pg, 'INPUT', 'out', 0), late=late)
        chk(f'pinch starting ON an output pin does not start a wire ({tag})', state() == s0, (s0, state()))
        fresh(); s0 = state(); pinch_from(pin(pg, 'AND', 'in', 0), late=late)
        chk(f'pinch starting ON a connected input pin does not delete the wire ({tag})', state() == s0, (s0, state()))
        chk(f'the pinch itself still zooms ({tag})', zoom(pg) != 1)
    pg.evaluate("document.querySelector('.tmpl-btn[data-tmpl=\"halfadder\"]').click()"); pg.wait_for_timeout(300)   # fresh, non-overlapping layout
    pg.click('#z-fit'); pg.wait_for_timeout(250)
    c = gate_c(pg, 'INPUT'); v = pg.evaluate("gates.find(g=>g.type==='INPUT').value"); tap(cdp, c['x'], c['y']); pg.wait_for_timeout(150)
    chk('after pinch/pan the next single-finger tap works again (gesture state cleared)', pg.evaluate("gates.find(g=>g.type==='INPUT').value") != v)
    chk('no wire was left pending by the gestures', pg.evaluate('!pendingWire'))

    # --- wiring with fingers: remove a wire, redraw it ---
    n0 = pg.evaluate('connections.length'); ip = pin(pg, 'AND', 'in', 0)
    tap(cdp, ip['x'], ip['y']); pg.wait_for_timeout(150)
    chk('tapping a connected input pin removes that wire', pg.evaluate('connections.length') == n0 - 1, pg.evaluate('connections.length'))
    srcA = pg.evaluate("(()=>{const c0=JSON.parse(JSON.stringify(connections));return c0.length})()")
    o = pin(pg, 'INPUT', 'out', 0, 0); ip = pin(pg, 'AND', 'in', 0)
    tap(cdp, o['x'], o['y']); pg.wait_for_timeout(100)
    chk('tapping an output pin starts a wire (pending)', pg.evaluate('!!pendingWire'))
    tap(cdp, ip['x'], ip['y']); pg.wait_for_timeout(150)
    chk('tapping an input pin completes the wire', pg.evaluate('connections.length') == n0 and pg.evaluate('!pendingWire'), pg.evaluate('connections.length'))
    o = pin(pg, 'INPUT', 'out', 0, 1); tap(cdp, o['x'], o['y']); pg.wait_for_timeout(100)
    e = pg.evaluate("(()=>{const r=mainCanvas.getBoundingClientRect();return [r.left+r.width-30,r.top+r.height-30]})()"); tap(cdp, e[0], e[1]); pg.wait_for_timeout(100)
    chk('tapping empty canvas cancels a pending wire (no Esc key on touch screens)', pg.evaluate('!pendingWire'))
    # larger touch targets: 14px from the pin centre misses with a mouse radius (11px) but hits with a finger (11*1.5 = 16.5px)
    ip = pin(pg, 'AND', 'in', 1); n1 = pg.evaluate('connections.length')
    tap(cdp, ip['x'] - 14, ip['y']); pg.wait_for_timeout(150)
    chk('finger hits a pin 14px off-centre (touch target is larger than a mouse target)', pg.evaluate('connections.length') == n1 - 1, (n1, pg.evaluate('connections.length')))
    chk('no page errors during all touch interactions', not pg.errs, pg.errs)
    pg.context.close()

    # --- real mouse: release outside the canvas must end the drag ---
    pg = setup(b, touch=False, w=1440, h=900)
    c = gate_c(pg, 'AND'); a0 = pg.evaluate("(g=>[g.x,g.y])(gates.find(g=>g.type==='AND'))")
    pg.mouse.move(c['x'], c['y']); pg.mouse.down(); pg.mouse.move(c['x'] + 60, c['y'] + 20, steps=4)
    pg.mouse.move(100, 500, steps=6)             # leave the canvas (over the component library)
    pg.mouse.up(); pg.wait_for_timeout(100)
    back = pg.evaluate("(g=>[g.x,g.y])(gates.find(g=>g.type==='AND'))")
    pg.mouse.move(c['x'] + 200, c['y'] + 100, steps=5); pg.wait_for_timeout(100)
    chk('mouse released outside the canvas ends the drag (gate does not follow later movement)', pg.evaluate("(g=>[g.x,g.y])(gates.find(g=>g.type==='AND'))") == back, (back, pg.evaluate("(g=>[g.x,g.y])(gates.find(g=>g.type==='AND'))")))
    chk('after an outside release the gate is not stuck to the cursor', pg.evaluate('!dragging'))
    # mouse pin radius unchanged (11px)
    ip = pin(pg, 'AND', 'in', 1); n1 = pg.evaluate('connections.length'); pg.mouse.click(ip['x'] - 14, ip['y']); pg.wait_for_timeout(100)
    chk('mouse still uses the normal (smaller) pin radius', pg.evaluate('connections.length') == n1, (n1, pg.evaluate('connections.length')))
    pg.close(); b.close()
sys.exit(R.done('touch / pointer tests'))
