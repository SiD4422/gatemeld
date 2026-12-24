# Supabase setup (Phase 1: accounts + cloud saving)

Nothing in this repository has been connected to a real Supabase project. These are the steps **you** perform. Until you do, the site runs exactly as before (local demo accounts + Guest).

## 1. Create the project
1. https://supabase.com → New project. **Choose the region deliberately** (it decides where student data lives; write it into `privacy.html`). Set a strong database password and store it in your password manager.
2. *Project Settings → API*: copy the **Project URL** and the **anon / publishable key**.
   **Never** use the `service_role` key anywhere in this project — it bypasses every security rule. The build refuses it (tested), but do not rely on that alone.

## 2. Create the tables and security rules
1. *SQL Editor → New query*, paste the whole of `backend/supabase/migrations/0001_phase1_accounts_cloud.sql`, **Run**. (Run it once; it is written to be re-runnable, but read the output.)
2. Verify (paste and run):
```sql
select tablename, rowsecurity from pg_tables where schemaname = 'public' order by 1;      -- profiles, circuits, circuit_versions: rowsecurity = true
select has_table_privilege('anon', 'public.circuits', 'select') as anon_can_read;          -- must be false
select count(*) from pg_policies where schemaname = 'public';                              -- 7
```

## 2b. What the rules guarantee (tested on real Postgres: `npm run test:db`, 69 checks)
A signed-in user can only ever read or change **their own** rows; anonymous visitors have no access; nobody can promote themselves to teacher; circuit size and count limits are enforced by the database itself (1,500 components, 6,000 wires, 3 MB, 200 circuits); history is read-only; `export_my_data()` and `delete_my_account()` work only for the caller.

## 3. Authentication settings (*Authentication → …*)
| Setting | Value |
|---|---|
| Providers → Email | Enabled. **Confirm email: ON** (recommended). |
| URL Configuration → Site URL | your production address (the same as `SITE_URL`) |
| URL Configuration → Redirect URLs | `https://YOUR-DOMAIN/login.html` and `https://YOUR-DOMAIN/login.html?reset=1` (add preview URLs if you test there) |
| Password policy | minimum length 8 (the app also enforces 8); enable leaked-password protection if your plan offers it |
| SMTP | Supabase's built-in mail sender is **rate-limited and meant for testing**. Configure your institution's SMTP before real students sign up, otherwise confirmation / reset mails will fail under load. |
| Email templates | Customise subject/body (institution name, support contact). |
| Rate limits | Review the defaults; they protect sign-in and sign-up from abuse. |
Optional **Google** / **Microsoft (Azure)** sign-in: enable the provider, create the OAuth app in Google Cloud / Azure, paste client id & secret into Supabase, add Supabase's callback URL to the OAuth app. Then set `NX_OAUTH_PROVIDERS=google,azure` (below). *Not tested in this repository.*

## 4. Connect the site (environment variables in Vercel → Project → Settings → Environment Variables)
| Variable | Value |
|---|---|
| `NX_SUPABASE_URL` | `https://xxxxxxxx.supabase.co` (the Project URL) |
| `NX_SUPABASE_ANON_KEY` | the **anon** key |
| `NX_OAUTH_PROVIDERS` | optional, e.g. `google,azure` (allowed: `google`, `azure`, `github`) |
The build writes these (public values) into `nx-config.js`. If your Supabase URL is **not** `*.supabase.co` (custom domain), add it to `connect-src` in `vercel.json` first — the build stops with a clear message otherwise, because browsers would silently block sign-in.

## 5. Check it on the real service (≈15 minutes, must be done by a person)
- [ ] Create an account with a **real** e-mail address; the confirmation mail arrives; the link signs you in.
- [ ] Save a circuit; open the site on a phone (or another browser) and open it from *My circuits*.
- [ ] Edit on both devices → the conflict dialog appears (nothing is lost).
- [ ] *Forgot password* → mail arrives → new password works.
- [ ] Account & data → *Download my data*; delete a test account; confirm in *Authentication → Users* that it is gone and that the `circuits` rows are gone.
- [ ] Row security from the SQL editor, with two test users A and B (replace the ids):
```sql
begin;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '<B-user-id>', 'role', 'authenticated')::text, true);
select count(*) from public.circuits where owner_id = '<A-user-id>';   -- must be 0
rollback;
```
- [ ] Sign up while offline / with a wrong password / with a known e-mail: the messages are clear and nothing breaks.

## 6. Operations
* **Grant teacher role** (Phase 2 will use it): `update public.profiles set role = 'teacher' where id = '<user-id>';` — only an administrator can do this; users cannot (tested).
* **Delete a user for them:** *Authentication → Users → Delete* (cascades to their data).
* **Backups / retention / project pausing / quotas** depend on your Supabase plan — check the current terms and set expectations in the privacy notice.
* **Rotating keys:** if the anon key is ever regenerated, update `NX_SUPABASE_ANON_KEY` and redeploy.

## 7. Running the tests yourself
```
# database rules on real Postgres (needs psql + a Postgres 14+ superuser connection; PGHOST/PGPORT/PGUSER)
npm run test:db
# the app end-to-end against real PostgREST + Postgres (needs a PostgREST binary: POSTGREST_BIN=/path/to/postgrest)
npm run test:cloud
```
Both print **SKIPPED** (never "passed") when the tools are missing. The end-to-end rig replaces only Supabase *Auth* with a small stand-in (it cannot test real e-mail delivery, OAuth, or Supabase's own password rules).
