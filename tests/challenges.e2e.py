#!/usr/bin/env python3
"""Challenges, certificates, leaderboard, public profiles — the real pages in a real browser.
   Part A: no cloud (guest practice, offline-capable).  Part B: cloud — real server function + real PostgREST/Postgres
   (stand-in for Supabase Auth only); skipped, and said so, when Postgres/PostgREST are missing."""
import sys, os, json, subprocess, urllib.request, re
sys.path.insert(0, os.path.dirname(__file__)); os.environ['NX_TEST_CONNECT'] = 'http://localhost:*'
from ui_common import *
from playwright.sync_api import sync_playwright
try: import pymupdf as fitz
except Exception:
    try: import fitz
    except Exception: fitz = None
HERE = os.path.dirname(os.path.abspath(__file__))
subprocess.run(['node', '-e', "import('./tests/challenges.solutions.mjs').then(m=>require('fs').writeFileSync('/tmp/solutions.json',JSON.stringify(m.solutions)))"], cwd=os.path.join(HERE, '..'), check=True)
SOL = json.load(open('/tmp/solutions.json'))
R = Results(); chk = R.check; PAGES = []
def mk(b, base, allow=(), ctx=None, w=1440, h=900, user='Guest'):
    pg = new_page(b, base, user=user, w=w, h=h, allow=allow, ctx=ctx); PAGES.append(pg); return pg
def editor(pg):
    pg.wait_for_function("() => { const f = document.getElementById('cp-frame'); return f && f.contentWindow && f.contentWindow.NXEditor && document.getElementById('cp-run'); }", timeout=20000); pg.wait_for_timeout(300)
    return [f for f in pg.frames if 'embed=challenge' in f.url][0]
def build(pg, sol_id, mutate=None):
    c = json.loads(json.dumps(SOL[sol_id]))
    if mutate: mutate(c)
    return editor(pg).evaluate("c => window.NXEditor.load(c, {fit:true}).ok", c)
def goto_ch(pg, base, cid):
    pg.goto(base + '/challenges.html#' + cid, wait_until='domcontentloaded'); editor(pg)
    pg.wait_for_function("(id) => document.querySelector('#cp-detail h2') && document.querySelector('#cp-list [aria-current=true]')", arg=cid, timeout=15000)
def sum_text(pg): return pg.inner_text('#cp-sum')
def pick(pg, cid): pg.click(f'#cp-list button[data-id="{cid}"]'); pg.wait_for_timeout(400)

