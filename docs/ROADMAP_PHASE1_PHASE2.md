# Roadmap — Phase 1 (accounts + cloud saving) and Phase 2 (teaching core)

Status legend: ✅ done and tested · 🟡 built, only partly verified · ⬜ not started.
Principle: **`gates.js` stays frozen**; everything here is built around it. Every item ships with tests.

## Backend choice
**Supabase** (managed Postgres + Auth + REST). Reasons: the data is relational (classes → assignments → submissions), row-level security is declarative and testable, data is plain Postgres (exportable, no lock-in), email/Google/Microsoft sign-in are built in. The browser talks to it with the public *anon key* only; security comes from RLS, not from hiding the key.
Cloud features are **off until configured** (`NX_SUPABASE_URL`, `NX_SUPABASE_ANON_KEY`); without them the app behaves exactly as today (local demo accounts, Guest).

---
## Phase 1 — Accounts and cloud saving
**Goal:** a student saves in the lab and continues at home; teachers can later trust who is who.
**Done when:** sign up → save on device A → open on device B; RLS tests prove students cannot read each other's data; a student can download or delete all their data.

| # | Task | Status |
|---|---|---|
| 1.1 | Data model: `profiles`, `circuits`, `circuit_versions` (last 20 snapshots), soft-delete trash (30 days), quotas (200 circuits, 1,500 components, 6,000 wires, 3 MB) enforced **in the database** | ✅ `backend/supabase/migrations/0001…sql` |
| 1.2 | Row-level security: owner-only access; role can't be self-promoted; anon has no access; history read-only | ✅ 67 tests on real Postgres (`tests/db/`) |
| 1.3 | Privacy functions: `export_my_data()`, `delete_my_account()` (cascades), `purge_my_trash()` | ✅ tested |
| 1.4 | Optimistic concurrency (`version`), idempotent import key (`client_id`) | ✅ tested |
| 1.5 | Client data layer `cloud.js` (list, get, save with conflict detection, trash/restore, history, export, delete, offline queue) using the official `@supabase/supabase-js` (vendored) | ✅ built and tested |
| 1.6 | Sign-in UI: email + password, sign-up with consent, password reset, optional Google / Microsoft; Guest and local-demo mode stay when cloud is not configured | ✅ built and tested |
| 1.7 | Cloud save UI: Save / My circuits (cloud + "on this device"), sync status pill, conflict dialog, version history, trash | ✅ built and tested |
| 1.8 | One-click import of existing local saves (validated, idempotent) | ✅ built and tested |
| 1.9 | Account page: display name, download my data, delete my account (typed confirmation), trash | ✅ built and tested |
| 1.10 | Privacy notice + terms **drafts** (to be reviewed by your institution), consent recorded at sign-up | ✅ built and tested |
| 1.11 | CSP + build config (`NX_*` env), `docs/SUPABASE_SETUP.md` | ✅ built and tested |
| 1.12 | End-to-end tests: browser → supabase-js → (fake auth) → **real PostgREST → real Postgres RLS** | ✅ built and tested |
| 1.13 | **Owner steps** (cannot be done here): create the Supabase project, run the migration, configure e-mail templates / SMTP, OAuth apps, set env vars, test with real e-mail | ⬜ `docs/SUPABASE_SETUP.md` |

**Not covered by automated tests (honest list):** the real Supabase Auth service (e-mail confirmation and reset mails, OAuth redirects, password rules, rate limits); the real Supabase gateway; real-device behaviour of the new screens.

---
## Phase 2 — Teaching core
**Goal:** a teacher sets a lab, students build and submit circuits, the app checks them against a specification using the existing engine, the teacher reviews and exports grades.
**Done when:** one real teacher runs one real lab end-to-end and says it saved time.

### 2.1 Data model (new migration `0002_phase2_classes.sql`)
* `classes(id, teacher_id, name, join_code unique, archived_at)`
* `class_members(class_id, user_id, joined_at)` — students join with a code
* `assignments(id, class_id, title, instructions, spec jsonb, allowed_types text[], max_components int, due_at, published_at)`
* `submissions(id, assignment_id, student_id, circuit jsonb, result jsonb, status, submitted_at, score, feedback)` — one row per attempt; latest counts
* `teacher_requests` or admin-granted `profiles.role = 'teacher'` (never self-service)

### 2.2 Security rules (the part to test hardest)
* Students: read only their classes and *published* assignments; insert/read only **their own** submissions; never see other students' circuits or the hidden tests.
* Teachers: read/write only their own classes; read submissions of those classes' students; **hidden tests live in a table students cannot select** (checked by a security-definer function that returns only pass/fail per test).
* Joining with a code via an RPC (rate-limited, no class listing).
* Test matrix: student A × student B × teacher 1 × teacher 2 × anon for every table and operation.

### 2.3 Auto-check (uses the existing engine, no engine change)
* Spec types: **combinational truth table** (compare outputs by label for every input row, ≤ 8 inputs; sampled beyond) and **sequential test sequence** (inputs + clock steps → expected outputs).
* Result: per-row pass/fail, never reveals the solution; optional hidden rows; structure limits (allowed gate types, max components).
* Implementation: a pure module `check.js` that runs `simulateCircuit` (same approach as `tests/codegen.exec.test.js`), plus server-side re-check on submit (so a modified client cannot fake a pass) — via the same code in a Supabase Edge Function or a SQL-side validation of the submitted result against stored tests *(decision needed: Edge Function vs trusting client result with teacher re-run)*.

### 2.4 Screens
Teacher: create class → copy join code → create assignment (spec builder: pick inputs/outputs, fill the truth table or record the circuit's behaviour) → publish → see submissions table (status, score, time) → open a student's circuit → comment → export grades CSV.
Student: join class → see assignments and due dates → open (starts a new circuit with allowed parts) → **Check** (instant feedback) → **Submit** → see result and feedback.

### 2.5 Integrity and fairness
Similarity hints only (structure comparison), shown to the teacher, never an automatic penalty. Late-submission policy configurable per assignment.

### 2.6 Tests
SQL RLS matrix (≥ 100 cases) · `check.js` against all templates and mutants (wrong gate, swapped pins) · browser E2E for both roles · accessibility check on the new screens.

### 2.7 Open decisions for the owner
1. Who may become a teacher (manual approval list? e-mail domain?).
2. Server-side checking: Edge Function (needs Supabase functions) or teacher-side re-run.
3. Policy on grades storage and retention (affects the privacy notice).
4. Languages needed.

---
## Implementation status (Phase 1)
See `docs/PHASE1_STATUS.md` (what is verified, what is stand-in, what only you can do). Phase 2 has not been started.
