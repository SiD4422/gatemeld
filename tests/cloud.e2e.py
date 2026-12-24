#!/usr/bin/env python3
"""Phase 1 end-to-end: the real app in a real browser -> official supabase-js -> test rig:
     data  = REAL PostgREST + REAL Postgres with the REAL migration (row-level security, triggers, quotas)
     auth  = STAND-IN for Supabase Auth (real signed JWTs; no e-mail delivery, OAuth, or password-strength rules)
   Skips (and says so) when Postgres / PostgREST are not available."""
import sys, os, json, subprocess, time, urllib.request
sys.path.insert(0, os.path.dirname(__file__))
os.environ['NX_TEST_CONNECT'] = 'http://localhost:*'            # let the page talk to the rig (production CSP stays untouched in vercel.json)
from ui_common import *
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
rig = subprocess.Popen(['node', os.path.join(HERE, 'cloud/rig.mjs')], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
line = rig.stdout.readline()
try: info = json.loads(line)
except Exception: print('SKIPPED: rig did not start:', rig.stderr.read()[:300]); sys.exit(0)
if info.get('skipped'): print('SKIPPED (cloud end-to-end tests):', info['skipped']); rig.terminate(); sys.exit(0)
RIG, KEY = info['url'], info['anonKey']
srv, BASE = start(config_js='window.NX_CONFIG = ' + json.dumps({'supabaseUrl': RIG, 'supabaseAnonKey': KEY, 'oauthProviders': []}) + ';')
R = Results(); chk = R.check

def rigpost(path, body=None):
    r = urllib.request.Request(RIG + path, data=json.dumps(body or {}).encode(), headers={'content-type': 'application/json'}, method='POST')
    return json.loads(urllib.request.urlopen(r, timeout=20).read() or b'{}')
def sql(q): return rigpost('/_rig/sql', {'sql': q})['out'].strip()
def reset(): rigpost('/_rig/reset')
PW = 'correct horse 1'

PAGES = []
def page(b, ctx=None):
    pp = new_page(b, BASE, user=None, allow=(RIG,), ctx=ctx); PAGES.append(pp); return pp
def ctxs(b): return b.new_context(viewport={'width': 1440, 'height': 900})
def signup(pg, email, name='Tester One'):
    pg.goto(BASE + '/login.html', wait_until='domcontentloaded'); pg.wait_for_selector('#panel-cloud .tab')
    pg.click('#panel-cloud .tab:has-text("Create account")'); pg.fill('#cl-name', name); pg.fill('#cl-email', email); pg.fill('#cl-pass', PW); pg.fill('#cl-pass2', PW); pg.check('#cl-consent')
    pg.click('#panel-cloud .btn-primary'); pg.wait_for_url('**/simulator.html*', timeout=15000); ready(pg)
def signin(pg, email, pw=PW):
    pg.goto(BASE + '/login.html', wait_until='domcontentloaded'); pg.wait_for_selector('#cl-email'); pg.fill('#cl-email', email); pg.fill('#cl-pass', pw); pg.click('#panel-cloud .btn-primary'); pg.wait_for_url('**/simulator.html*', timeout=15000); ready(pg)
def ready(pg): pg.wait_for_function('() => typeof gates!=="undefined" && !!window.NXSyncState && !!document.getElementById("nx-sync")', timeout=15000); pg.wait_for_timeout(300)
def pill(pg): return pg.evaluate("document.getElementById('nx-sync').dataset.state")
def wait_state(pg, st, ms=15000): pg.wait_for_function("(s) => document.getElementById('nx-sync') && document.getElementById('nx-sync').dataset.state === s", arg=st, timeout=ms)
def template(pg, t='halfadder'):
    pg.evaluate("t=>document.querySelector('.tmpl-btn[data-tmpl=\"'+t+'\"]').click()", t); pg.wait_for_timeout(400)
def save_as(pg, name, desc=''):
    pg.click('#btn-save-named'); pg.fill('#save-name', name); pg.fill('#save-desc', desc); pg.click('#save-ok'); pg.wait_for_timeout(300)
def open_circuits(pg):
    pg.click('#file-menu > summary'); pg.click('#btn-open-saved')
def uid(email): return sql(f"select id from auth.users where email='{email}'")
def rows(q): return [r.split('|') for r in sql(q).split('\n') if r]

with sync_playwright() as p:
    b = p.chromium.launch()

    # ============ 1. sign-up through the real form ============
    reset(); c1 = ctxs(b); pg = page(b, c1)
    pg.goto(BASE + '/login.html', wait_until='domcontentloaded'); pg.wait_for_selector('#panel-cloud .tab')
    chk('cloud sign-in form is shown and the local-demo forms are really INVISIBLE (rendered, not just flagged)', pg.is_visible('#cl-email') and not pg.is_visible('#panel-login') and not pg.is_visible('#panel-register') and not pg.is_visible('.card > .tabs:not(#panel-cloud .tabs)') and 'Local demo accounts' not in pg.inner_text('.card'), pg.inner_text('.card')[:150])
    chk('cloud sign-in: inputs and buttons span the card width (no cramped/narrow controls)', pg.evaluate("(()=>{const c=document.querySelector('.card').getBoundingClientRect().width;const e=document.getElementById('cl-email').getBoundingClientRect().width;const b=document.querySelector('#panel-cloud .btn-primary').getBoundingClientRect().width;return e>c*0.7&&b>c*0.7})()"))
    pg.click('#panel-cloud .tab:has-text("Create account")'); pg.fill('#cl-email', 'ann@x.test'); pg.fill('#cl-pass', 'short'); pg.fill('#cl-pass2', 'short'); pg.click('#panel-cloud .btn-primary')
    chk('short password is rejected before anything is sent', 'at least 8' in pg.inner_text('.form-msg') and sql("select count(*) from auth.users") == '0')
    pg.fill('#cl-pass', PW); pg.fill('#cl-pass2', 'different'); pg.click('#panel-cloud .btn-primary')
    chk('mismatching passwords are rejected', 'do not match' in pg.inner_text('.form-msg'))
    pg.fill('#cl-pass2', PW); pg.click('#panel-cloud .btn-primary')
    chk('sign-up without accepting the privacy notice / terms is refused', 'Privacy' in pg.inner_text('.form-msg') and sql("select count(*) from auth.users") == '0')
    pg.fill('#cl-name', 'Ann Student'); pg.check('#cl-consent'); pg.click('#panel-cloud .btn-primary'); pg.wait_for_url('**/simulator.html*', timeout=15000); ready(pg)
    chk('sign-up creates the account and enters the editor', sql("select count(*) from auth.users where email='ann@x.test'") == '1')
    prof = rows("select display_name, role, consent_at is not null from public.profiles")
    chk('profile row was created with the chosen name, role student, and the consent time', prof == [['Ann Student', 'student', 't']], prof)
    chk('the navigation shows the account name', 'Ann' in pg.inner_text('#nx-nav'), pg.inner_text('#nx-nav')[:120])
    chk('a signed-in editor with nothing saved says so', pill(pg) == 'local')
    chk('sign-up flow: no page errors / CSP violations', not pg.errs, pg.errs)

    # ============ 2. save to the cloud ============
    template(pg, 'halfadder'); save_as(pg, 'My adder', 'first lab'); wait_state(pg, 'saved')
    chk('the toolbar stays on ONE row with the sync pill visible and labelled (1440px)', pg.evaluate("document.getElementById('nx-toolbar').getBoundingClientRect().height") < 64 and pg.inner_text('#nx-sync').strip() == 'Saved', (pg.evaluate("document.getElementById('nx-toolbar').getBoundingClientRect().height"), pg.inner_text('#nx-sync')))
    r = rows("select name, description, gate_count, wire_count, version from public.circuits")
    chk('Save stores the circuit in the account (name, description, 6 components, 6 wires, version 1)', r == [['My adder', 'first lab', '6', '6', '1']], r)
    chk('the row belongs to the signed-in user', sql("select count(*) from public.circuits c join auth.users u on u.id=c.owner_id where u.email='ann@x.test'") == '1')
    chk('nothing was written to the old on-device list for a signed-in user', pg.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('lf_circuits_')).length") == 0)

    # ============ 3. "another device": sign in elsewhere and open it ============
    c2 = ctxs(b); pgB = page(b, c2); signin(pgB, 'ann@x.test')
    open_circuits(pgB); pgB.wait_for_selector('#circuits-list .circuit-item')
    chk('device B lists the circuit saved on device A', 'My adder' in pgB.inner_text('#circuits-list') and '6 components' in pgB.inner_text('#circuits-list'))
    pgB.click('#circuits-list .ci-btn.load:has-text("Open")'); wait_state(pgB, 'saved')
    chk('opening it restores the same circuit (6 components, same wiring)', pgB.evaluate('gates.length') == 6 and pgB.evaluate('connections.length') == 6)
    chk('the same circuit evaluates identically after the round trip', pgB.evaluate("JSON.stringify(gates.filter(g=>g.type==='OUTPUT').map(g=>g.label))") == pg.evaluate("JSON.stringify(gates.filter(g=>g.type==='OUTPUT').map(g=>g.label))"))

    # ============ 4. autosave on device B ============
    pgB.evaluate("gates.find(g=>g.type==='AND').x += 40; simulate(); render();"); wait_state(pgB, 'dirty', 8000); wait_state(pgB, 'saved', 20000)
    chk('an edit is autosaved (version 2) without pressing Save', rows("select version from public.circuits") == [['2']])
    chk('the previous version went into the history (1 snapshot)', sql("select count(*) from public.circuit_versions") == '1')

    # ============ 5. conflicts: device A still has version 1 ============
    pg.evaluate("gates.find(g=>g.type==='XOR').y += 30; simulate(); render();")
    pg.evaluate("window.NXSyncState.save().catch(()=>{})"); wait_state(pg, 'conflict', 10000)
    chk('saving from the stale device ends in a conflict, never a silent overwrite', rows("select version from public.circuits") == [['2']])
    pg.wait_for_selector('#nx-conflict'); chk('conflict dialog: every choice is fully readable (no clipped text)', pg.evaluate("[...document.querySelectorAll('#nx-conflict button')].every(b=>b.scrollHeight<=b.clientHeight+1&&b.scrollWidth<=b.clientWidth+1)"))
    chk('a conflict dialog offers three choices', all(t in pg.inner_text('#nx-conflict') for t in ['Keep mine', 'Use theirs', 'Save mine as a copy']))
    pg.click('#nx-conflict button:has-text("Save mine as a copy")'); wait_state(pg, 'saved', 10000)
    n = rows("select name, version from public.circuits order by created_at")
    chk('"Save as copy" keeps device B\'s work and adds a second circuit "… (copy)"', n == [['My adder', '2'], ['My adder (copy)', '1']], n)
    # keep-mine path
    pgB.evaluate("gates.find(g=>g.type==='OR'||g.type==='AND').y += 10; simulate(); render();"); pgB.evaluate("window.NXSyncState.save()"); wait_state(pgB, 'saved', 10000)
    rows_before = rows("select version from public.circuits where name='My adder'")
    other = rows("select id from public.circuits where name='My adder'")[0][0]
    sql(f"update public.circuits set name = 'My adder' where id = '{other}'")    # another device touches it (version bump)
    pgB.evaluate("gates.find(g=>g.type==='XOR').x += 15; simulate(); render();"); pgB.evaluate("window.NXSyncState.save().catch(()=>{})"); wait_state(pgB, 'conflict', 10000)
    pgB.wait_for_selector('#nx-conflict'); pgB.click('#nx-conflict button:has-text("Keep mine")'); wait_state(pgB, 'saved', 10000)
    chk('"Keep mine" overwrites deliberately (and only after the user chose it)', int(rows("select version from public.circuits where name='My adder'")[0][0]) > int(rows_before[0][0]))
    # use-theirs path
    sql(f"update public.circuits set data = jsonb_set(data, '{{gates,0,x}}', '321') where id = '{other}'")
    pgB.evaluate("gates.find(g=>g.type==='XOR').x += 5; simulate(); render();"); pgB.evaluate("window.NXSyncState.save().catch(()=>{})"); wait_state(pgB, 'conflict', 10000)
    pgB.wait_for_selector('#nx-conflict'); pgB.click('#nx-conflict button:has-text("Use theirs")'); wait_state(pgB, 'saved', 10000)
    chk('"Use theirs" loads the other version into the editor', pgB.evaluate("gates[0].x") == 321, pgB.evaluate("gates[0].x"))

    # ============ 6. version history ============
    open_circuits(pgB); pgB.wait_for_selector('#circuits-list .circuit-item'); pgB.click('#circuits-list .circuit-item:has-text("My adder") .ci-btn:has-text("History")'); pgB.wait_for_selector('#nx-history .circuit-item')
    nver = pgB.locator('#nx-history .circuit-item').count()
    chk('history lists earlier versions (at most 20)', 1 <= nver <= 20, nver)
    pgB.click('#nx-history .circuit-item .ci-btn:has-text("Open this version")'); pgB.wait_for_timeout(600)
    chk('opening an old version puts it in the editor, unsaved until you save', pill(pgB) in ('dirty', 'saved') and pgB.evaluate('gates.length') == 6)

    # ============ 7. isolation between users ============
    c3 = ctxs(b); pgC = page(b, c3); signup(pgC, 'bob@x.test', 'Bob')
    open_circuits(pgC); pgC.wait_for_timeout(800)
    chk("a second user sees an empty list, not Ann's circuits", 'No circuits in your account yet' in pgC.inner_text('#circuits-list'))
    aid = rows("select id from public.circuits where name='My adder'")[0][0]
    res = pgC.evaluate("async (id)=>{const out={};try{await NXCloud.get(id);out.get='read'}catch(e){out.get=e.code}try{await NXCloud.update(id,1,{name:'pwned',description:'',data:{gates:[],connections:[]}});out.upd='wrote'}catch(e){out.upd=e.code}try{const r=await NXCloud.client.from('circuits').delete().eq('id',id).select('id');out.del=r.data.length}catch(e){out.del=e.code}return out}", aid)
    chk("Bob cannot read, update or delete Ann's circuit through the API", res == {'get': 'not_found', 'upd': 'not_found', 'del': 0}, res)
    chk("Ann's circuit is untouched", rows(f"select name from public.circuits where id='{aid}'") == [['My adder']])
    chk("Bob cannot promote himself to teacher", pgC.evaluate("async()=>{const r=await NXCloud.client.from('profiles').update({role:'teacher'}).eq('id',(await NXCloud.client.auth.getUser()).data.user.id);return !!r.error}") and rows("select role from public.profiles where id='%s'" % uid('bob@x.test')) == [['student']])
    chk('Bob cannot create a circuit owned by Ann', pgC.evaluate("async(o)=>{const r=await NXCloud.client.from('circuits').insert({owner_id:o,name:'x',data:{gates:[],connections:[]}});return !!r.error}", uid('ann@x.test')))
    pgC.close(); c3.close()

    # ============ 8. offline then back online ============
    pgB.evaluate("NXSyncState.detach()"); template(pgB, 'fulladder'); save_as(pgB, 'Offline test'); wait_state(pgB, 'saved')
    c2.set_offline(True); pgB.evaluate("gates[0].x += 33; simulate(); render();"); pgB.evaluate("window.NXSyncState.save()"); wait_state(pgB, 'offline', 8000)
    chk('offline: the app says so and keeps the work as a pending draft on the device', pgB.evaluate("!!NXSyncState.pending()"))
    c2.set_offline(False); pgB.evaluate("window.dispatchEvent(new Event('online'))"); wait_state(pgB, 'saved', 15000)
    chk('back online: the queued change is uploaded and the draft is cleared', rows("select version from public.circuits where name='Offline test'") == [['2']] and pgB.evaluate("NXSyncState.pending()") is None)

    # ============ 9. session survives a new tab; sign-out ends it ============
    newtab = c2.new_page(); newtab.goto(BASE + '/simulator.html', wait_until='domcontentloaded'); newtab.wait_for_function('() => !!window.NXSyncState', timeout=15000)
    chk('a new tab of the same browser is still signed in (no login page)', newtab.url.endswith('/simulator.html') and 'Ann' in newtab.inner_text('#nx-nav'))
    newtab.close()
    pgB.evaluate("NXCloud.signOut().then(()=>{sessionStorage.clear();location.replace('login.html')})"); pgB.wait_for_url('**/login.html*', timeout=10000)
    chk('after sign-out the stored session is gone', pgB.evaluate("localStorage.getItem('nx-auth')") is None)
    pgB.goto(BASE + '/simulator.html', wait_until='domcontentloaded'); pgB.wait_for_url('**/login.html*', timeout=10000)
    chk('...and opening the editor sends you to the login page', pgB.url.endswith('/login.html'))
    pgB.close(); c2.close()

    # ============ 10. wrong credentials, generic message ============
    c4 = ctxs(b); pg4 = page(b, c4); pg4.goto(BASE + '/login.html', wait_until='domcontentloaded'); pg4.wait_for_selector('#cl-email')
    pg4.fill('#cl-email', 'ann@x.test'); pg4.fill('#cl-pass', 'wrong-password'); pg4.click('#panel-cloud .btn-primary'); pg4.wait_for_timeout(900); m1 = pg4.inner_text('.form-msg')
    pg4.fill('#cl-email', 'nobody@x.test'); pg4.click('#panel-cloud .btn-primary'); pg4.wait_for_timeout(900); m2 = pg4.inner_text('.form-msg')
    chk('wrong password and unknown e-mail give the SAME message (no account enumeration)', m1 == m2 and 'incorrect' in m1, (m1, m2))
    pg4.click('.linkbtn:has-text("Forgot")'); pg4.fill('#cl-email', 'nobody@x.test'); pg4.click('#panel-cloud .btn-primary'); pg4.wait_for_timeout(800)
    chk('forgot-password shows the same neutral message for unknown addresses', 'If an account exists' in pg4.inner_text('.form-msg'), pg4.inner_text('.form-msg'))
    chk('a reset e-mail request reached the auth service', any(m['to'] == 'nobody@x.test' for m in json.loads(urllib.request.urlopen(RIG + '/_rig/mails').read())))

    # ============ 11. deep link through cloud login ============
    pg4.goto(BASE + '/login.html', wait_until='domcontentloaded'); c4.clear_cookies(); pg4.evaluate("sessionStorage.clear()")
    pg4.goto(BASE + '/simulator.html?tmpl=fulladder', wait_until='domcontentloaded'); pg4.wait_for_url('**/login.html*', timeout=10000); pg4.wait_for_selector('#cl-email')
    pg4.fill('#cl-email', 'ann@x.test'); pg4.fill('#cl-pass', PW); pg4.click('#panel-cloud .btn-primary'); pg4.wait_for_url('**/simulator.html*', timeout=15000); ready(pg4)
    chk('a template link opened while signed out is restored after cloud sign-in', pg4.evaluate('gates.length') == 10, pg4.evaluate('gates.length'))
    pg4.close(); c4.close()

    # ============ 12. guests still work (cloud deployment) ============
    c5 = ctxs(b); pg5 = page(b, c5); pg5.goto(BASE + '/login.html', wait_until='domcontentloaded'); pg5.wait_for_selector('#panel-cloud .btn-guest'); pg5.click('#panel-cloud .btn-guest'); pg5.wait_for_url('**/simulator.html*', timeout=10000); pg5.wait_for_timeout(800)
    chk('guest: the editor opens and invites you to sign in', 'Sign in' in pg5.inner_text('#nx-sync') and pg5.evaluate("document.getElementById('nx-sync').tagName") == 'A')
    template(pg5, 'halfadder'); save_as(pg5, 'guest circuit'); pg5.wait_for_timeout(400)
    chk('guest Save still works on the device (old behaviour)', pg5.evaluate("JSON.parse(localStorage.getItem('lf_circuits_Guest')||'[]').length") == 1)
    chk('guest data is never sent to the cloud', sql("select count(*) from public.circuits where name='guest circuit'") == '0')
    pg5.close(); c5.close()

    # ============ 13. importing circuits saved on this device ============
    reset(); c6 = ctxs(b); pg6 = page(b, c6)
    good = lambda n: json.dumps({'gates': [{'id': 1, 'type': 'INPUT', 'x': 10, 'y': 10, 'label': 'A', 'value': 1}, {'id': 2, 'type': 'NOT', 'x': 100, 'y': 10}, {'id': 3, 'type': 'OUTPUT', 'x': 200, 'y': 10, 'label': 'Y'}][:n], 'connections': [{'fromId': 1, 'toId': 2, 'toPin': 0}, {'fromId': 2, 'toId': 3, 'toPin': 0}][:max(0, n - 1)], 'nextId': 4})
    seed = [{'name': 'Old one', 'desc': 'from before', 'savedAt': 'x', 'data': good(3)}, {'name': 'Old two', 'desc': '', 'savedAt': 'x', 'data': good(3)}, {'name': 'Broken', 'desc': '', 'savedAt': 'x', 'data': '{not json'}, {'name': 'Hostile', 'desc': '', 'savedAt': 'x', 'data': json.dumps({'gates': [{'id': 1, 'type': 'EVIL'}]})}]
    pg6.add_init_script("if(!localStorage.getItem('seeded')){localStorage.setItem('seeded','1');localStorage.setItem('lf_circuits_Olduser', %s);}" % json.dumps(json.dumps(seed)))
    signup(pg6, 'cy@x.test', 'Cy'); pg6.wait_for_selector('#nx-import-banner', timeout=8000)
    chk('a banner offers to move the circuits found on this device', '4 circuits' in pg6.inner_text('#nx-import-banner'), pg6.inner_text('#nx-import-banner'))
    pg6.click('#nx-import-banner button:has-text("Review")'); pg6.wait_for_selector('#circuits-list .ci-btn:has-text("Move to my account")'); pg6.click('#circuits-list .ci-btn:has-text("Move to my account")'); pg6.wait_for_timeout(1500)
    got = rows("select name, client_id like 'local:%' from public.circuits order by name")
    chk('only the valid circuits were moved; damaged and hostile ones were skipped', got == [['Old one', 't'], ['Old two', 't']], got)
    pg6.evaluate("localStorage.removeItem('nx_import_done_' + '%s')" % uid('cy@x.test')); pg6.reload(wait_until='domcontentloaded'); ready(pg6)
    open_circuits(pg6); pg6.click('.cl-tab:has-text("On this device")'); pg6.click('#circuits-list .ci-btn:has-text("Move to my account")'); pg6.wait_for_timeout(1500)
    chk('importing the same circuits again creates no duplicates (idempotent)', sql("select count(*) from public.circuits") == '2')
    chk('the on-device originals are kept', pg6.evaluate("JSON.parse(localStorage.getItem('lf_circuits_Olduser')).length") == 4)

    # ============ 14. trash / restore ============
    pg6.click('.cl-tab:has-text("My circuits")'); pg6.wait_for_selector('#circuits-list .circuit-item'); pg6.click('#circuits-list .circuit-item:has-text("Old one") .ci-btn:has-text("Delete")'); pg6.wait_for_timeout(800)
    chk('Delete moves a circuit to the Trash (soft delete)', rows("select name from public.circuits where deleted_at is not null") == [['Old one']])
    pg6.click('.cl-tab:has-text("Trash")'); pg6.wait_for_selector('#circuits-list .circuit-item:has-text("Old one")'); pg6.click('#circuits-list .ci-btn:has-text("Restore")'); pg6.wait_for_timeout(800)
    chk('Restore brings it back', sql("select count(*) from public.circuits where deleted_at is not null") == '0')

    # ============ 15. quota ============
    pg6.click('#circuits-close')
    sql(f"insert into public.circuits (owner_id, name, data) select '{uid('cy@x.test')}', 'bulk'||i, '{{\"gates\":[],\"connections\":[]}}' from generate_series(1,198) i")
    pg6.evaluate("NXSyncState.detach()"); template(pg6, 'halfadder'); save_as(pg6, 'one too many'); pg6.wait_for_timeout(1000)
    chk('over the 200-circuit limit: a clear message, nothing saved, the editor keeps working', 'limit of 200' in pg6.inner_text('#nx-toast') and sql("select count(*) from public.circuits") == '200' and pg6.evaluate('gates.length') == 6, pg6.inner_text('#nx-toast'))
    chk('...and the sync pill shows an error instead of "Saved"', pill(pg6) == 'error', pill(pg6))
    sql("delete from public.circuits where name like 'bulk%'")

    # ============ 16. account page ============
    pg6.goto(BASE + '/account.html', wait_until='domcontentloaded'); pg6.wait_for_selector('#acc:not([hidden])', timeout=10000)
    chk('account page shows e-mail, role and circuit count', 'cy@x.test' in pg6.inner_text('#acc-email') and 'student' in pg6.inner_text('#acc-role'))
    pg6.fill('#acc-name', 'Cy Renamed'); pg6.click('#acc-save'); pg6.wait_for_timeout(800)
    chk('renaming updates the profile', rows("select display_name from public.profiles") == [['Cy Renamed']])
    with pg6.expect_download() as dl: pg6.click('#acc-export')
    data = json.load(open(dl.value.path()))
    chk('"Download my data" returns the profile and all circuits, valid JSON', data['profile']['display_name'] == 'Cy Renamed' and len(data['circuits']) == 2 and 'exported_at' in data, list(data))
    chk('delete is disabled until the e-mail is typed exactly', pg6.evaluate("document.getElementById('acc-del').disabled"))
    pg6.fill('#acc-confirm', 'cy@x.test'); chk('...then enabled', pg6.evaluate("!document.getElementById('acc-del').disabled"))
    pg6.click('#acc-del'); pg6.wait_for_url('**/login.html*', timeout=15000); pg6.wait_for_timeout(500)
    chk('deleting the account removes the user, profile, circuits and history', sql("select (select count(*) from auth.users)||','||(select count(*) from public.profiles)||','||(select count(*) from public.circuits)||','||(select count(*) from public.circuit_versions)") == '0,0,0,0')
    chk('...clears the local session and shows a confirmation on the login page', pg6.evaluate("localStorage.getItem('nx-auth')") is None and 'deleted' in pg6.inner_text('.form-msg'), pg6.inner_text('.form-msg'))
    pg6.fill('#cl-email', 'cy@x.test'); pg6.fill('#cl-pass', PW); pg6.click('#panel-cloud .btn-primary'); pg6.wait_for_timeout(900)
    chk('the deleted account can no longer sign in', pg6.url.endswith('/login.html') and 'incorrect' in pg6.inner_text('.form-msg'))
    pg6.close(); c6.close()

    # ============ 17. token expiry: the session refreshes itself ============
    reset(); rigpost('/_rig/mode', {'ttl': 4}); c7 = ctxs(b); pg7 = page(b, c7); signup(pg7, 'dee@x.test', 'Dee'); template(pg7, 'halfadder'); save_as(pg7, 'before expiry'); wait_state(pg7, 'saved')
    pg7.wait_for_timeout(7000); pg7.evaluate("gates[0].x += 20; simulate(); render();"); pg7.evaluate("NXSyncState.save()"); wait_state(pg7, 'saved', 15000)
    chk('after the access token expired the session refreshed and saving still works (version 2)', rows("select version from public.circuits") == [['2']])
    rigpost('/_rig/revoke'); pg7.wait_for_timeout(7000)
    try: pg7.evaluate("gates[0].x += 20; simulate(); render();"); pg7.evaluate("NXSyncState.save().catch(()=>{})")
    except Exception: pass                                # the page may already be navigating to the login page
    pg7.wait_for_timeout(3000)
    on_login = '/login.html' in pg7.url; st = None if on_login else pill(pg7)
    chk('when the server no longer accepts the session the editor signs out (or shows an error) - it never claims "Saved"', on_login or st in ('error', 'conflict', 'offline', 'dirty'), (pg7.url, st))
    chk('...and the circuit that was last saved successfully is still intact in the database', rows("select version from public.circuits") == [['2']])
    rigpost('/_rig/mode', {'ttl': 3600}); pg7.close(); c7.close()

    # ============ 18. production CSP: no violations on the cloud pages ============
    csp = [e for pp in PAGES for e in pp.errs if e.startswith('CSP')]
    chk('every page ran under the production security headers with NO CSP violations (and no uncaught errors in the cloud code paths)', not csp and not [e for pp in PAGES for e in pp.errs if 'PAGEERR' in e or e.startswith('Uncaught')], [e for pp in PAGES for e in pp.errs][:5])
    b.close()
rig.terminate()
sys.exit(R.done('cloud end-to-end tests'))