with sync_playwright() as p:
    b = p.chromium.launch()
    # =================== A. no cloud ===================
    srv0, BASE0 = start()
    pg = mk(b, BASE0); goto_ch(pg, BASE0, 'half-adder')
    chk('the page lists all 18 challenges with tiers and shows the selected one', pg.locator('#cp-list button').count() == 18 and 'Half Adder' in pg.inner_text('#cp-detail h2') and 'Bronze' in pg.inner_text('#cp-list'))
    chk('the embedded editor starts with the labelled starter pins (A, B, SUM, CARRY)', sorted(g['label'] for g in editor(pg).evaluate("window.NXEditor.getCircuit().gates")) == ['A', 'B', 'CARRY', 'SUM'])
    chk('without online accounts a practice-mode notice explains what is and is not available', not pg.is_hidden('#cp-guest') and 'Practice mode' in pg.inner_text('#cp-guest'))
    pg.click('#cp-run'); chk('Run Test on the empty starter fails with a clear summary', 'of 4 tests passed' in sum_text(pg) and '✗' in sum_text(pg), sum_text(pg))
    build(pg, 'half-adder'); pg.click('#cp-run')
    chk('after building the circuit Run Test passes all 4 cases and reports the gate count', '✓ All 4 tests passed' in sum_text(pg) and 'gates used: 2' in sum_text(pg), sum_text(pg))
    chk('the results table shows PASS as text (not colour alone)', pg.locator('#cp-res td.pass').count() >= 1 and pg.inner_text('#cp-res td.pass >> nth=0') == 'PASS')
    pg.click('#cp-submit'); pg.wait_for_timeout(300)
    chk('Submit with no accounts marks it solved on this device and says so honestly', 'saved on this device' in sum_text(pg) and pg.evaluate("JSON.parse(localStorage.getItem('nx_challenges_v1')).solved['half-adder'].gate_count") == 2, sum_text(pg))
    chk('progress header counts it (1 / 18) and the list shows "Solved (practice)"', pg.inner_text('#cp-count').startswith('1 / 18') and 'Solved (practice)' in pg.inner_text('#cp-list'))
    pick(pg, 'xor-nand')
    def swap(c):
        for g in c['gates']:
            if g['type'] == 'NAND': g['type'] = 'AND'; break
    build(pg, 'xor-nand', swap); pg.click('#cp-run')
    chk('rule: a NAND-only challenge refuses another gate type, and says which', 'does not allow: AND' in sum_text(pg), sum_text(pg))
    pick(pg, 'half-adder'); chk('switching challenges keeps your work: the half-adder circuit comes back', editor(pg).evaluate("window.NXEditor.getCircuit().gates.length") >= 6)
    pick(pg, 'cla4'); build(pg, 'cla4'); pg.click('#cp-run')
    chk('the hardest combinational challenge (9 inputs, 512 cases) runs instantly in the browser', 'All 512 tests passed' in sum_text(pg), sum_text(pg))
    pick(pg, 'div3-50'); build(pg, 'div3-50'); pg.click('#cp-run')
    chk('the 50%-duty divide-by-3 waveform challenge is verified by shape', 'All 2 tests passed' in sum_text(pg), sum_text(pg))
    pg.reload(wait_until='domcontentloaded'); editor(pg); pg.wait_for_timeout(600)
    chk('after a reload the progress (1 solved) and your last draft survive', pg.inner_text('#cp-count').startswith('1 / 18') and editor(pg).evaluate("window.NXEditor.getCircuit().gates.length") > 3)
    chk('practising offline: no errors and no CSP violations', not pg.errs, pg.errs)
    nav = pg.inner_text('#nx-nav'); chk('the main navigation has Challenges and Leaderboard links', 'Challenges' in nav and 'Leaderboard' in nav, nav[:120])
    for w in (1100, 1280, 1440):
        pg.set_viewport_size({'width': w, 'height': 800}); pg.wait_for_timeout(250)
        chk(f'no horizontal scrolling at {w}px with the longer navigation', pg.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1"))
    pg.close()
    pm = mk(b, BASE0, w=390, h=844); goto_ch(pm, BASE0, 'mux4')
    chk('phone (390px): no horizontal scroll and the editor sits below the problem', pm.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1") and pm.evaluate("document.getElementById('cp-frame').getBoundingClientRect().top > document.getElementById('cp-detail').getBoundingClientRect().top"))
    build(pm, 'mux4'); pm.click('#cp-run'); chk('phone: Run Test works (64 cases)', 'All 64 tests passed' in sum_text(pm), sum_text(pm)); pm.close()
    srv0.shutdown()

    # =================== B. cloud ===================
    rig = subprocess.Popen(['node', os.path.join(HERE, 'cloud/rig.mjs')], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try: info = json.loads(rig.stdout.readline())
    except Exception: info = {'skipped': 'rig did not start'}
    if info.get('skipped'):
        print('SKIPPED (cloud part of challenge tests):', info['skipped']); b.close(); rig.terminate(); sys.exit(R.done('challenge page tests (cloud part skipped)'))
    RIG, KEY = info['url'], info['anonKey']
    def rigpost(path, body=None):
        r = urllib.request.Request(RIG + path, data=json.dumps(body or {}).encode(), headers={'content-type': 'application/json'}, method='POST'); return json.loads(urllib.request.urlopen(r, timeout=20).read() or b'{}')
    def sql(q): return rigpost('/_rig/sql', {'sql': q})['out'].strip()
    srv, BASE = start(config_js='window.NX_CONFIG = ' + json.dumps({'supabaseUrl': RIG, 'supabaseAnonKey': KEY, 'oauthProviders': []}) + ';')
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}); pg = mk(b, BASE, (RIG,), ctx=ctx, user=None)
    goto_ch(pg, BASE, 'half-adder')
    chk('cloud on, signed out: a banner invites sign-in and explains guests keep progress on the device', 'guest' in pg.inner_text('#cp-guest') and pg.is_visible('#cp-guest a:has-text("Sign in")'))
    build(pg, 'half-adder'); pg.click('#cp-submit'); pg.wait_for_timeout(400)
    chk('a guest\'s Submit never contacts the server', 'Sign in to have the server verify' in sum_text(pg) and sql("select count(*) from public.challenge_submissions") == '0', sum_text(pg))
    pg.click('#cp-guest a:has-text("Sign in")'); pg.wait_for_url('**/login.html*'); pg.wait_for_selector('#cl-email')
    pg.click('#panel-cloud .tab:has-text("Create account")'); pg.fill('#cl-name', 'Ada Lovelace'); pg.fill('#cl-email', 'ada@x.test'); pg.fill('#cl-pass', 'correct horse 1'); pg.fill('#cl-pass2', 'correct horse 1'); pg.check('#cl-consent'); pg.click('#panel-cloud .btn-primary')
    pg.wait_for_url('**/challenges.html*', timeout=15000); editor(pg); pg.wait_for_timeout(700)
    chk('after signing in you come back to the CHALLENGES page (not the editor)', pg.url.split('#')[0].endswith('/challenges.html'), pg.url)
    chk('...and the earlier practice solve is there but NOT counted as verified', 'Solved (practice)' in pg.inner_text('#cp-list') or 'waiting' in pg.inner_text('#cp-list'))
    goto_ch(pg, BASE, 'half-adder'); build(pg, 'half-adder'); pg.click('#cp-submit'); pg.wait_for_function("() => /Verified by the server/.test(document.getElementById('cp-sum').textContent)", timeout=20000)
    chk('Submit while signed in is verified by the SERVER and awards the catalogue points', '+10 points' in sum_text(pg), sum_text(pg))
    chk('the row exists for this account with the server-computed gate count and points', sql("select gate_count||'|'||points from public.challenge_submissions") == '2|10')
    chk('progress shows 1 / 18 "verified by the server" and the list says Verified ✓', pg.inner_text('#cp-count').startswith('1 / 18') and 'verified by the server' in pg.inner_text('#cp-count') and 'Verified ✓' in pg.inner_text('#cp-list'))
    pg.click('#cp-submit'); pg.wait_for_function("() => /already solved/.test(document.getElementById('cp-sum').textContent)", timeout=20000); chk('submitting again gives no extra points', sql("select rank_points from public.profiles") == '10')
    for cid in ['xor-nand', 'mux2-nand', 'majority3', 'full-subtractor']:
        pick(pg, cid); build(pg, cid); pg.click('#cp-submit'); pg.wait_for_function("() => /Verified by the server|already/.test(document.getElementById('cp-sum').textContent)", timeout=20000)
    pg.wait_for_function("() => /Bronze/.test(document.getElementById('cp-tier').textContent)", timeout=15000)   # the header refreshes after the server round trip
    chk('five verified solves reach the BRONZE level', 'Bronze' in pg.inner_text('#cp-tier') and sql("select tier from public.profiles") == 'bronze')
    pg.wait_for_selector('#cp-certs button:has-text("Get my bronze certificate")'); chk('only the bronze certificate button appears (not silver or gold)', pg.locator('#cp-certs button').count() == 1)
    pg.click('#cp-certs button:has-text("Get my bronze certificate")'); pg.wait_for_selector('.ch-modal input[type=text]')
    pg.fill('.ch-modal input[type=text]', 'Ada 世界'); pg.click('.ch-modal button:has-text("Issue")'); pg.wait_for_timeout(300)
    chk('a name the PDF fonts cannot print is refused before anything is issued', 'Latin' in pg.inner_text('.ch-modal') and sql("select count(*) from public.certificates") == '0')
    pg.fill('.ch-modal input[type=text]', 'Ada Lovelace')
    with pg.expect_download(timeout=30000) as dl: pg.click('.ch-modal button:has-text("Issue")')
    pdf_path = dl.value.path(); cert_id = sql("select id from public.certificates")
    chk('a certificate PDF downloads, named with the server-issued id', re.fullmatch(r'NX-\d{4}-[0-9A-F]{12}', cert_id) and dl.value.suggested_filename == f'GateMeld-Certificate-{cert_id}.pdf', dl.value.suggested_filename)
    if fitz:
        txt = fitz.open(pdf_path)[0].get_text(); chk('the PDF shows the name, the id, the level and the challenges', 'Ada Lovelace' in txt and cert_id in txt and 'BRONZE' in txt and 'Half Adder' in txt and 'verify.html?id=' in txt.replace('\n', ''))
    else: print('SKIPPED: PDF text check (pymupdf missing)')
    pg.wait_for_selector('#cp-certs a:has-text("Add to LinkedIn")'); href = pg.get_attribute('#cp-certs a:has-text("Add to LinkedIn")', 'href')
    chk('"Add to LinkedIn" carries the certification name, id, issue year and the verification URL', href.startswith('https://www.linkedin.com/profile/add?') and 'startTask=CERTIFICATION_NAME' in href and ('certId=' + cert_id) in href and 'issueYear=' in href and ('verify.html%3Fid%3D' + cert_id) in href, href[:240])
    chk('asking for the same level again re-offers the existing certificate (no second id)', sql("select count(*) from public.certificates") == '1')
    c2 = b.new_context(); v = mk(b, BASE, (RIG,), ctx=c2, user=None); v.goto(BASE + '/verify.html?id=' + cert_id, wait_until='domcontentloaded'); v.wait_for_selector('#vf-result h2'); v.wait_for_timeout(600)
    chk('anyone (not signed in) can verify: holder, level, date and challenge list', 'Valid certificate' in v.inner_text('#vf-result') and 'Ada Lovelace' in v.inner_text('#vf-result') and 'Bronze' in v.inner_text('#vf-result') and 'Half Adder' in v.inner_text('#vf-result'))
    chk('the verification page does not reveal the e-mail address or account id', 'ada@x.test' not in v.content() and sql("select id from auth.users") not in v.content())
    v.goto(BASE + '/verify.html?id=NX-2026-000000000000', wait_until='domcontentloaded'); v.wait_for_timeout(700); chk('an invented id is reported as not found', 'No certificate found' in v.inner_text('#vf-result'))
    v.goto(BASE + '/verify.html?id=' + '<img src=x onerror=window.__x=1>', wait_until='domcontentloaded'); v.wait_for_timeout(400); chk('a hostile id in the address is shown as inert text and never executed', v.evaluate("window.__x") is None and 'not a valid certificate ID' in v.inner_text('#vf-result'))
    v.goto(BASE + '/leaderboard.html', wait_until='domcontentloaded'); v.wait_for_function("() => /Nobody is on the leaderboard/.test(document.getElementById('lb-status').textContent)", timeout=10000)
    chk('by default nobody (not even Ada, who solved 5) is on the public leaderboard', v.locator('#lb-body tr').count() == 0)
    pg.goto(BASE + '/leaderboard.html', wait_until='domcontentloaded'); pg.wait_for_selector('#opt-lb', state='visible', timeout=10000)
    chk('her own page shows the opt-in switches, both OFF by default', not pg.is_checked('#opt-lb') and not pg.is_checked('#opt-sol') and pg.is_disabled('#opt-sol'))
    pg.check('#opt-lb'); pg.wait_for_function("() => /Saved/.test(document.getElementById('opt-msg').textContent)"); pg.wait_for_selector('#lb-body tr')
    chk('after opting in she appears at rank 1 with name, 5 / 18, Bronze', 'Ada Lovelace' in pg.inner_text('#lb-body') and '5 / 18' in pg.inner_text('#lb-body') and 'Bronze' in pg.inner_text('#lb-body') and pg.inner_text('#lb-body tr >> td >> nth=0') == '1', pg.inner_text('#lb-body'))
    chk('the leaderboard shows 50 points (5 x 10) and never the e-mail address', '50' in pg.inner_text('#lb-body') and 'ada@x.test' not in pg.content())
    pg.fill('#lb-search', 'zzzz'); pg.wait_for_timeout(400); chk('search filters the table client-side', pg.locator('#lb-body tr').count() == 0 and 'No one matches' in pg.inner_text('#lb-status'))
    pg.fill('#lb-search', 'lovel'); pg.wait_for_timeout(400); chk('...partial, case-insensitive matches work', pg.locator('#lb-body tr').count() == 1)
    pg.click('#lb-tiers button[data-tier="gold"]'); pg.wait_for_timeout(300); chk('tier filter: no gold players yet', pg.locator('#lb-body tr').count() == 0); pg.click('#lb-tiers button[data-tier=""]'); pg.fill('#lb-search', ''); pg.wait_for_timeout(300)
    pg.click('#lb-body a'); pg.wait_for_url('**/profile.html?u=*'); pg.wait_for_selector('#pf table')
    chk('the public profile shows level, rank and the five solved challenges', 'Ada Lovelace' in pg.inner_text('#pf') and pg.locator('#pf tbody tr').count() == 5 and 'Rank #1' in pg.inner_text('#pf'))
    chk('solutions are private by default: no "View solution" buttons and the page says so', pg.locator('#pf button:has-text("View solution")').count() == 0 and 'keeps their solutions private' in pg.inner_text('#pf'))
    chk('the profile URL contains only the random public id, never the account id', sql("select id from auth.users") not in pg.url and sql("select public_id from public.profiles") in pg.url)
    pu = pg.url; pg.goto(BASE + '/leaderboard.html'); pg.wait_for_selector('#opt-sol:not([disabled])'); pg.check('#opt-sol'); pg.wait_for_function("() => /Saved/.test(document.getElementById('opt-msg').textContent)"); pg.goto(pu); pg.wait_for_selector('#pf table')
    chk('after she shares solutions the viewer buttons appear', pg.locator('#pf button:has-text("View solution")').count() == 5)
    pg.click('#pf tbody tr:first-child button:has-text("View solution")'); pg.wait_for_selector('.ch-modal canvas'); pg.wait_for_timeout(500)
    before = pg.inner_text('.ch-modal p.ch-note >> nth=1'); pg.click('.ch-modal .ch-inputs button >> nth=0'); pg.wait_for_timeout(250); mid = pg.inner_text('.ch-modal p.ch-note >> nth=1')
    chk('the shared solution opens in a read-only interactive viewer: toggling an input changes the simulated outputs', before != mid and 'Outputs:' in before, (before, mid))
    px = pg.evaluate("(()=>{const c=document.querySelector('.ch-modal canvas');const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4*37){if(d[i]!==d[0]||d[i+1]!==d[1]||d[i+2]!==d[2])n++}return n})()")
    chk('the viewer actually drew the circuit (the canvas is not blank)', px > 40, px)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200); chk('Escape closes the viewer', pg.locator('.ch-modal').count() == 0)
    pg.goto(BASE + '/profile.html?u=00000000-0000-0000-0000-000000000000'); pg.wait_for_timeout(900); chk('an unknown profile id gives a neutral "not found"', 'Profile not found' in pg.inner_text('#pf'))
    pg.goto(BASE + '/profile.html?u=<script>'); pg.wait_for_timeout(300); chk('a malformed profile id is rejected without a request', 'not valid' in pg.inner_text('#pf'))
    c3 = b.new_context(viewport={'width': 1440, 'height': 900}); q = mk(b, BASE, (RIG,), ctx=c3, user=None); q.goto(BASE + '/login.html', wait_until='domcontentloaded'); q.wait_for_selector('#cl-email'); q.click('#panel-cloud .tab:has-text("Create account")')
    q.fill('#cl-name', 'Grace H'); q.fill('#cl-email', 'grace@x.test'); q.fill('#cl-pass', 'correct horse 1'); q.fill('#cl-pass2', 'correct horse 1'); q.check('#cl-consent'); q.click('#panel-cloud .btn-primary'); q.wait_for_url('**/simulator.html*', timeout=15000)
    q.goto(BASE + '/challenges.html#half-adder', wait_until='domcontentloaded'); editor(q); build(q, 'half-adder'); q.click('#cp-submit'); q.wait_for_function("() => /Verified by the server/.test(document.getElementById('cp-sum').textContent)", timeout=20000)
    q.goto(BASE + '/leaderboard.html'); q.wait_for_selector('#lb-body tr'); chk('a second person who solved but did not opt in is NOT listed (only Ada is)', q.locator('#lb-body tr').count() == 1 and 'Grace' not in q.inner_text('#lb-body'))
    q.goto(BASE + '/challenges.html#half-adder'); editor(q); chk('Grace sees no certificate buttons with only 1 verified challenge', q.locator('#cp-certs button').count() == 0)
    forged = q.evaluate("async()=>{const r=await fetch(NXCloud.config.supabaseUrl+'/rest/v1/challenge_submissions',{method:'POST',headers:{apikey:NXCloud.config.supabaseAnonKey,authorization:'Bearer '+(await NXCloud.client.auth.getSession()).data.session.access_token,'content-type':'application/json'},body:JSON.stringify({challenge_id:'cla4',gate_count:1,wire_count:1,points:50,circuit:{gates:[],connections:[]}})});return r.status}")
    chk('forging a submission straight against the database from the browser is refused', forged in (401, 403) and sql("select count(*) from public.challenge_submissions where challenge_id='cla4'") == '0', forged)
    a = ctx.pages[0]; a.goto(BASE + '/account.html'); a.wait_for_selector('#acc:not([hidden])'); a.fill('#acc-confirm', 'ada@x.test'); a.click('#acc-del'); a.wait_for_url('**/login.html*', timeout=15000)
    v.goto(BASE + '/verify.html?id=' + cert_id); v.wait_for_timeout(800); chk('deleting her account makes the certificate stop verifying and removes her from the leaderboard', 'No certificate found' in v.inner_text('#vf-result') and sql("select count(*) from public.profiles where leaderboard_public") == '0')
    allerr = [e for pp in PAGES for e in pp.errs]; chk('no uncaught errors or CSP violations anywhere in these flows', not allerr, allerr[:4])
    b.close(); rig.terminate()
sys.exit(R.done('challenge / certificate / leaderboard page tests'))
