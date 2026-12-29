#!/usr/bin/env python3
"""UI smoke tests (Playwright / Chromium). Drives the real pages — no mocks.
   python3 tests/ui.smoke.py            (needs: pip install playwright; playwright install chromium)"""
import sys, os, json, base64, urllib.parse, threading, functools, http.server, socketserver, itertools
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
from ui_common import start   # serves the site WITH the security headers from vercel.json (CSP etc.)
srv, BASE = start()
results = []
def check(name, cond, extra=''):
    results.append((name, bool(cond), extra)); print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))

def new_page(b, w=1440, h=900, user='Tester', theme=None):
    pg = b.new_page(viewport={'width': w, 'height': h})
    pg.errs = []
    pg.on('pageerror', lambda e: pg.errs.append(str(e)[:200]))
    pg.on('console', lambda m: pg.errs.append('CSP: ' + m.text[:200]) if m.type == 'error' and ('Content Security Policy' in m.text or 'Refused to' in m.text) else None)
    pg.route(lambda u: not u.startswith(BASE) and not u.startswith(('data:', 'blob:')), lambda r: r.abort())
    pg.on('dialog', lambda d: d.accept())
    init = f"sessionStorage.setItem('lf_user','{user}');" if user else ''
    if theme: init += f"localStorage.setItem('lf_theme','{theme}');"
    pg.add_init_script(init); return pg
def open_sim(b, **kw):
    pg = new_page(b, **kw); pg.goto(BASE + '/simulator.html', wait_until='domcontentloaded'); pg.wait_for_function('typeof WF!=="undefined" && document.querySelector(".cp-mode-btn")'); pg.wait_for_timeout(500); return pg
def load_tmpl(pg, t):
    pg.evaluate("t=>document.querySelector('.tmpl-btn[data-tmpl=\"'+t+'\"]').click()", t); pg.wait_for_timeout(400)
def js(pg, expr): return pg.evaluate(expr)

