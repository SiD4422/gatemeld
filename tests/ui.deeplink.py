#!/usr/bin/env python3
"""Deep links across login, malformed inputs, redirect-loop guards. Drives the real pages."""
import sys, os, json, base64, urllib.parse
sys.path.insert(0, os.path.dirname(__file__))
from ui_common import *
from playwright.sync_api import sync_playwright
srv, BASE = start(); R = Results(); chk = R.check

def b64(state): return base64.b64encode(json.dumps(state).encode('utf-8')).decode()
def state_with_plus():
    for i in range(500):
        st = {'gates': [{'id': 1, 'type': 'INPUT', 'x': 40, 'y': 40, 'label': '>>>???' + str(i), 'value': 1},
                        {'id': 2, 'type': 'NOT', 'x': 200, 'y': 40}, {'id': 3, 'type': 'OUTPUT', 'x': 340, 'y': 40, 'label': 'Q'}],
              'connections': [{'fromId': 1, 'fromPin': 0, 'toId': 2, 'toPin': 0}, {'fromId': 2, 'fromPin': 0, 'toId': 3, 'toPin': 0}], 'nextId': 4}
        if '+' in b64(st): return st
STATE = state_with_plus()
def wait_app(pg): pg.wait_for_function('typeof gates!=="undefined" && typeof WF!=="undefined"'); pg.wait_for_timeout(400)
def labels(pg): return pg.evaluate('gates.map(g=>g.label)')

