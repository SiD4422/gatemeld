import os, threading, functools, http.server, socketserver, json
ROOT = os.environ.get('NX_ROOT') or os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
HEADERS = {}
hp = os.environ.get('NX_VERCEL_JSON') or os.path.join(ROOT, 'vercel.json')   # tests of ./dist reuse the project's real headers
if os.path.exists(hp):                       # serve with the real security headers so CSP problems surface in tests
    try:
        for rule in json.load(open(hp)).get('headers', []):
            for h in rule.get('headers', []): HEADERS[h['key']] = h['value']
    except Exception: pass
CONFIG_JS = None                         # when set, /nx-config.js is served from memory (cloud tests point it at the test rig)
EXTRA_CONNECT = os.environ.get('NX_TEST_CONNECT', '')
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if CONFIG_JS is not None and self.path.split('?')[0] == '/nx-config.js':
            b = CONFIG_JS.encode(); self.send_response(200); self.send_header('Content-Type', 'text/javascript'); self.send_header('Content-Length', str(len(b))); self.send_header('Cache-Control', 'no-store'); self.end_headers(); self.wfile.write(b); return
        super().do_GET()
    def end_headers(self):
        for k, v in HEADERS.items():
            if k.lower() == 'link': continue
            if k.lower() == 'content-security-policy' and EXTRA_CONNECT: v = v.replace('connect-src ', 'connect-src ' + EXTRA_CONNECT + ' ', 1)
            self.send_header(k, v)
        super().end_headers()
    def translate_path(self, path):          # emulate Vercel cleanUrls: /about -> about.html
        p = super().translate_path(path)
        if not os.path.exists(p) and os.path.exists(p + '.html'): return p + '.html'
        return p
def start(config_js=None):
    global CONFIG_JS
    CONFIG_JS = config_js
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f'http://localhost:{srv.server_address[1]}'
class Results:
    def __init__(self): self.r = []
    def check(self, name, cond, extra=''):
        self.r.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))
    def done(self, label):
        bad = [x for x in self.r if not x[1]]; print(f'\n{label}: {len(self.r)-len(bad)}/{len(self.r)} passed'); return 1 if bad else 0
def new_page(b, base, user='Tester', w=1440, h=900, theme=None, touch=False, allow=(), ctx=None):
    pg = ctx.new_page() if ctx else (b.new_context(viewport={'width': w, 'height': h}, has_touch=True) if touch else b).new_page(**({} if touch else {'viewport': {'width': w, 'height': h}}))
    pg.errs, pg.dialogs, pg.nav = [], [], []
    pg.on('pageerror', lambda e: pg.errs.append(str(e)[:200]))
    pg.on('console', lambda m: pg.errs.append('CSP/console: ' + m.text[:200]) if m.type == 'error' and ('Content Security Policy' in m.text or 'Refused to' in m.text) else None)
    pg.on('framenavigated', lambda f: pg.nav.append(f.url.replace(base, '')) if f == pg.main_frame else None)
    pg.route(lambda u: not u.startswith(base) and not u.startswith(('data:', 'blob:')) and not any(u.startswith(a) for a in allow), lambda r: r.abort())
    def on_dialog(d): pg.dialogs.append(d.message); d.accept()
    pg.on('dialog', on_dialog)
    init = "window.__rej=[];addEventListener('unhandledrejection',e=>window.__rej.push(String(e.reason)));"
    if user: init += f"sessionStorage.setItem('lf_user','{user}');"
    if theme: init += f"localStorage.setItem('lf_theme','{theme}');"
    pg.add_init_script(init); return pg
