#!/usr/bin/env python3
"""Feedback widget states, with Supabase REST endpoints stubbed locally in Chromium.
   Verifies delivery confirmation, timeout recovery, rejection, unreachable storage, unconfigured state, XSS safety, and pending indicator."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from ui_common import *
from playwright.sync_api import sync_playwright

srv, BASE = start(); R = Results(); chk = R.check

def page(b, rpc_handler, post_handler, cfg=None, abort_all_api=False, notify_handler=None):
    pg = new_page(b, BASE, user='Tester')
    pg.unroute_all() if hasattr(pg, 'unroute_all') else None
    if cfg is None:
        cfg = {'supabaseUrl': 'https://fbtest.supabase.co', 'supabaseAnonKey': 'anon-key-test', 'oauthProviders': []}
    cfg_js = f"window.NX_CONFIG = {json.dumps(cfg)};"
    def handler(route):
        u = route.request.url
        if u.endswith('/nx-config.js'):
            return route.fulfill(body=cfg_js, content_type='text/javascript')
        if u.startswith(BASE):
            return route.continue_()
        if abort_all_api:
            return route.abort()
        if '/functions/v1/notify-feedback' in u:
            return notify_handler(route) if notify_handler else route.fulfill(status=200, content_type='application/json', body='{"ok":true,"sent":1}')
        if '/rest/v1/rpc/get_feedback_messages' in u:
            return rpc_handler(route)
        if '/rest/v1/feedback_messages' in u:
            return post_handler(route)
        return route.abort()
    pg.route('**/*', handler)
    pg.goto(BASE + '/feedback.html', wait_until='domcontentloaded')
    pg.wait_for_timeout(450)
    return pg

def send(pg, text):
    pg.fill('#gtx-fb-message', text)
    pg.evaluate("document.getElementById('gtx-fb-form').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}))")

with sync_playwright() as p:
    b = p.chromium.launch()

    # A. server confirms -> "Sent" and thread refreshes
    rows = []
    def rpc_ok(route):
        route.fulfill(status=200, content_type='application/json', body=json.dumps(rows))
    def post_ok(route):
        body = json.loads(route.request.post_data or '{}')
        pg.evaluate("p => window.__sent = (window.__sent||[]).concat([p])", body)
        rows.append({
            'id': 'row-1',
            'session_id': body['session_id'],
            'name': body.get('name'),
            'message': body['message'],
            'is_developer': False,
            'created_at': '2026-12-24T12:00:00Z'
        })
        route.fulfill(status=201, body='')

    def notify_ok(route):
        body = json.loads(route.request.post_data or '{}')
        pg.evaluate("p => window.__notified = (window.__notified||[]).concat([p])", body)
        route.fulfill(status=200, content_type='application/json', body='{"ok":true,"sent":1}')

    pg = page(b, rpc_ok, post_ok, notify_handler=notify_ok)
    chk('connected: form enabled, no error status',
        pg.evaluate("!document.getElementById('gtx-fb-message').disabled")
        and 'reach' not in pg.evaluate("document.getElementById('gtx-fb-feed').textContent"))
    send(pg, 'hello from the test'); pg.wait_for_timeout(450)
    chk('confirmed delivery shows "Sent"',
        'Sent' in pg.evaluate("document.getElementById('gtx-fb-form-msg').textContent"),
        pg.evaluate("document.getElementById('gtx-fb-form-msg').textContent"))
    chk('payload carries message and 128-bit session_id',
        pg.evaluate("window.__sent[0].message") == 'hello from the test'
        and pg.evaluate("/^sid_[0-9a-f]{32}$/.test(window.__sent[0].session_id)"),
        pg.evaluate("window.__sent"))
    chk('confirmed submit triggers notify-feedback Edge Function with session_id and page',
        pg.evaluate("(window.__notified||[]).length") == 1
        and pg.evaluate("window.__notified[0].session_id") == pg.evaluate("window.__sent[0].session_id")
        and pg.evaluate("window.__notified[0].page") == '/feedback.html',
        pg.evaluate("window.__notified"))
    chk('no page errors', not pg.errs, pg.errs); pg.close()

    # B. server never answers (timeout) -> must NOT claim success; text restored
    pg = page(b, lambda r: r.fulfill(status=200, content_type='application/json', body='[]'), lambda r: None)
    send(pg, 'will not arrive')
    pg.wait_for_timeout(300)
    chk('pending message is shown as "Sending…", not as delivered',
        'Sending' in pg.evaluate("document.getElementById('gtx-fb-feed').textContent"))
    pg.wait_for_timeout(12600)
    msg = pg.evaluate("document.getElementById('gtx-fb-form-msg').textContent")
    chk('unconfirmed delivery never says "Sent"', 'Sent' not in msg and 'Not confirmed' in msg, msg)
    chk('unconfirmed delivery restores typed text and re-enables Send',
        pg.evaluate("document.getElementById('gtx-fb-message').value") == 'will not arrive'
        and pg.evaluate("!document.getElementById('gtx-fb-send-btn').disabled"))
    pg.close()

    # C. server rejects -> error, text restored
    pg = page(b, lambda r: r.fulfill(status=200, content_type='application/json', body='[]'),
                 lambda r: r.fulfill(status=403, content_type='application/json', body='{"message":"permission-denied"}'))
    send(pg, 'rejected'); pg.wait_for_timeout(350)
    chk('rejected write shows error and keeps text',
        'Sent' not in pg.evaluate("document.getElementById('gtx-fb-form-msg').textContent")
        and pg.evaluate("document.getElementById('gtx-fb-message').value") == 'rejected')
    pg.close()

    # D. Supabase unreachable -> clear failure state, form disabled
    pg = page(b, None, None, abort_all_api=True)
    feed = pg.evaluate("document.getElementById('gtx-fb-feed').textContent")
    chk('storage unreachable: visible failure state', 'reach feedback storage' in feed, feed)
    chk('storage unreachable: form is disabled',
        pg.evaluate("document.getElementById('gtx-fb-message').disabled && document.getElementById('gtx-fb-send-btn').disabled"))
    chk('storage unreachable: no unhandled errors escape', not [e for e in pg.errs if 'PAGEERR' in e], pg.errs)
    pg.close()

    # E. unconfigured NX_CONFIG -> form disabled cleanly
    pg = page(b, None, None, cfg={'supabaseUrl': '', 'supabaseAnonKey': ''})
    chk('unconfigured deployment disables form cleanly',
        pg.evaluate("document.getElementById('gtx-fb-message').disabled && document.getElementById('gtx-fb-send-btn').disabled"))
    pg.close()

    # F. message/name with HTML rendered as inert text (XSS check)
    xss_rows = [{
        'id': 'x1', 'session_id': 'other',
        'name': '<b>n</b>', 'message': '<img src=x onerror=window.__pwn=1>',
        'is_developer': False, 'created_at': '2026-12-24T12:00:00Z'
    }]
    pg = page(b, lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(xss_rows)), lambda r: None)
    chk('feed renders message/name as inert text (no XSS)',
        pg.evaluate("window.__pwn") is None and pg.evaluate("document.querySelectorAll('#gtx-fb-feed img, #gtx-fb-feed b').length") == 0)
    pg.close()

    # G. legacy Firebase config/host is gone
    fb_src = open(os.path.join(ROOT, 'feedback-tab.js'), encoding='utf-8').read()
    chk('feedback-tab.js has no gateonix-86df2 or gstatic firebase reference',
        'gateonix-86df2' not in fb_src and 'gstatic.com/firebasejs' not in fb_src)

    b.close()
sys.exit(R.done('feedback widget tests'))
