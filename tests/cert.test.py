#!/usr/bin/env python3
"""Certificates, end to end: cert.js + vendored jsPDF/qrcode build real PDFs; each PDF is RASTERISED and its QR code is DECODED
   (OpenCV) and compared with the verification URL; page text is extracted and checked.  Needs: pip install pymupdf opencv-python-headless"""
import sys, os, json, subprocess, tempfile, re, warnings
warnings.filterwarnings('ignore')
try:
    import pymupdf as fitz
except Exception:
    try: import fitz
    except Exception: print('SKIPPED (certificate tests): pymupdf not installed'); sys.exit(0)
try: import cv2, numpy as np
except Exception: print('SKIPPED (certificate tests): opencv-python-headless not installed'); sys.exit(0)
HERE = os.path.dirname(os.path.abspath(__file__)); ok = bad = 0
def chk(name, cond, extra=''):
    global ok, bad
    if cond: ok += 1; print('PASS', name)
    else: bad += 1; print('FAIL', name, extra)
out = tempfile.mkdtemp(prefix='nxcert-')
m = json.loads(subprocess.run(['node', os.path.join(HERE, 'cert.make.mjs'), out], capture_output=True, text=True, check=True).stdout)
for item in m:
    c = item['cert']; doc = fitz.open(item['file']); page = doc[0]; tag = c['tier']
    chk(f'{tag}: a single landscape A4 page', len(doc) == 1 and abs(page.rect.width - 841.9) < 2 and abs(page.rect.height - 595.3) < 2, page.rect)
    text = page.get_text()
    chk(f'{tag}: the certificate id, holder name and level are printed', c['id'] in text and c['holder_name'].split()[0] in text and ('SILVER' in text or 'BRONZE' in text or 'GOLD' in text), text[:200])
    chk(f'{tag}: the verification URL is printed', item['url'].replace('https://', '') in text.replace('\n', '') or 'verify.html?id=' + c['id'] in text.replace('\n', ''))
    bank = json.load(open(os.path.join(HERE, '..', 'challenges.json'))); T = {x['id']: x['title'] for x in bank['challenges']}
    flat = re.sub(r'\s+', ' ', text)
    missing = [T[i] for i in c['challenge_ids'] if re.sub(r'\s+', ' ', T[i])[:16] not in flat]
    chk(f'{tag}: every verified challenge title appears on the page', not missing, missing)
    pix = page.get_pixmap(dpi=220); img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.h, pix.w, pix.n)
    gray = cv2.cvtColor(img[:, :, :3], cv2.COLOR_RGB2GRAY) if pix.n >= 3 else img[:, :, 0]
    val, pts, _ = cv2.QRCodeDetector().detectAndDecode(gray)
    chk(f'{tag}: the QR code on the PDF decodes to the verification URL', val == item['url'], (val, item['url']))
    cv2.imwrite(os.path.join(out, c['id'] + '.png'), cv2.cvtColor(img[:, :, :3], cv2.COLOR_RGB2BGR))
    raw = open(item['file'], 'rb').read()
    chk(f'{tag}: the PDF is a real PDF with the id in its metadata', raw[:5] == b'%PDF-' and c['id'].encode() in raw)
long = [i for i in m if i['cert']['tier'] == 'gold'][0]; pg = fitz.open(long['file'])[0]
words = pg.get_text('words'); right = max(w[2] for w in words if w[4].startswith('Wolfe') or 'Bartholomew' in w[4] or 'Third' in w[4])
chk('the long name stays within the page margins', right < pg.rect.width - 24, right)
print(f'\ncertificate tests: {ok} passed, {bad} failed   (images in {out})')
sys.exit(1 if bad else 0)
