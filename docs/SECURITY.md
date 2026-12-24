# Security review (pre-launch)

Scope: the static site in this repository. There is no server component in this repository.

## Threat model in one paragraph
Everything runs in the visitor's browser. The realistic attacks are (1) **untrusted circuit data** — a shared `?circuit=` link, an imported `.json`, or a pasted JSON — trying to run script or crash the app; (2) **third-party code** loaded at runtime; (3) **misleading security claims** around the local "login"; (4) **the feedback backend**, which is outside this repository.

## Findings and status
| # | Finding | Severity | Status |
|---|---|---|---|
| S1 | Gate labels from shared links / imports were inserted into `innerHTML` unescaped in 7 places (cross-visitor XSS via a crafted link). | **High** | **Fixed** (escaped everywhere, `circuit.js` strips control characters and caps length). Regression: `tests/ui.smoke.py`, `tests/ui.deeplink.py` (hostile labels run through every panel), `tests/circuit.test.js`. |
| S2 | Imports/share links replaced the live circuit **before** validating it; unknown gate types, bad pins, huge numbers or `{"gates":"x"}` could break the app and lose the user's work. | **High** | **Fixed**: one validator (`circuit.js`) for every entry point (import, share link, saved circuit, templates, K-Map hand-off, "Apply JSON"); atomic load with rollback; limits 1,500 components / 6,000 wires / 3 MB file. 57 + 42 tests. |
| S3 | `?tmpl=constructor` (a real JavaScript prototype property) was treated as a template and crashed the loader. | Medium | **Fixed** (own-property check + id whitelist). |
| S4 | Runtime script from a third-party CDN (`cdnjs`, jsPDF) without integrity pinning. | Medium | **Fixed**: jsPDF 2.5.1 is vendored (`vendor/`, SHA-256 recorded, MIT licence); PDF export works offline. |
| S5 | No security headers. | Medium | **Fixed** in `vercel.json`: CSP, `nosniff`, referrer policy, `X-Frame-Options`/`frame-ancestors`, permissions policy. All browser tests run **with** these headers. |
| S6 | Dead `/cdn-cgi/…` Cloudflare e-mail scripts/links (blocked by `nosniff`, broken on Vercel). | Low | **Fixed** (real `mailto:` links). |
| S7 | Feedback widget could display a message as sent while it was only queued offline; session ids were 41-bit `Math.random()`. | Medium | **Fixed** (confirmation timeout, "Sending…", disabled form, 128-bit ids). |
| S8 | Open-redirect risk in login redirects. | — | **Not present**: the login only ever goes to `index.html`; `next/redirect/url` parameters are ignored (tested). Deep links are validated and stored in `sessionStorage` with a 15-minute expiry. |
| S9 | Avatar data URL and saved-circuit metadata from `localStorage` were interpolated into HTML. | Low (self-origin only) | **Fixed** (data-URL whitelist, escaping, numeric coercion). |
| S10 | `lf_user` in `sessionStorage` is the only "authentication"; passwords are unsalted SHA-256 in `localStorage`; the rate-limit counter lives in `localStorage`. | **Informational — not authentication** | **Labelled**: the login page now states that accounts are a local demo, stored only in the browser, and not secure. No server-side authentication exists or was added. Do not describe it as secure. |
| S11 | Secrets scan. | — | No private keys, tokens or service accounts found. One Firebase **web** API key (public by design) in `feedback-tab.js`. |

## Phase 1 additions (accounts and cloud saving)
| # | Item | Status |
|---|---|---|
| P1-1 | Cross-user data access | Prevented by row-level security; 69 database checks on real Postgres + browser E2E where a second user tries to read, update, delete and create rows for the first user's data and to promote himself to teacher |
| P1-2 | Service-role key shipped to browsers | Build refuses it (tested); only the public anon key is used |
| P1-3 | Oversized / malformed circuits stored in the cloud | Limits enforced by the database (1,500 components, 6,000 wires, 3 MB, 200 circuits) as well as the client |
| P1-4 | Account enumeration | Sign-in gives one generic message; password-reset gives one neutral message (tested against the stand-in auth — confirm on real Supabase) |
| P1-5 | Silent overwrite between devices | Version check + conflict dialog (tested; removing the check is caught by the E2E suite) |
| P1-6 | Student data rights | Download-my-data and delete-my-account exist and are tested; the privacy/terms texts are **drafts needing legal review** |
| P1-7 | Real Supabase Auth behaviour (mail, OAuth, password rules, rate limits) | **Not tested here** — see `docs/SUPABASE_SETUP.md` step 5 |

## Remaining risks (decisions for the owner)
* **Feedback backend (High until configured):** Firestore rules are not in the repository. With open read rules every visitor's messages are readable. See `docs/FEEDBACK_SETUP.md` (a draft, untested rule set is provided).
* **CSP still allows `'unsafe-inline'` for scripts and styles** because the pages contain inline `<script>`/`<style>` blocks. It does restrict script sources to this site and `www.gstatic.com`, blocks plugins/framing/base-URI tricks, and `connect-src` to this site and Google APIs. Removing `'unsafe-inline'` would require moving all inline code to files (or adding hashes) — a larger refactor.
* **Firebase SDK is imported from `www.gstatic.com`** (dynamic `import()` cannot carry an integrity hash). Pinned to an exact version.
* **CSP and the real Firebase endpoints were not exercised** (no network in the audit sandbox). If the feedback widget is blocked after deployment, check the browser console for CSP messages and extend `connect-src`.
* **Local data is readable by anyone using the same browser profile** (accounts, saved circuits). Do not store anything sensitive.
* Self-XSS through values a user types for themselves (e.g. their own saved-circuit names) is escaped, but any script running on the origin could read `localStorage`; keep third-party scripts out.