with sync_playwright() as p:
    b = p.chromium.launch()

    # ---------- 1. load + sim panel drives the real engine ----------
    pg = open_sim(b)
    check('simulator loads without page errors', not pg.errs, pg.errs)
    check('shared nav present with 7 links including Challenges and Leaderboard', js(pg, "document.querySelectorAll('#nx-nav .nx-link').length") == 7 and js(pg, "[...document.querySelectorAll('#nx-nav .nx-link')].map(a=>a.textContent.trim()).filter(t=>t==='Challenges'||t==='Leaderboard'||t==='K-Map').length") == 3)
    load_tmpl(pg, 'halfadder')
    check('half adder: 2 input switches + 2 outputs rendered', js(pg, "[document.querySelectorAll('#nx-sim-inputs .sw').length, document.querySelectorAll('#nx-sim-outputs li').length]") == [2, 2])
    pg.locator('#nx-sim-inputs .sw').first.click(); pg.wait_for_timeout(200)
    st = js(pg, "(()=>{const o=gates.filter(g=>g.type==='OUTPUT');return {a:gates.find(g=>g.type==='INPUT').value, outs:o.map(g=>sigVals['in_'+g.id])}})()")
    check('panel switch flips the REAL input and engine outputs follow (A=1,B=0 -> Sum1 Carry0)', st['a'] == 1 and st['outs'] == [1, 0], st)
    panel = js(pg, "[...document.querySelectorAll('#nx-sim-outputs .outv')].map(e=>e.textContent)")
    check('output badges equal engine values', panel == ['1', '0'], panel)
    check('log recorded the input change', 'set to 1' in js(pg, "document.getElementById('nx-log').textContent"))
    check('expression card shows Sum = A XOR B', 'Sum = A XOR B' in js(pg, "document.getElementById('nx-expr').textContent") and 'Carry = A AND B' in js(pg, "document.getElementById('nx-expr').textContent"))
    check('info line counts real model', '6 components' in js(pg, "document.getElementById('nx-sim-info').textContent") and '6 wires' in js(pg, "document.getElementById('nx-sim-info').textContent"))

    # ---------- 2. truth table equals simulateCircuit for every row ----------
    rows = js(pg, "[...document.querySelectorAll('#tt-panel-body tr.tt-row')].map(r=>[...r.querySelectorAll('td')].slice(1).map(t=>+t.textContent))")
    exp = js(pg, """(()=>{const gs=JSON.parse(JSON.stringify(gates)),cs=connections;const ins=gs.filter(g=>g.type==='INPUT'),outs=gs.filter(g=>g.type==='OUTPUT');
        const n=ins.length,r=[];for(let m=0;m<(1<<n);m++){const iv=ins.map((_,i)=>(m>>(n-1-i))&1);ins.forEach((g,i)=>g.value=iv[i]);const v=simulateCircuit(gs,cs);r.push([...iv,...outs.map(o=>v['in_'+o.id])]);}return r;})()""")
    check('truth table (4 rows) matches simulateCircuit for all inputs', rows == exp and len(rows) == 4, (rows, exp))

    # ---------- 3. undo restores a moved gate; click toggles input, drag does not ----------
    info = js(pg, """(()=>{const g=gates.find(x=>x.type==='AND');const def=GATE_DEFS.AND;const r=mainCanvas.getBoundingClientRect();const s=w2s(g.x+def.w/2,g.y+def.h/2);return {id:g.id,x:g.x,y:g.y,sx:r.left+s.x,sy:r.top+s.y}})()""")
    pg.mouse.move(info['sx'], info['sy']); pg.mouse.down(); pg.mouse.move(info['sx'] + 80, info['sy'] + 60, steps=6); pg.mouse.up(); pg.wait_for_timeout(150)
    moved = js(pg, f"(()=>{{const g=gates.find(x=>x.id=={info['id']});return [g.x,g.y]}})()")
    check('dragging moved the gate', moved != [info['x'], info['y']], moved)
    pg.click('#btn-undo'); pg.wait_for_timeout(150)
    back = js(pg, f"(()=>{{const g=gates.find(x=>x.id=={info['id']});return [g.x,g.y]}})()")
    check('ONE undo puts the moved gate back (was a no-op before)', back == [info['x'], info['y']], back)
    pg.click('#btn-redo'); pg.wait_for_timeout(150)
    check('redo re-applies the move', js(pg, f"(()=>{{const g=gates.find(x=>x.id=={info['id']});return [g.x,g.y]}})()") == moved)
    inp = js(pg, """(()=>{const g=gates.find(x=>x.type==='INPUT');const def=GATE_DEFS.INPUT;const r=mainCanvas.getBoundingClientRect();const s=w2s(g.x+def.w/2,g.y+def.h/2);return {id:g.id,v:g.value,sx:r.left+s.x,sy:r.top+s.y}})()""")
    pg.mouse.move(inp['sx'], inp['sy']); pg.mouse.down(); pg.mouse.move(inp['sx'] + 40, inp['sy'] + 40, steps=5); pg.mouse.up(); pg.wait_for_timeout(100)
    v_after_drag = js(pg, f"gates.find(x=>x.id=={inp['id']}).value")
    check('dragging an INPUT gate does NOT toggle it', v_after_drag == inp['v'], v_after_drag)
    inp2 = js(pg, f"(()=>{{const g=gates.find(x=>x.id=={inp['id']});const def=GATE_DEFS.INPUT;const r=mainCanvas.getBoundingClientRect();const s=w2s(g.x+def.w/2,g.y+def.h/2);return {{sx:r.left+s.x,sy:r.top+s.y}};}})()")
    pg.mouse.click(inp2['sx'], inp2['sy']); pg.wait_for_timeout(100)
    check('clicking an INPUT gate toggles it once', js(pg, f"gates.find(x=>x.id=={inp['id']}).value") == (0 if inp['v'] else 1))

    # ---------- 4. save, reload, open ----------
    n_before = js(pg, 'gates.length')
    pg.click('#btn-save-named'); pg.fill('#save-name', 'Smoke circuit'); pg.click('#save-ok'); pg.wait_for_timeout(200)
    pg.reload(wait_until='domcontentloaded'); pg.wait_for_function('typeof WF!=="undefined"'); pg.wait_for_timeout(500)
    pg.evaluate("document.getElementById('btn-new').click()"); pg.wait_for_timeout(150)
    pg.evaluate("document.getElementById('btn-open-saved').click()"); pg.wait_for_timeout(200)
    pg.evaluate("document.querySelector('#circuits-list .ci-btn.load').click()"); pg.wait_for_timeout(300)
    check('save -> reload -> load restores the circuit', js(pg, 'gates.length') == n_before and 'Smoke circuit' in js(pg, "localStorage.getItem('lf_circuits_Tester')||''"))

    # ---------- 5. export / import round-trip ----------
    with pg.expect_download() as dl: pg.evaluate("document.getElementById('btn-export').click()")
    path = dl.value.path(); data = json.load(open(path))
    check('exported JSON has gates/connections/nextId', set(data) >= {'gates', 'connections', 'nextId'} and len(data['gates']) == n_before)
    pg.evaluate("document.getElementById('btn-new').click()"); pg.wait_for_timeout(150)
    pg.set_input_files('#file-input', path); pg.wait_for_timeout(400)
    check('import restores the same circuit', js(pg, 'gates.length') == n_before and js(pg, 'connections.length') == len(data['connections']))

    # ---------- 6. shared link (old ?circuit= format still loads) ----------
    enc = base64.b64encode(urllib.parse.quote(json.dumps(data)).encode()).decode()
    # same encoding as app.js: btoa(unescape(encodeURIComponent(json)))
    enc = base64.b64encode(json.dumps(data).encode('utf-8')).decode()
    pg2 = new_page(b); pg2.goto(BASE + '/simulator.html?circuit=' + urllib.parse.quote(enc), wait_until='domcontentloaded'); pg2.wait_for_timeout(900)
    check('?circuit= share link loads the circuit', js(pg2, 'gates.length') == n_before, js(pg2, 'gates.length'))
    pg2.close()

    # ---------- 7. Code panel: Apply JSON really changes the canvas (was silently ignored) ----------
    pg.click('.cp-mode-btn[data-mode="code"]'); pg.wait_for_timeout(300)
    j = js(pg, "document.getElementById('cp-editor').value"); obj = json.loads(j); obj['gates'][0]['label'] = 'APPLIED'
    pg.fill('#cp-editor', json.dumps(obj)); pg.click('#cpab-apply'); pg.wait_for_timeout(300)
    check('Apply JSON updates the live circuit', js(pg, 'gates[0].label') == 'APPLIED', js(pg, 'gates[0].label'))

    # ---------- 8. truth table must not corrupt flip-flop state ----------
    load_tmpl(pg, 'counter2bit'); pg.click('.cp-mode-btn[data-mode="truthtable"]'); pg.wait_for_timeout(300)
    s0 = js(pg, "gates.filter(g=>g.q!==undefined).map(g=>[g.id,g.q,g.nq,g.prevClk,g.clockVal])")
    pg.evaluate("document.getElementById('tt-run-btn').click()"); pg.wait_for_timeout(200)
    s1 = js(pg, "gates.filter(g=>g.q!==undefined).map(g=>[g.id,g.q,g.nq,g.prevClk,g.clockVal])")
    check('generating the truth table leaves flip-flop state untouched', s0 == s1, (s0, s1))

    # ---------- 9. validator: no false loop errors on gate-constructions / FF feedback ----------
    bad = []
    for t in ['and_nand', 'or_nand', 'not_nand', 'xor_nand', 'and_nor', 'jk_to_t', 'd_to_t', 'sr_to_jk', 'counter2bit', 'async2bitcounter']:
        load_tmpl(pg, t); pg.click('.cp-mode-btn[data-mode="validate"]'); pg.wait_for_timeout(250)
        txt = js(pg, "document.getElementById('vld-body') ? document.getElementById('vld-body').textContent : document.getElementById('vld-panel').textContent")
        if 'combinational loop' in txt: bad.append(t)
    check('validator reports no false "combinational loop" on 10 valid templates', not bad, bad)
    load_tmpl(pg, 'counter2bit')
    c2_outs = js(pg, "gates.filter(g=>g.type==='OUTPUT'||g.type==='LED').map(g=>g.label||g.type)")
    check('counter2bit has strictly Q1 (MSB) and Q0 (LSB) with no redundant LEDs', c2_outs == ['Q1 (MSB)', 'Q0 (LSB)'], c2_outs)
    wf_labels_txt = js(pg, "document.getElementById('wf-labels').textContent")
    check('loading new template resets previous waveform channels', 'Sum' not in wf_labels_txt and 'Carry' not in wf_labels_txt, wf_labels_txt)
    pg.click('.cp-mode-btn[data-mode="code"]'); pg.click('.cp-lang[data-lang="verilog"]'); pg.wait_for_timeout(150)
    check('HDL testbench button is visible in Verilog mode', js(pg, "!document.getElementById('cpab-tb').hidden"))

    # ---------- 10. XSS: hostile labels must stay inert text ----------
    load_tmpl(pg, 'halfadder')
    pg.evaluate("""()=>{window.__xss=0;gates[0].label='"><img src=x onerror=window.__xss=1>';gates[2].label='<svg onload=window.__xss=2>';simulate();render();updateProps();}""")
    for mode in ['truthtable', 'validate', 'inspect', 'code']:
        pg.click(f'.cp-mode-btn[data-mode="{mode}"]'); pg.wait_for_timeout(250)
    pg.evaluate("selected=gates[0].id;simulate();render();updateProps();"); pg.click('.cp-mode-btn[data-mode="inspect"]'); pg.wait_for_timeout(250)
    pg.evaluate("WF.show()"); pg.wait_for_timeout(300)
    check('hostile gate labels never execute (truth/validate/inspect/panel/waveform)', js(pg, 'window.__xss') == 0 and js(pg, "document.querySelectorAll('#nx-sim-inputs img, #tt-panel-body img, #wf-labels img').length") == 0, js(pg, 'window.__xss'))

    # ---------- 11. component search + keyboard placement ----------
    pg.evaluate("document.getElementById('btn-new').click()"); pg.wait_for_timeout(100)
    pg.fill('#lp-search', 'exclusive'); pg.wait_for_timeout(150)
    vis = js(pg, "[...document.querySelectorAll('#lp-scroll .chip')].filter(c=>!c.hidden && c.offsetParent!==null).map(c=>c.dataset.type)")
    check('search "exclusive" shows only the XOR and XNOR gates', sorted(vis) == ['XNOR', 'XOR'], vis)
    pg.fill('#lp-search', 'zzzz'); pg.wait_for_timeout(100)
    check('no-match search shows the empty message', js(pg, "!document.getElementById('lp-empty').hidden"))
    pg.fill('#lp-search', ''); pg.wait_for_timeout(100)
    pg.locator('.chip[data-type="NAND"]').focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(200)
    check('keyboard: Enter on a focused component places it on the canvas', js(pg, "gates.filter(g=>g.type==='NAND').length") == 1)
    x0 = js(pg, "gates[0].x"); pg.focus('#main-canvas'); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(100)
    check('keyboard: arrow key nudges the selected gate', js(pg, "gates[0].x") == x0 + 10, (x0, js(pg, "gates[0].x")))
    pg.keyboard.press('Delete'); pg.wait_for_timeout(100)
    check('keyboard: Delete removes the selected gate from a focused canvas', js(pg, 'gates.length') == 0)
    check('empty canvas shows the empty-state card', js(pg, "!document.getElementById('canvas-empty').hidden"))

    # ---------- 12. theme toggle + persistence ----------
    pg.click('#nx-theme'); pg.wait_for_timeout(200)
    check('theme toggle switches to dark', js(pg, "document.documentElement.getAttribute('data-theme')") == 'dark')
    pg.reload(wait_until='domcontentloaded'); pg.wait_for_function('typeof WF!=="undefined"'); pg.wait_for_timeout(300)
    check('theme persists after reload and canvas redraws without errors', js(pg, "document.documentElement.getAttribute('data-theme')") == 'dark' and not pg.errs, pg.errs)
    pg.click('#nx-theme')
    glitch = js(pg, """(()=>{const el=document.getElementById('btn-clock');const cs=getComputedStyle(el);return cs.color===cs.backgroundColor;})()""")
    pg.wait_for_timeout(200)
    check('dark to light toggle has no transient matching color/background glitch', not glitch)
    pg.close()

    # ---------- 13. responsive: no horizontal overflow, drawer works ----------
    for w, h in [(1440, 900), (1024, 768), (820, 1100), (390, 844)]:
        pg = open_sim(b, w=w, h=h)
        ov = js(pg, "document.documentElement.scrollWidth - window.innerWidth")
        check(f'{w}px: no horizontal page overflow', ov <= 1, ov)
        if w <= 820:
            pg.click('#btn-comp'); pg.wait_for_timeout(300)
            check(f'{w}px: component drawer opens', js(pg, "document.getElementById('left-panel').classList.contains('open')"))
            pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
            check(f'{w}px: Escape closes the drawer', not js(pg, "document.getElementById('left-panel').classList.contains('open')"))
        cv = js(pg, "(()=>{const r=document.getElementById('canvas-area').getBoundingClientRect();return [r.width,r.height]})()")
        check(f'{w}px: canvas is usable (>= 280x280)', cv[0] >= 280 and cv[1] >= 280, cv)
        if w == 390:
            check('390px: Expression and K-Map buttons remain accessible in mobile toolbar', js(pg, "document.getElementById('btn-bool-parser').offsetWidth > 0 && document.getElementById('btn-kmap').offsetWidth > 0"))
        check(f'{w}px: skip link is off-screen until focused', js(pg, "document.querySelector('.nx-skip').getBoundingClientRect().bottom") <= 0)
        pg.close()

    # ---------- 14. content pages: load clean, nav present, no overflow on phone ----------
    for name in ['learn', 'gallery', 'kmap', 'help', 'about', 'developer', 'feedback', 'logisim-alternative', 'circuitverse-alternative', 'verilog-testbench-generator', 'boolean-algebra-truth-table']:
        pg = new_page(b, w=390, h=844); pg.goto(f'{BASE}/{name}.html', wait_until='domcontentloaded'); pg.wait_for_timeout(700)
        errs = [e for e in pg.errs if 'firebase' not in e.lower()]
        ov = js(pg, "document.documentElement.scrollWidth - window.innerWidth")
        check(f'{name}.html: loads, shared nav, real h1, no overflow at 390px', js(pg, "!!document.getElementById('nx-nav') && (document.querySelector('h1') && document.querySelector('h1').innerText.trim().length >= 3)") and not errs and ov <= 1, (errs, ov))
        pg.close()
    pg = new_page(b, user=''); pg.goto(BASE + '/login.html', wait_until='domcontentloaded'); pg.wait_for_timeout(400)
    check('login.html loads without errors', not pg.errs and js(pg, "!!document.querySelector('input')"), pg.errs); pg.close()

    # ---------- 15. landing page (/): CSP-clean, interactive hero/modals, honest PWA install, XSS-safe search, responsive ----------
    for w, h in [(1440, 900), (1280, 800), (1280, 720), (390, 844)]:
        pg = new_page(b, w=w, h=h); pg.goto(BASE + '/index.html', wait_until='domcontentloaded'); pg.wait_for_timeout(450)
        ov = js(pg, "document.documentElement.scrollWidth - window.innerWidth")
        check(f'landing {w}px: loads clean without CSP/page errors or horiz overflow', not pg.errs and ov <= 1, (pg.errs, ov))
        if w == 1440:
            pg.click('#ctrl-btn-a'); pg.wait_for_timeout(120)
            rd = pg.inner_text('#ctrl-readout')
            check('landing hero A/B toggles Half Adder SUM/CARRY readout', 'SUM: 0' in rd and 'CARRY: 0' in rd, rd)
            pg.click('#ctrl-btn-preview'); pg.wait_for_selector('#sim-modal:not([hidden])'); pg.click('#preset-mux'); pg.wait_for_timeout(120)
            check('landing 2:1 MUX modal reveals Select SEL toggle and toggles it', not pg.is_hidden('#sim-btn-sel') and 'SEL = 0' in pg.inner_text('#sim-btn-sel'))
            pg.click('#sim-btn-sel'); pg.wait_for_timeout(100)
            check('landing 2:1 MUX SEL toggle updates state to 1', 'SEL = 1' in pg.inner_text('#sim-btn-sel'))
            pg.keyboard.press('Escape'); pg.click('#btn-hero-install'); pg.wait_for_selector('#install-modal:not([hidden])')
            check('landing Install modal uses honest PWA guide linking to simulator', '/simulator' in (pg.get_attribute('#install-modal a.hl-btn-secondary', 'href') or ''))
            pg.keyboard.press('Escape'); pg.click('#btn-hero-search'); pg.fill('#search-input', '<img src=x onerror=window.__xss=1>'); pg.wait_for_timeout(120)
            check('landing quick search escapes XSS via textContent', js(pg, 'window.__xss') is None and js(pg, 'document.querySelectorAll("#search-results img").length') == 0)
            pg.keyboard.press('Escape'); pg.click('#nx-theme'); pg.wait_for_timeout(150)
            check('landing theme toggle sets data-theme=dark cleanly', js(pg, "document.documentElement.getAttribute('data-theme')") == 'dark')
            fb_rect = js(pg, "(()=>{const r=document.getElementById('gtx-fb-tab-btn').getBoundingClientRect();return {w:r.width,h:r.height,b:window.innerHeight-r.bottom}})()")
            check('feedback launcher is a compact horizontal pill at bottom-right', fb_rect['w'] > fb_rect['h'] and fb_rect['b'] <= 32, fb_rect)
        pg.close()

    # ---------- 16. new components (SEG7, ALU1, COMP2, DEMUX4, etc.) & 40 challenges UX ----------
    pg = open_sim(b)
    load_tmpl(pg, 'seg7_hex')
    pg.wait_for_timeout(200)
    seg_rows = js(pg, "[...document.querySelectorAll('#tt-panel-body tr.tt-row')].length")
    pg.click('.cp-mode-btn[data-mode="code"]'); pg.click('.cp-lang[data-lang="verilog"]'); pg.wait_for_timeout(150)
    seg_v = js(pg, "document.getElementById('cp-editor').value")
    seg_px = js(pg, """(()=>{const g=gates.find(x=>x.type==='SEG7'),d=GATE_DEFS.SEG7,s=w2s(g.x+d.w/2,g.y+d.h/2),r=_dpr;const p=ctx.getImageData(Math.round((s.x-15)*r),Math.round((s.y-15)*r),30,30).data;let diff=0;for(let i=0;i<p.length;i+=4){if(p[i+3]>0&&(p[i]!==p[0]||p[i+1]!==p[1]||p[i+2]!==p[2]))diff++;}return diff;})()""")
    check('SEG7 template draws glowing LED segments on canvas, renders 16-row truth table and clean Verilog export', seg_px > 10 and seg_rows == 16 and 'module circuit' in seg_v and 'assign' in seg_v, (seg_px, seg_rows, len(seg_v)))
    load_tmpl(pg, 'alu1_demo'); pg.click('.cp-mode-btn[data-mode="truthtable"]'); pg.wait_for_timeout(250)
    alu_rows = js(pg, "[...document.querySelectorAll('#tt-panel-body tr.tt-row')].length")
    pg.click('.cp-mode-btn[data-mode="code"]'); pg.click('.cp-lang[data-lang="python"]'); pg.wait_for_timeout(150)
    alu_py = js(pg, "document.getElementById('cp-editor').value")
    check('5-input ALU1 renders full 32-row truth table and Python export', alu_rows == 32 and '# Gates' in alu_py and 'print(f"' in alu_py, (alu_rows, len(alu_py)))
    pg.close()

    pg = new_page(b, w=1440, h=900)
    pg.goto(BASE + '/challenges.html', wait_until='domcontentloaded')
    pg.wait_for_selector('#cp-run', timeout=10000)
    pg.wait_for_timeout(500)
    chal_geo = js(pg, """(()=>{
      const d=document.getElementById('cp-detail').getBoundingClientRect();
      const r=document.getElementById('cp-run').getBoundingClientRect();
      const l=document.getElementById('cp-list').getBoundingClientRect();
      const lk=document.querySelectorAll('#cp-list button.locked').length;
      const emb=document.getElementById('cp-frame').contentDocument;
      const kmapHidden=!emb||getComputedStyle(emb.getElementById('btn-kmap')).display==='none';
      const fbHidden=!emb||!emb.getElementById('gtx-feedback-widget')||getComputedStyle(emb.getElementById('gtx-feedback-widget')).display==='none';
      return {cnt:document.querySelectorAll('#cp-list li').length, dTop:d.top, lTop:l.top, runVis:r.bottom <= window.innerHeight, locked:lk, allBtn:document.querySelector('#cp-tiers button[data-tier=""]').textContent.trim(), kmapHidden, fbHidden};
    })()""")
    check('challenges: 40 unlocked by default, prompt & Run Test above list/fold, embed hides studio clutter',
          chal_geo['cnt'] == 40 and chal_geo['locked'] == 0 and chal_geo['allBtn'] == 'All (40)' and chal_geo['dTop'] < chal_geo['lTop'] and chal_geo['runVis'] and chal_geo['kmapHidden'] and chal_geo['fbHidden'],
          chal_geo)
    pg.close()
    b.close()

failed = [r for r in results if not r[1]]
print(f'\nUI smoke: {len(results)-len(failed)}/{len(results)} passed')
sys.exit(1 if failed else 0)
