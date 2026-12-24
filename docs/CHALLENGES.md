# Circuit challenges, leaderboard and certificates

A "LeetCode for hardware": people build circuits in the Nodexi editor, the **real simulator** checks them, and verified results can earn a public ranking and a certificate that anyone can check.

## What was built
| Piece | Files |
|---|---|
| 18 challenges (6 bronze / 6 silver / 6 gold), every expected value computed from a reference model | `scripts/gen-challenges.mjs` → `challenges.json` |
| Checker (truth tables, clocked sequences, waveform shape, gate budget, allowed parts, logic depth) | `checker.js` — one file used by the browser **and** the server |
| Challenge page (problem, constraints, live test results, Run / Submit, progress, certificates) with the editor embedded | `challenges.html`, `challenges.js`, embed mode in `index.html?embed=challenge` |
| Server verification (the only way onto the leaderboard) | `backend/supabase/functions/submit-challenge/` (+ generated `_shared/`) |
| Database: submissions, counters, tiers, leaderboard, profiles, certificates | `backend/supabase/migrations/0002_…sql`, generated `0003_challenge_catalogue.sql` |
| Leaderboard, public profile with read-only interactive circuit viewer, certificate verification | `leaderboard.html`, `profile.html`, `circuit-view.js`, `verify.html` |
| Certificate PDF (landscape A4, vector QR code), LinkedIn link | `cert.js`, `vendor/qrcode.js`, `vendor/jspdf.umd.min.js` |
| Guest / offline progress | `progress.js` (localStorage) |

`gates.js` is untouched (its hash is still locked by `npm run check`).

## Decisions that differ from the first brief — and why
1. **Server-side verification.** The simulator runs in the browser, so a client-only leaderboard can be forged with one `curl`. Submissions go to the `submit-challenge` function, which re-runs the same checker and engine; the database table accepts **no** writes from browsers (tested).
2. **`profiles` stays private.** A separate, **opt-in** public view shows only name, counts and level under a random `public_id` (never the e-mail or account id). Solutions are shown only if the person turns that on too.
3. **Certificates are issued by the server.** The id (`NX-<year>-<12 hex>`) is made in the database after it counts the person's server-verified solves; `verify.html?id=…` shows the server's own record. A hash computed in the browser would prove nothing. Guests can practise but cannot get a verified certificate.
4. **Sequential challenges are tested with clocked steps (or a waveform shape)**, not just truth tables. The 50%-duty divide-by-3 is judged by period and duty, not by an arbitrary starting phase.
5. **Rules are enforced, not just described:** `allowedTypes` (e.g. NAND only, no ready-made Half Adder block), `gateLimit`, `maxDepth` (a rippling carry chain computes the right answer but is rejected for the carry-lookahead challenge).
6. The editor runs in an **iframe from the same site**, so the security headers now say `frame-ancestors 'self'` / `SAMEORIGIN` (framing by other sites is still blocked).

## Deploy (owner steps — not done from here)
1. Apply migrations `0002_…` then `0003_…` in the Supabase SQL editor (after `0001`).
2. Deploy the function: `supabase functions deploy submit-challenge` (Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` to it; optionally `supabase secrets set ALLOWED_ORIGINS=https://your-domain`). **The service-role key stays on the server only.**
3. Whenever challenges change: `npm run gen:challenges` (regenerates `challenges.json`, the SQL seed and the function's copies), apply the new SQL, redeploy the function. `npm test` fails if any generated copy is stale.
4. Set `SITE_URL` so certificate QR codes and the LinkedIn link use your real public address (they use the current site's address at the moment of download).

## What has been verified, and how
* Checker + bank: 53 tests against the real engine — all 18 reference solutions pass; wrong gates, cheating, banned blocks, gate budget, depth, loops, malformed input are rejected. (Reference solutions live in `tests/`, never shipped.)
* Database: 147 checks on real Postgres (RLS, no forging, tiers 5 / 15 / all, points from the catalogue, opt-in privacy, certificates, rate limit, deletion cascade).
* Server function: 25 checks over HTTP with the real engine and the real PostgREST/Postgres — including all 18 solutions accepted, forged bodies/tokens/definitions ignored, rate limit, CORS, no leakage.
* Certificates: real PDFs are rasterised and the **QR code is decoded back** to the verification URL (OpenCV); text checked.
* Browser (real Chromium): 60 checks — guest practice, sign-in and return to the page, server-verified submit, certificate PDF download, LinkedIn link, public verification, leaderboard opt-in / search / filter, public profile and read-only viewer, forging refused from the browser, account deletion, navigation and phone layout.

## Not verified / limits
* **Supabase's real Edge runtime and real Auth** (e-mail, OAuth, password rules) — the function is runtime-neutral and tested in Node; the sign-in service in the test rig is a stand-in.
* **LinkedIn's add-to-profile URL parameters** follow LinkedIn's documented format but could not be checked against LinkedIn from here; `certUrl` must be a public https address for LinkedIn to accept it. All names are in `cert.js → linkedinUrl()`.
* **Safari, Firefox, physical phones** — headless Chromium only (see `docs/MANUAL_TEST_CHECKLIST.md`).
* Certificate names are limited to Latin-1 characters (the PDF's built-in fonts); the verification page shows any name.
* Server checking is capped at 200 components / 512 cases per submission; a full simulation of a maximum-size circuit takes up to ~0.4 s.
* Plagiarism/similarity detection and moderation of display names are **not** implemented; with a public leaderboard you should decide a policy.
