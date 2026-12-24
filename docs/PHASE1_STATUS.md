# Phase 1 status — accounts and cloud saving

Legend: ✅ built and verified (how) · 🟡 built, only partly verifiable here · ⬜ owner action.

| # | Item | Status |
|---|---|---|
| 1.1 | Data model, quotas, soft delete, 20-version history | ✅ real Postgres, 69 checks (`tests/db`) |
| 1.2 | Row-level security (owner-only; no self-promotion; anon blocked) | ✅ real Postgres + real PostgREST end-to-end |
| 1.3 | Export my data / delete my account / purge trash | ✅ both layers |
| 1.4 | Optimistic concurrency, idempotent import | ✅ DB tests + E2E (stale-device conflict, repeat import) |
| 1.5 | Data layer `cloud.js` (official supabase-js, vendored) | ✅ exercised by 64 browser E2E checks |
| 1.6 | Sign-in UI: sign-up with consent, sign-in, forgot/reset password, Guest kept, optional OAuth buttons | ✅ form behaviour, validation, errors, session restore · 🟡 e-mail confirmation / reset mails, OAuth redirects (stand-in auth) |
| 1.7 | Save / My circuits / sync pill / autosave / offline queue / conflict dialog / history / trash | ✅ 26 unit tests of the sync engine + E2E |
| 1.8 | One-click import of on-device saves (validated, idempotent, originals kept) | ✅ |
| 1.9 | Account page: name, download data, trash, delete account | ✅ |
| 1.10 | Privacy Notice + Terms **drafts**; consent time recorded | ✅ recorded · ⬜ **legal review and the [bracketed] blanks** |
| 1.11 | Build-time config, CSP, refuses service-role keys | ✅ 15 build tests |
| 1.12 | End-to-end tests with real PostgREST/Postgres | ✅ `npm run test:cloud` (64) |
| 1.13 | Create the Supabase project, run the SQL, SMTP, OAuth apps, env vars, real-mail test | ⬜ `docs/SUPABASE_SETUP.md` |

## Verification matrix
| Layer | Real or stand-in |
|---|---|
| Browser, app code, supabase-js client | real (Chromium) |
| PostgREST (REST layer Supabase uses) | **real** v16.4 |
| Postgres + the actual migration + RLS | **real** v16 |
| Auth service (sign-up, password sign-in, refresh, logout, recover) | **stand-in** that issues real signed JWTs |
| Supabase gateway (API-key check, CORS) | stand-in |
| E-mail delivery, confirmation links, OAuth, password-strength rules, rate limits | **not tested** |

## Bugs found by the new tests and fixed during this work
* Database: `BEFORE` triggers ran before `CHECK` constraints, so malformed `gates` raised an unrelated error (still rejected, now rejected cleanly).
* UI: the old local form stayed visible in cloud mode (a `hidden` attribute overridden by page CSS) — found by looking at screenshots; the test now checks what is *rendered*.
* UI: the sync status text was hidden at laptop widths (a colour dot only) — now always a visible word.
* UI: the new status pill pushed *Save* onto a second row; a container query cannot change the container's own gap — fixed and asserted.
* UI: conflict-dialog buttons were clipped — now stacked and asserted readable.
* Test-suite: two placeholder assertions I had written (`assert true`) were removed; mutation checks confirm that a weakened read policy and a client that skips the version check are both caught.

## Known limitations
* Two tabs/devices editing the same circuit are reconciled by the conflict dialog; there is no live collaboration.
* Autosave writes at most every 20 s (so the 20-version history spans real time); a circuit can be up to 3 MB.
* A signed-in user's older on-device saves are not listed automatically; they are offered for import once (*My circuits → On this device*).
* Cloud features are off unless configured; when off, local demo accounts remain (clearly labelled as not secure).
* Teacher/class features are **Phase 2** (`docs/ROADMAP_PHASE1_PHASE2.md`); the `role` column exists but nothing grants teacher yet.
