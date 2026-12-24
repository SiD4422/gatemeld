#!/usr/bin/env python3
"""PNG / SVG / PDF exports: valid files, readable (light print palette), identical in light and dark UI themes,
   PDF generated from the vendored jsPDF with ALL external network blocked."""
import sys, os, io, xml.dom.minidom, re
sys.path.insert(0, os.path.dirname(__file__))
from ui_common import *
from playwright.sync_api import sync_playwright
from PIL import Image
srv, BASE = start(); R = Results(); chk = R.check
out = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    for theme in ('light', 'dark'):
        pg = new_page(b, BASE, theme=theme); pg.goto(BASE + '/simulator.html?tmpl=fulladder', wait_until='domcontentloaded'); pg.wait_for_function('() => gates.length>0'); pg.wait_for_timeout(500)
        pg.locator('#nx-sim-inputs .sw').first.click(); pg.wait_for_timeout(200)
        for kind in ('png', 'svg', 'pdf'):
            pg.evaluate("document.getElementById('btn-export-img').click()"); pg.wait_for_timeout(250)
            with pg.expect_download(timeout=20000) as dl: pg.evaluate("c=>document.querySelector('.'+c).click()", 'exp-' + kind)
            path = dl.value.path(); out[(theme, kind)] = open(path, 'rb').read(); pg.wait_for_timeout(300)
        chk(f'{theme} UI theme: exports ran without page errors', not pg.errs, pg.errs); pg.close()
    b.close()
png_l, png_d = out[('light', 'png')], out[('dark', 'png')]
chk('PNG is a valid image', Image.open(io.BytesIO(png_l)).size[0] > 400)
chk('PNG is identical whether the UI is light or dark (fixed print palette)', png_l == png_d)
im = Image.open(io.BytesIO(png_l)).convert('RGB'); px = im.getpixel((2, 2))
chk('PNG background is white (prints/pastes cleanly)', px == (255, 255, 255), px)
dark = sum(1 for x in range(0, im.size[0], 7) for y in range(0, im.size[1], 7) if sum(im.getpixel((x, y))) < 200)
chk('PNG contains dark gate outlines (not light-on-light)', dark > 40, dark)
svg_l = out[('light', 'svg')].decode('utf-8'); svg_d = out[('dark', 'svg')].decode('utf-8')
try: xml.dom.minidom.parseString(svg_l); okxml = True
except Exception as e: okxml = False
chk('SVG is well-formed XML', okxml)
chk('SVG has a white background and none of the old neon colours', 'fill="#ffffff"' in svg_l and not re.search(r'#00e676|#ff4444|#080b10|#ffa726|#00d4aa', svg_l))
chk('SVG identical in light and dark UI themes', svg_l == svg_d)
pdf = out[('light', 'pdf')]
chk('PDF is valid (%PDF header, %%EOF trailer) and generated offline from the vendored library', pdf[:5] == b'%PDF-' and b'%%EOF' in pdf[-64:] and len(pdf) > 1500, len(pdf))
chk('PDF is not an empty one-page stub (contains image data)', b'/Image' in pdf)
sys.exit(R.done('export tests'))
