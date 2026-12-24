# Deploying Nodexi

Nodexi is a static site (no server code, no runtime dependencies). `npm run build` copies the deployable files into `dist/`.

## 1. Decide the public address (required before launch)
The project does **not** know its final domain, and the build never guesses one.

| `SITE_URL` | What the build produces |
|---|---|
| not set | **NOINDEX build**: every page has `noindex`, `robots.txt` says `Disallow: /`, no sitemap, no canonical / `og:url` / `og:image` tags. Safe for previews. |
| `https://your-domain` | **Indexable build**: canonical, Open Graph, Twitter, JSON-LD, `sitemap.xml`, `robots.txt` and `llms.txt` use that address. |
| Vercel *production* build without `SITE_URL` | Uses Vercel's `VERCEL_PROJECT_PRODUCTION_URL` (platform-provided). Vercel *preview* builds never become indexable. |

Rules: `https://`, origin only (no path, query, or credentials), trailing slash is fine. `http://localhost…` is accepted for local previews.

## 1b. Cloud accounts (optional, Phase 1)
Set `NX_SUPABASE_URL`, `NX_SUPABASE_ANON_KEY` (and optionally `NX_OAUTH_PROVIDERS`) to switch on real accounts and cloud saving — full steps in `docs/SUPABASE_SETUP.md`. Without them the site behaves as before. Use only the **anon** key: the build rejects a service-role key.

## 2. Vercel settings
| Setting | Value |
|---|---|
| Framework preset | Other |
| Install command | *(leave empty — there are no dependencies)* |
| Build command | `npm run build:prod` (fails if `SITE_URL` is missing — use this for Production) |
| Output directory | `dist` |
| Environment variable | `SITE_URL` = your public `https://…` address (Production) |

`vercel.json` (project root) supplies `cleanUrls`, the legacy-path redirects, and the security headers (CSP, `nosniff`, referrer policy, frame protection, permissions policy).
For *Preview* deployments use `npm run build` (never indexable).

## 3. Before you go live — checklist
1. `npm run check && npm test && npm run test:ui` all pass (see `docs/PRE_LAUNCH_AUDIT.md` for what they cover).
2. `SITE_URL=https://your-domain npm run build:prod` succeeds locally, then `npm run test:dist` passes.
3. Confirm the two things only you can decide: the domain, and the developer e-mail address mismatch (see audit, item "developer.html").
4. Firebase feedback is configured and its security rules are in place (`docs/FEEDBACK_SETUP.md`), or you accept that the widget will show "unavailable".
5. Do the manual device checks in `docs/MANUAL_TEST_CHECKLIST.md` on at least one real phone and Safari.

## 4. After deploying (verify the live site)
```
curl -sI https://your-domain/            | grep -iE "content-security-policy|x-content-type|referrer-policy|x-frame"
curl -s  https://your-domain/robots.txt  # must list Sitemap: https://your-domain/sitemap.xml and must NOT say "Disallow: /" alone
curl -s  https://your-domain/sitemap.xml | grep -c "<loc>"      # 8
curl -s  https://your-domain/ | grep -E 'rel="canonical"|og:url|og:image"'  # all start with your-domain
```
Then open the home page, load a template from the Gallery, toggle an input, export a PDF, and open `?circuit=` links created with *Share*.
Search Console: the verification meta tag from the original site is preserved on the home page.

## 5. Rollback
Redeploy the previous Vercel deployment (Deployments → ⋯ → Promote). No data migration exists: circuits and accounts live in each visitor's browser.

## 6. Not done by this repository
No deployment, DNS change or credential use has been performed. The Git history before the redesign was not part of the audited zip.
