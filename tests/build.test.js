/* The build must never publish an indexable site under a wrong/unknown address. */
const cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'); let n = 0;
function t(name, fn) { try { fn(); n++; } catch (e) { console.error('FAIL', name, '\n  ', e.message); process.exitCode = 1; } }
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'site.config.json'), 'utf8'));
function build(env, extra) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nxbuild-'));
  const clean = Object.assign({}, process.env); ['SITE_URL', 'VERCEL_ENV', 'VERCEL_PROJECT_PRODUCTION_URL', 'REQUIRE_SITE_URL'].forEach(k => delete clean[k]);
  const r = cp.spawnSync('node', [path.join(root, 'scripts/build.mjs'), '--out', out].concat(extra || []), { env: Object.assign(clean, env), encoding: 'utf8' });
  return { out, status: r.status, log: r.stdout + r.stderr };
}
const read = (d, f) => fs.readFileSync(path.join(d, f), 'utf8');
const SITE = 'https://gatemeld.example.test';

// ---- configured build ----
const ok = build({ SITE_URL: SITE + '/' });                // trailing slash must be normalised
t('configured build succeeds', () => assert.strictEqual(ok.status, 0, ok.log));
t('every page: canonical = SITE + path, og:url matches, og:image absolute', () => cfg.pages.forEach(p => {
  const h = read(ok.out, p.file);
  assert(h.includes(`<link rel="canonical" href="${SITE}${p.path}"/>`), p.file + ' canonical');
  assert(h.includes(`property="og:url" content="${SITE}${p.path}"`), p.file + ' og:url');
  assert(h.includes(`property="og:image" content="${SITE}/og-image.png"`) && h.includes(`name="twitter:image" content="${SITE}/og-image.png"`), p.file + ' image');
  assert(h.includes('name="twitter:card"') && h.includes('property="og:title"') && h.includes('property="og:description"'), p.file + ' social tags');
  assert(!/name="robots" content="noindex/.test(h), p.file + ' must be indexable');
}));
t('sitemap lists exactly the configured pages with absolute URLs', () => {
  const x = read(ok.out, 'sitemap.xml'); const locs = [...x.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  assert.deepStrictEqual(locs, cfg.pages.map(p => SITE + p.path)); assert(!x.includes('login'));
});
t('robots.txt allows crawling and points at the sitemap, hides login', () => { const r = read(ok.out, 'robots.txt'); assert(r.includes('Allow: /') && r.includes(`Sitemap: ${SITE}/sitemap.xml`) && r.includes('Disallow: /login')); });
t('login page is noindex and has no canonical', () => { const h = read(ok.out, 'login.html'); assert(/name="robots" content="noindex, nofollow"/.test(h)); assert(!h.includes('rel="canonical"')); });
t('JSON-LD parses and carries the real URL', () => ['index.html', 'simulator.html', 'learn.html'].forEach(f => {
  const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(read(ok.out, f)); const j = JSON.parse(m[1]); assert(j.url.startsWith(SITE), f + ' ' + j.url);
}));
t('llms.txt links are absolute and use current paths', () => { const l = read(ok.out, 'llms.txt'); assert(l.includes(`${SITE}/about`) && !/\.html|ABOUT|Devloper/.test(l)); });
t('no placeholder / stale-domain / tracking leftovers anywhere in dist', () => {
  (function walk(d) { fs.readdirSync(d).forEach(f => { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) return walk(p); if (!/\.(html|txt|xml|json)$/.test(f)) return;
    const s = fs.readFileSync(p, 'utf8').replace(/data:[a-z\/+-]+;base64,[A-Za-z0-9+\/=]+/g, ''); assert(!s.includes('{{'), f); assert(!/(?:gateonix|nodexi)\.vercel\.app/i.test(s), f); }); })(ok.out);
});
t('dist contains the app but no tests, scripts, docs or config', () => {
  const files = fs.readdirSync(ok.out); ['index.html', 'simulator.html', 'app.js', 'gates.js', 'ui.js', 'codegen.js', 'circuit.js', 'deeplink.js', 'style.css', 'landing.css', 'nodexi.css', 'favicon.svg', 'og-image.png', 'manifest.json', 'vendor'].forEach(f => assert(files.includes(f), 'missing ' + f));
  ['tests', 'scripts', 'docs', 'package.json', 'site.config.json', 'vercel.json', '.env.example', 'node_modules', 'REDESIGN_NOTES.md'].forEach(f => assert(!files.includes(f), 'must not ship ' + f));
});
t('gates.js is shipped byte-for-byte', () => assert.strictEqual(read(ok.out, 'gates.js'), fs.readFileSync(path.join(root, 'gates.js'), 'utf8')));

// ---- unconfigured build: safe by default ----
const un = build({});
t('build without SITE_URL succeeds but is clearly marked NOINDEX', () => { assert.strictEqual(un.status, 0, un.log); assert(/NOINDEX/.test(un.log)); });
t('NOINDEX build: robots disallows everything, no sitemap', () => { assert(/Disallow: \/\s*$/m.test(read(un.out, 'robots.txt'))); assert(!fs.existsSync(path.join(un.out, 'sitemap.xml'))); });
t('NOINDEX build: every page has meta robots noindex and no absolute-URL tags', () => [...cfg.pages.map(p => p.file), 'login.html'].forEach(f => {
  const h = read(un.out, f); assert(/name="robots" content="noindex, nofollow"/.test(h), f); assert(!h.includes('rel="canonical"') && !h.includes('og:url') && !h.includes('og:image"') && !h.includes('{{'), f);
}));
t('NOINDEX build: JSON-LD is still valid JSON without a url', () => { const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(read(un.out, 'index.html')); const j = JSON.parse(m[1]); assert.strictEqual(j.url, undefined); assert.strictEqual(j.name, 'GateMeld'); });
const req = build({}, ['--require-site-url']);
t('--require-site-url refuses to build without a URL', () => { assert.notStrictEqual(req.status, 0); assert(/SITE_URL/.test(req.log)); });

// ---- URL validation ----
['http://example.com', 'https://example.com/app', 'example.com', 'https://nodot', 'javascript:alert(1)', 'https://user@example.com', 'https://example.com?x=1', 'ftp://example.com'].forEach(bad =>
  t('rejects SITE_URL ' + bad, () => { const r = build({ SITE_URL: bad }); assert.notStrictEqual(r.status, 0, r.log); assert(/SITE_URL/.test(r.log)); }));
t('accepts http://localhost for local preview only', () => { assert.strictEqual(build({ SITE_URL: 'http://localhost:4173' }).status, 0); });
t('Vercel production env supplies the URL (platform-provided, not guessed)', () => { const r = build({ VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'prod.example.test' }); assert.strictEqual(r.status, 0, r.log); assert(read(r.out, 'index.html').includes('https://prod.example.test/')); });
t('Vercel PREVIEW env never produces an indexable build', () => { const r = build({ VERCEL_ENV: 'preview', VERCEL_PROJECT_PRODUCTION_URL: 'prod.example.test' }); assert(/NOINDEX/.test(r.log)); assert(!fs.existsSync(path.join(r.out, 'sitemap.xml'))); });
t('explicit SITE_URL wins over the Vercel variable', () => { const r = build({ SITE_URL: 'https://mine.example.test', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'prod.example.test' }); assert(read(r.out, 'index.html').includes('https://mine.example.test/')); });
// ---- cloud-account configuration ----
const jwt = role => ['{"alg":"HS256","typ":"JWT"}', JSON.stringify({ role, iss: 'test' })].map(x => Buffer.from(x).toString('base64url')).join('.') + '.sig';
const ANON = jwt('anon'), URL_OK = 'https://abcd1234.supabase.co';
const cfgOf = r => JSON.parse(/window\.NX_CONFIG = (\{.*\});/.exec(read(r.out, 'nx-config.js'))[1]);
t('without NX_SUPABASE_* the cloud features are off and the config is empty', () => { assert.deepStrictEqual(cfgOf(un), { supabaseUrl: '', supabaseAnonKey: '', oauthProviders: [] }); assert(/Cloud accounts: off/.test(un.log)); });
t('with a valid URL + anon key the public config is written (and only that)', () => {
  const r = build({ NX_SUPABASE_URL: URL_OK, NX_SUPABASE_ANON_KEY: ANON, NX_OAUTH_PROVIDERS: 'google, azure' }); assert.strictEqual(r.status, 0, r.log);
  assert.deepStrictEqual(cfgOf(r), { supabaseUrl: URL_OK, supabaseAnonKey: ANON, oauthProviders: ['google', 'azure'] }); assert(/Cloud accounts: ENABLED/.test(r.log));
});
t('a SERVICE-ROLE key is refused (it would bypass every security rule)', () => { const r = build({ NX_SUPABASE_URL: URL_OK, NX_SUPABASE_ANON_KEY: jwt('service_role') }); assert.notStrictEqual(r.status, 0); assert(/SERVICE-ROLE/.test(r.log)); assert(!fs.existsSync(path.join(r.out, 'nx-config.js')) || !read(r.out, 'nx-config.js').includes(jwt('service_role'))); });
t('a key with any other role is refused', () => { const r = build({ NX_SUPABASE_URL: URL_OK, NX_SUPABASE_ANON_KEY: jwt('authenticated') }); assert.notStrictEqual(r.status, 0); assert(/expected "anon"/.test(r.log)); });
[['key is not a JWT', { NX_SUPABASE_URL: URL_OK, NX_SUPABASE_ANON_KEY: 'not-a-jwt' }, /JWT/], ['URL over http', { NX_SUPABASE_URL: 'http://abcd.supabase.co', NX_SUPABASE_ANON_KEY: ANON }, /https/],
 ['URL with a path', { NX_SUPABASE_URL: URL_OK + '/rest/v1', NX_SUPABASE_ANON_KEY: ANON }, /origin/], ['URL without key', { NX_SUPABASE_URL: URL_OK }, /BOTH/], ['key without URL', { NX_SUPABASE_ANON_KEY: ANON }, /BOTH/],
 ['unsupported OAuth provider', { NX_SUPABASE_URL: URL_OK, NX_SUPABASE_ANON_KEY: ANON, NX_OAUTH_PROVIDERS: 'facebook' }, /unsupported provider/], ['OAuth without cloud', { NX_OAUTH_PROVIDERS: 'google' }, /not configured/],
 ['host the Content-Security-Policy would block', { NX_SUPABASE_URL: 'https://db.example.com', NX_SUPABASE_ANON_KEY: ANON }, /connect-src does not allow/]
].forEach(([name, env, re]) => t('rejects: ' + name, () => { const r = build(env); assert.notStrictEqual(r.status, 0, r.log); assert(re.test(r.log), r.log); }));
t('the production CSP allows the Supabase API host and keeps the other protections', () => {
  const csp = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')).headers[0].headers.find(h => h.key === 'Content-Security-Policy').value;
  assert(/connect-src[^;]*https:\/\/\*\.supabase\.co/.test(csp)); assert(/frame-ancestors 'self'/.test(csp) && !/frame-ancestors[^;]*\*/.test(csp) && /object-src 'none'/.test(csp), 'only the site itself may frame its pages (the challenge page embeds the editor)');
  assert(/script-src[^;]*https:\/\/www\.clarity\.ms/.test(csp) && /connect-src[^;]*https:\/\/\*\.clarity\.ms/.test(csp), 'CSP allows Microsoft Clarity telemetry');
});
t('Microsoft Clarity is injected for production SITE_URL builds and omitted on NOINDEX / localhost builds', () => {
  assert(read(ok.out, 'index.html').includes('100v0pcxaja') && read(ok.out, 'simulator.html').includes('100v0pcxaja'));
  assert(!read(un.out, 'index.html').includes('100v0pcxaja'));
  const loc = build({ SITE_URL: 'http://localhost:4173' });
  assert(!read(loc.out, 'index.html').includes('100v0pcxaja'));
});
t('cloud files ship, backend SQL and tooling do not', () => {
  const f = fs.readdirSync(ok.out); ['cloud.js', 'cloudsync.js', 'cloud-ui.js', 'login-cloud.js', 'account.js', 'nx-config.js', 'account.html', 'privacy.html', 'terms.html'].forEach(x => assert(f.includes(x), x));
  assert(fs.existsSync(path.join(ok.out, 'vendor/supabase.js'))); assert(!f.includes('backend')); assert(!JSON.stringify(f).includes('migration'));
});
t('account page is noindex and not in the sitemap; privacy and terms are indexable', () => {
  assert(/noindex/.test(read(ok.out, 'account.html'))); assert(!read(ok.out, 'sitemap.xml').includes('/account')); assert(read(ok.out, 'sitemap.xml').includes(SITE + '/privacy') && read(ok.out, 'sitemap.xml').includes(SITE + '/terms'));
});
t('the challenge feature ships its pages and bank, and NEVER the answers or the server-only SQL/function', () => {
  const f = fs.readdirSync(ok.out); ['challenges.html', 'leaderboard.html', 'verify.html', 'profile.html', 'challenges.json', 'challenges.js', 'checker.js', 'cert.js', 'progress.js', 'challenges-api.js', 'circuit-view.js', 'challenges.css'].forEach(x => assert(f.includes(x), 'missing ' + x));
  assert(fs.existsSync(path.join(ok.out, 'vendor/qrcode.js')));
  (function walk(d) { fs.readdirSync(d).forEach(n => { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) return walk(p); assert(!/solutions|\.sql$|handler\.mjs|rig\.mjs/.test(n), 'must not ship ' + n); }); })(ok.out);
  const bank = read(ok.out, 'challenges.json'); assert(!/"circuit"|connections":\[\{/.test(bank) || !/fromId/.test(bank), 'the bank must not contain solved circuits');
  assert(/noindex/.test(read(ok.out, 'verify.html')) && /noindex/.test(read(ok.out, 'profile.html')) && !/noindex/.test(read(ok.out, 'leaderboard.html')));
  assert(read(ok.out, 'sitemap.xml').includes(SITE + '/challenges') && read(ok.out, 'sitemap.xml').includes(SITE + '/leaderboard') && !read(ok.out, 'sitemap.xml').includes('verify') && !read(ok.out, 'sitemap.xml').includes('/profile'));
});
console.log(`build tests: ${n} passed${process.exitCode ? ', SOME FAILED' : ''}`);
