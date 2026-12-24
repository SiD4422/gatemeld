import http.server
import socketserver
import os
import json
import sys

PORT = int(os.environ.get('PORT', sys.argv[1] if len(sys.argv) > 1 else 3000))
ROOT = os.path.dirname(os.path.abspath(__file__))

HEADERS = {}
hp = os.path.join(ROOT, 'vercel.json')
if os.path.exists(hp):
    try:
        with open(hp, 'r', encoding='utf-8') as f:
            for rule in json.load(f).get('headers', []):
                for h in rule.get('headers', []):
                    HEADERS[h['key']] = h['value']
    except Exception:
        pass

class NodexiHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        for k, v in HEADERS.items():
            if k.lower() == 'link':
                continue
            self.send_header(k, v)
        super().end_headers()

    def translate_path(self, path):
        p = super().translate_path(path)
        if not os.path.exists(p) and os.path.exists(p + '.html'):
            return p + '.html'
        return p

def run_server():
    global PORT
    socketserver.TCPServer.allow_reuse_address = True
    for attempt in range(10):
        try:
            with socketserver.TCPServer(('127.0.0.1', PORT), NodexiHandler) as httpd:
                print(f"Nodexi server running at: http://localhost:{PORT}")
                sys.stdout.flush()
                httpd.serve_forever()
                break
        except OSError as e:
            if e.winerror == 10048 or "already in use" in str(e).lower():
                PORT += 1
            else:
                raise

if __name__ == '__main__':
    run_server()
