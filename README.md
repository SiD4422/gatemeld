# Nodexi — Logic Gate Simulator

A static, browser-based logic gate simulator (no server, no runtime dependencies).

```
npm run build          # -> dist/   (NOINDEX build unless SITE_URL is set)
SITE_URL=https://your-domain npm run build:prod
npm run check          # static checks (syntax, links, secrets, SEO, engine hash)
npm test               # unit / engine / code-export / build tests
npm run test:ui        # browser tests (python3 + playwright + chromium)
```
Deploying: `docs/DEPLOY.md` · Security: `docs/SECURITY.md` · Feedback backend: `docs/FEEDBACK_SETUP.md` · Audit: `docs/PRE_LAUNCH_AUDIT.md` · Device checklist: `docs/MANUAL_TEST_CHECKLIST.md`.
`gates.js` is the simulation engine; it is locked by `tests/gates.sha256`. Do not edit it casually.