with sync_playwright() as p:
    b = p.chromium.launch()

    # 1. Guest-first visitor opens a legacy /?tmpl= link -> forwards to simulator.html directly without login bounce
    pg = new_page(b, BASE, user=None)
    pg.goto(BASE + '/index.html?tmpl=fulladder', wait_until='domcontentloaded'); wait_app(pg)
    chk('visitor ?tmpl= link forwards to simulator.html directly as Guest', pg.evaluate("sessionStorage.getItem('lf_user')") == 'Guest' and pg.url.endswith('/simulator.html'), (pg.evaluate("sessionStorage.getItem('lf_user')"), pg.url))
    chk('the requested template (Full Adder, 10 components) is loaded', pg.evaluate('gates.length') == 10, pg.evaluate('gates.length'))
    chk('address bar is clean and no stale stash remains', '?' not in pg.url and pg.evaluate("sessionStorage.getItem('lf_next')") is None, pg.url)
    chk('no page errors / unhandled rejections in the flow', not pg.errs and not pg.evaluate('window.__rej'), (pg.errs, pg.evaluate('window.__rej')))
    navs = [n for n in pg.nav if n]
    chk('no redirect loop (<= 5 navigations)', len(navs) <= 5, navs)
    pg.close()

    # 2. Guest-first visitor opens a SHARED CIRCUIT whose base64 contains '+' (old raw-link format) -> loads same circuit
    raw_link = '/index.html?circuit=' + b64(STATE)                  # exactly what the previous release generated
    pg = new_page(b, BASE, user=None)
    pg.goto(BASE + raw_link, wait_until='domcontentloaded'); wait_app(pg)
    chk("old raw share link containing '+' loads directly in Guest mode", labels(pg) == [STATE['gates'][0]['label'], '', 'Q'], labels(pg))
    chk('shared circuit evaluates (INPUT=1 -> NOT -> 0)', pg.evaluate("sigVals['in_3']") == 0, pg.evaluate("sigVals['in_3']"))
    chk('share flow: no errors', not pg.errs and not pg.evaluate('window.__rej'), pg.errs); pg.close()

    # 3. new share links are percent-encoded and load for a logged-in user
    pg = new_page(b, BASE); pg.goto(BASE + '/simulator.html', wait_until='domcontentloaded'); wait_app(pg)
    pg.evaluate("(s)=>{gates=s.gates.map(g=>({...g,clockVal:0,q:0,nq:1,prevClk:0}));connections=s.connections;nextId=s.nextId;window._conns=connections;simulate();render();}", STATE)
    link = pg.evaluate("(()=>{let u='';Object.defineProperty(navigator,'clipboard',{value:{writeText:t=>{u=t;return Promise.resolve()}},configurable:true});shareCircuit();return u})()")
    chk("Share button produces a percent-encoded link ('+' -> %2B)", '%2B' in link and '+' not in link.split('?circuit=')[1], link[:90])
    pg2 = new_page(b, BASE); pg2.goto(link.replace(link.split('/simulator.html')[0], BASE), wait_until='domcontentloaded'); wait_app(pg2)
    chk('new-format link round-trips (same labels, wiring and result)', labels(pg2) == [STATE['gates'][0]['label'], '', 'Q'] and pg2.evaluate('connections.length') == 2 and pg2.evaluate("sigVals['in_3']") == 0, labels(pg2))
    chk('URL is cleaned after loading a link', '?' not in pg2.url, pg2.url); pg2.close(); pg.close()

    # 4. hostile / malformed parameters are ignored safely (logged in)
    for q in ['?tmpl=constructor', '?tmpl=__proto__', '?tmpl=../../etc/passwd', '?tmpl=%3Cscript%3Ealert(1)%3C/script%3E', '?circuit=garbage!!', '?circuit=AAAA', '?circuit=' + base64.b64encode(b'{"gates":"x"}').decode(), '?tmpl=halfadder&circuit=%00', '?tmpl=', '?circuit=']:
        pg = new_page(b, BASE); pg.goto(BASE + '/simulator.html' + q, wait_until='domcontentloaded'); wait_app(pg)
        ok = not pg.errs and not pg.evaluate('window.__rej') and pg.evaluate('Array.isArray(gates)') and pg.url.endswith('/simulator.html')
        chk(f'hostile query {q[:44]!r}: app stays alive, no errors, no redirect', ok, (pg.errs, pg.url)); pg.close()
    pg = new_page(b, BASE); pg.goto(BASE + '/simulator.html?tmpl=constructor', wait_until='domcontentloaded'); wait_app(pg)
    chk('?tmpl=constructor (a real prototype property) is NOT treated as a template', pg.evaluate('gates.length') == 0); pg.close()
    pg = new_page(b, BASE); pg.goto(BASE + '/simulator.html?tmpl=halfadder', wait_until='domcontentloaded'); wait_app(pg)
    chk('logged-in ?tmpl= still works directly', pg.evaluate('gates.length') == 6); pg.close()

    # 5. login page never redirects to attacker-controlled URLs
    pg = new_page(b, BASE, user=None)
    pg.goto(BASE + '/login.html?next=https://evil.example&redirect=//evil.example&url=javascript:alert(1)', wait_until='domcontentloaded'); pg.wait_for_timeout(300)
    pg.click('button:has-text("Continue as Guest"):visible'); pg.wait_for_url('**/simulator.html*', timeout=8000)
    chk('login ignores next/redirect/url parameters (always lands on simulator.html)', pg.url.startswith(BASE + '/simulator.html'), pg.url); pg.close()
    pg = new_page(b, BASE, user='Tester'); pg.goto(BASE + '/login.html', wait_until='domcontentloaded'); pg.wait_for_url('**/simulator.html*', timeout=8000)
    chk('already logged-in visitor opening login.html goes to the app', True); pg.close()

    # 6. K-Map hand-off loads directly in Guest-first editor
    pg = new_page(b, BASE, user=None); km = {'gates': STATE['gates'], 'connections': STATE['connections'], 'nextId': 4}
    pg.add_init_script("if(!localStorage.getItem('seeded_km')){localStorage.setItem('seeded_km','1');localStorage.setItem('lf_kmap_export', %s);}" % json.dumps(json.dumps(km)))
    pg.goto(BASE + '/simulator.html', wait_until='domcontentloaded'); wait_app(pg)
    chk('K-Map circuit appears directly in Guest-first simulator', pg.evaluate('gates.length') == 3, pg.evaluate('gates.length')); pg.close()

    # 7. malformed IMPORT files never damage the current circuit
    bad_files = {
      'not-json.json': 'this is not json {{{',
      'wrong-shape.json': json.dumps({'gates': 'x'}),
      'array.json': '[1,2,3]',
      'unknown-types.json': json.dumps({'gates': [{'id': 1, 'type': 'EVIL'}], 'connections': []}),
      'empty-object.json': '{}',
      'huge-count.json': json.dumps({'gates': [{'id': i + 1, 'type': 'AND'} for i in range(1600)], 'connections': []}),
    }
    pg = new_page(b, BASE); pg.goto(BASE + '/simulator.html?tmpl=halfadder', wait_until='domcontentloaded'); wait_app(pg)
    d = os.path.join(os.path.dirname(__file__), '_tmp_import'); os.makedirs(d, exist_ok=True)
    for name, body in bad_files.items():
        fp = os.path.join(d, name); open(fp, 'w').write(body); pg.dialogs.clear()
        pg.set_input_files('#file-input', fp); pg.wait_for_timeout(300)
        same = pg.evaluate('gates.length') == 6 and pg.evaluate('connections.length') == 6
        chk(f'import {name}: rejected with a message, current circuit untouched', same and len(pg.dialogs) == 1 and not pg.errs, (pg.dialogs, pg.errs))
    hostile = {'gates': [{'id': 1, 'type': 'INPUT', 'x': 10, 'y': 10, 'label': '"><img src=x onerror=window.__pwn=1>', 'value': 1}, {'id': 2, 'type': 'ZZZ'}, {'id': 3, 'type': 'OUTPUT', 'x': 1e99, 'y': 'x'}],
               'connections': [{'fromId': 1, 'toId': 3}, {'fromId': 1, 'toId': 99}, {'fromId': 1, 'toId': 3, 'toPin': 7}]}
    fp = os.path.join(d, 'partial.json'); open(fp, 'w').write(json.dumps(hostile)); pg.dialogs.clear()
    pg.set_input_files('#file-input', fp); pg.wait_for_timeout(500)
    for mode in ['truthtable', 'validate', 'inspect', 'code']: pg.click(f'.cp-mode-btn[data-mode="{mode}"]'); pg.wait_for_timeout(150)
    chk('partially-valid import keeps only valid parts (2 comps, 1 wire) and reports it', pg.evaluate('gates.length') == 2 and pg.evaluate('connections.length') == 1 and 'skipped' in pg.evaluate("document.getElementById('status-msg').textContent"), pg.evaluate("document.getElementById('status-msg').textContent"))
    chk('hostile label from an import is inert', pg.evaluate('window.__pwn') is None and not pg.errs, pg.errs)
    chk('coordinates from import are clamped to finite values', pg.evaluate('gates.every(g=>Number.isFinite(g.x)&&Number.isFinite(g.y)&&Math.abs(g.x)<=100000)'))
    pg.close()

    # 8. damaged saved circuit / user template in localStorage
    pg = new_page(b, BASE); pg.add_init_script("""if(!localStorage.getItem('lf_seeded')){localStorage.setItem('lf_seeded','1');
        localStorage.setItem('lf_circuits_Tester', JSON.stringify([{name:'Broken',desc:'',savedAt:'x',data:'{not json'},{name:'Wrong',desc:'',savedAt:'x',data:JSON.stringify({gates:[{id:1,type:'NOPE'}]})}]));
        localStorage.setItem('lf_user_templates_Tester', JSON.stringify([{name:'BadTpl',gates:[{id:1,type:'NOPE'}],connections:[]}]));}""")
    pg.goto(BASE + '/simulator.html?tmpl=halfadder', wait_until='domcontentloaded'); wait_app(pg)
    pg.evaluate("document.getElementById('btn-open-saved').click()"); pg.wait_for_timeout(200)
    for i in range(2):
        pg.dialogs.clear(); pg.evaluate("i=>document.querySelectorAll('#circuits-list .ci-btn.load')[i].click()", i); pg.wait_for_timeout(300)
        chk(f'damaged saved circuit #{i+1}: clear message, circuit untouched, app alive', any('could not be loaded' in m or 'damaged' in m for m in pg.dialogs) and pg.evaluate('gates.length') == 6 and not pg.errs, (pg.dialogs, pg.errs))
        pg.evaluate("document.getElementById('modal-circuits').classList.add('open')")
    pg.dialogs.clear(); pg.evaluate("document.querySelector('.utmpl-btn.load').click()"); pg.wait_for_timeout(300)
    chk('damaged user template: clear message, circuit untouched', any('damaged' in m or 'could not' in m for m in pg.dialogs) and pg.evaluate('gates.length') == 6, pg.dialogs); pg.close()
    b.close()
sys.exit(R.done('UI deep-link / malformed-input tests'))
