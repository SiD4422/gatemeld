# Nodexi redesign — notes

> The release hardening that followed this redesign is documented in `docs/PRE_LAUNCH_AUDIT.md`, `docs/DEPLOY.md`, `docs/SECURITY.md` and `docs/FEEDBACK_SETUP.md`. Where this file and those disagree, the `docs/` files are current.

Static site, no build step. Open `index.html` through any static server (e.g. `python3 -m http.server`) or deploy as-is (Vercel).

## What changed (presentation only — the engine is untouched)
| Area | Files |
|---|---|
| Design system (light default, dark optional, tokens for colour/radius/shadow/focus) | `nodexi.css`, `theme.js` |
| One shared top navigation on every page (only links to pages that exist) | `nav.js` |
| Simulator layout: component library, toolbar, canvas, timing + log, simulation / truth table / expression panels | `index.html`, `style.css`, `ui.js` |
| Canvas drawing now theme-aware; signal state is never colour-only (thick+filled = 1, thin+hollow = 0, plus numeric values) | `canvas.js`, `waveform.js` |
| Boolean expression read from the wiring (not simplified) | `expr.js` |
| Content pages reskinned onto the same tokens | `about/help/learn/gallery/kmap/developer/feedback/login .html`, `feedback-tab.css` |
| Unchanged on purpose | `gates.js` (simulation engine, templates, truth-table logic) |

Storage keys (`lf_*`), JSON circuit format, `?circuit=` share links and `?tmpl=` links are unchanged.

## Bugs fixed (each has a test)
- Code panel "Apply" JSON silently did nothing (wrote `window.gates`, app uses a `let gates`).
- Validator row click did not select/pan (same `window.*` mistake).
- Generating the truth table corrupted live flip-flop state.
- Validator flagged 16 of 33 built-in templates as "combinational loops" (duplicate wires, legitimate flip-flop feedback).
- Generated Verilog/Python: half/full-adder outputs and clock input referenced undeclared names.
- Gate labels were injected into `innerHTML` unescaped (XSS through shared links / imported JSON).
- Dragging an INPUT gate toggled it; undo of a move was a no-op; releasing the mouse outside the canvas left a drag stuck.
- Every mouse-move during a drag re-simulated the circuit and wrote fake ticks to the timing diagram.
- Canvas was blurry on HiDPI screens; status messages were hidden (`display:none`).

## Tests
```
npm test            # engine golden (83), expression-vs-simulator (76 comparisons), codegen
npm run test:ui     # Playwright smoke suite, 54 checks (needs: pip install playwright && playwright install chromium)
```
`tests/golden.json` was captured from the ORIGINAL engine before any change; regenerate it only after a deliberate, verified engine change.

## Known limitations
- Login/accounts are client-side only (localStorage, unsalted SHA-256). It is a local demo, not security; the login page says so.
- Code export (`codegen.js`): every combinational gate and MSI block in Python, C, C++, Verilog and VHDL; flip-flop circuits in Verilog and VHDL. Anything else (flip-flops in Python/C/C++, combinational feedback loops) is refused with an explanation. Verified by executing the generated code.
- Truth table is limited to 4 inputs (existing limit, now explained in the panel).
- The public domain is not configured: set `SITE_URL` at build time (docs/DEPLOY.md).
- Touch: one-finger tap/drag, pinch-zoom and two-finger pan are implemented and tested with emulated touch in Chromium; physical devices have not been tested.
- `favicon.ico` was never in the repo; `favicon.svg` is new. No PNG app icons.
- Firebase feedback needs network + Firestore rules (not in this repo).
