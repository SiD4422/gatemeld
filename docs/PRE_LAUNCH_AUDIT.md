# Pre-launch audit — Nodexi Logic Gate Simulator

**Release readiness: READY WITH LIMITATIONS.** The code in this repository is release-quality and every automated check passes. Launch is blocked only by things the repository cannot decide or test (see "Owner actions").

Audit branch: `release/pre-launch-hardening` (safety copy of the starting point: `backup/pre-launch-audit`). Engine file: `gates.js` — **byte-identical to the original** (sha256 `5b00b010db6beb0c96dd933eacfa2b1b3bce459b97ae4c387f6c89a90e861fa6`, locked by `npm run check`).

## 1. Issues found
Severity is for a public launch. "Mine" = introduced by the previous redesign delivery and caught in this audit.

| # | Issue | Sev. | Mine? | Result |
|---|---|---|---|---|
| 1 | Home page lost its SEO metadata (Open Graph, Twitter, JSON-LD, keywords, Search Console verification tag) | High | **yes** | Fixed |
| 2 | PNG / PDF / SVG exports unreadable in the light theme (old dark background, new dark gate strokes) | High | **yes** | Fixed — fixed light print palette, identical in both themes |
| 3 | "Fit to view" button hidden at laptop widths | Medium | **yes** | Fixed |
| 4 | Pinch on a pin/input started a wire, toggled an input or deleted a wire; no pinch-zoom / two-finger pan | Medium | partly | Fixed (deferred press + rollback) |
| 5 | Imports / share links applied to the live circuit before validation; malformed data could break the app and lose work | High | no | Fixed — one validator for every entry point, atomic load with rollback, limits |
| 6 | Gate labels inserted as raw HTML in 7 places (XSS through share links / imports) | High | no | Fixed |
| 7 | `?tmpl=` / `?circuit=` lost when login was required; K-Map hand-off consumed before the login redirect | Medium | no | Fixed |
| 8 | Share links containing `+` in the base64 broke (URL parser turned it into a space) | Medium | no | Fixed (new links percent-encoded; old links still load) |
| 9 | `?tmpl=constructor` crashed the loader | Medium | no | Fixed |
| 10 | Code export wrong / invalid: gates emitted in drawing order (use-before-define), invalid VHDL for unconnected pins, trailing comma with no outputs, name collisions & reserved words, silent `= 0` placeholders for flip-flops | High | no | Rewritten (`codegen.js`) and **executed** against the simulator |
| 11 | Feedback widget could show a message as sent while only queued offline; 41-bit session ids | Medium | no | Fixed |
| 12 | Runtime third-party script (jsPDF from cdnjs) | Medium | no | Vendored |
| 13 | No security headers | Medium | no | Added (CSP etc.) and tests now run under them |
| 14 | Dead Cloudflare e-mail script/links on the team page | Low | no | Fixed |
| 15 | Stale domain `gateonix.vercel.app` in 14 places; no `og:image`; sitemap with legacy paths; login page indexable | Medium | no | Centralised on `SITE_URL` (build step) |
| 16 | "Open source" claimed on the team page with no repository or licence in the project | Low | no | Removed (reinstate if true) |
| 17 | Help / About / llms text out of date (CDN, "50+ gates", old toolbar, code-export scope) | Low | partly | Corrected |
| 18 | O(wires × gates) redraw: 99 ms per drag move at 1,480 components | Medium | no | 5.4 ms |
| 19 | Local "login" presented like an account system | Info | no | Labelled "local demo, not secure" |

## 2. Tests executed (all run in this audit; results are real)
| Command | Result |
|---|---|
| `npm run check` | 265 checks, 0 problems (syntax of every JS file and inline script, links/anchors, secrets, SEO sources, `gates.js` hash) |
| `npm test` | engine golden **83/83** · expression-vs-simulator **76/76** · circuit validator **57/57** · deep links **24/24** · code export (static) pass · **code export executed**: Python 103, C 102, C++ 102, Verilog 102, VHDL 102 — all pass · build **27/27** |
| `npm run test:ui` | smoke **54/54** · deep links & malformed input **42/42** · touch & pointer **32/32** · feedback states **12/12** · exports **11/11** · leaks & scale **9/9** |
| Same browser suites against the **production build** (`dist/`, indexable mode) | smoke 54/54 · deep links 42/42 · touch 32/32 · exports 11/11 |
| Mutation checks (deliberately broken generator / old widget / old touch code) | every mutant was caught; two gaps found and closed (per-block exhaustive tests; pinch-start tests) |
Not run: linting beyond `check` (the project has no linter/type-checker), Safari, Firefox, real devices, real Firebase.

## 3. What the code-export tests actually do
`python3`, `gcc`, `g++`, `iverilog` 12 and `ghdl` 4.1 compile and run the generated code. Compared with `simulateCircuit()`: all 18 combinational templates (every input row), all 15 flip-flop templates over 12 clock cycles (Verilog, VHDL), every one of the 23 combinational block types × every output pin × every input combination, 40 random circuits, awkward names (`in`, `end`, `int`, duplicates, leading digit), no inputs / no outputs, plus refusals (flip-flops in Python/C/C++, NOR-latch feedback loops, unknown components).

## 4. Scale and reliability (measured)
60 template loads + UI churn: **0 new event listeners**, heap +0.4 MB. 1,480 components / 2,961 wires: import 0.5 s, drag 5.4 ms/move, one simulation 0.2–0.45 s (**engine-bound**; `gates.js` unchanged), the app adds ~14 ms. Hard limits: 1,500 components, 6,000 wires, 3 MB file.

## 5. Browser / device coverage — limits
Automated: headless **Chromium only** (1440, 1024, 820, 390 px; Chrome's real multi-touch input path). **Safari, Firefox and physical phones/tablets were not tested.** Minimum browsers implied by the CSS: Chrome/Edge 111, Safari 16.4, Firefox 121. A manual checklist is in `docs/MANUAL_TEST_CHECKLIST.md`.

## 6. Verified facts vs assumptions vs untested
**Verified (ran it):** everything in sections 2–4; the `gates.js` hash; exports in both themes; CSP does not block any tested workflow; PDF export works with the network blocked; feedback widget states with stubbed SDK; deep-link flow through the real login page.
**Assumptions:** Vercel applies `vercel.json` headers/redirects exactly as the local test server emulates them; `VERCEL_PROJECT_PRODUCTION_URL` is set on Vercel production builds as documented.
**Untested:** the real Firebase SDK/Firestore and CSP against Google endpoints; any Firestore rules; Safari/Firefox; real touch hardware; the deployed site; Search Console behaviour.

## 7. Owner actions (cannot be done from the repository)
1. **Production domain** → set `SITE_URL` (docs/DEPLOY.md). Until then the build is deliberately noindex.
2. **Firestore rules + API-key restriction** for the feedback widget (docs/FEEDBACK_SETUP.md). With open read rules this is a **high-severity** data exposure; the repository cannot check it.
3. **Team page e-mail**: one link's target (`geetha2@srmist.edu.in`, from the original Cloudflare-encoded link) differs from the text beside it (`geethaa2@srmist.edu.in`). Confirm which is correct.
4. **"Open source"** claim was removed; restore it only with a repository/licence.
5. SVG export draws labelled boxes, not IEEE symbols (PNG/PDF and the editor do use IEEE symbols); pages that mention "IEEE symbols" refer to the editor.
6. Manual device/browser pass (checklist) and, if desired, a decision to remove inline scripts so the CSP can drop `'unsafe-inline'`.

No deployment, DNS change, credential use or other external action was performed.
