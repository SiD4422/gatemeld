#!/usr/bin/env node
/* GateMeld (by Nodexi) static build:  node scripts/build.mjs [--out dist] [--require-site-url]
 *
 * Source files contain the placeholder {{SITE_URL}} (canonical, Open Graph, Twitter, JSON-LD, llms.txt).
 * This script copies the deployable files into dist/ and:
 *   - SITE_URL set (or Vercel production env)  -> substitutes it and generates sitemap.xml + robots.txt (indexable site)
 *   - SITE_URL missing                          -> builds a NOINDEX site (no canonical/og:url/og:image tags, robots Disallow, no sitemap)
 *                                                  so an unconfigured deployment can never be indexed under a wrong address.
 *   - --require-site-url (use for production)   -> fail instead of building a NOINDEX site.
 * The domain is never guessed. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outDir = path.resolve(root, args.includes('--out') ? args[args.indexOf('--out') + 1] : 'dist');
const requireUrl = args.includes('--require-site-url') || process.env.REQUIRE_SITE_URL === '1';
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'site.config.json'), 'utf8'));

/* ---------- resolve + validate the base URL ---------- */
export function resolveSiteUrl(env) {
  let raw = (env.SITE_URL || '').trim();
  let source = 'SITE_URL';
  if (!raw && env.VERCEL_ENV === 'production' && env.VERCEL_PROJECT_PRODUCTION_URL) {
    raw = 'https://' + env.VERCEL_PROJECT_PRODUCTION_URL.trim(); source = 'VERCEL_PROJECT_PRODUCTION_URL (Vercel production build)';
  }
  if (!raw) return { url: null };
  let u;
  try { u = new URL(raw); } catch { return { error: `SITE_URL is not a valid URL: "${raw}"` }; }
  const local = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return { error: `SITE_URL must use https:// (got "${raw}")` };
  if ((u.pathname !== '/' && u.pathname !== '') || u.search || u.hash || u.username) return { error: `SITE_URL must be just the origin, e.g. https://www.example.com (got "${raw}")` };
  if (!local && !u.hostname.includes('.')) return { error: `SITE_URL host looks incomplete: "${u.hostname}"` };
  return { url: u.origin, source, local };
}

const res = resolveSiteUrl(process.env);
if (res.error) { console.error('BUILD FAILED: ' + res.error); process.exit(1); }
const SITE = res.url;
if (!SITE && requireUrl) { console.error('BUILD FAILED: SITE_URL is not set and --require-site-url was given.\n  Set SITE_URL to the public https:// address of the site (see docs/DEPLOY.md).'); process.exit(1); }

/* ---------- helpers ---------- */
const TOKEN = '{{SITE_URL}}';
function rmrf(p) { fs.rmSync(p, { recursive: true, force: true }); }
function copy(src, dst) { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); }

function transformHtml(html, file) {
  const crlf = html.includes('\r\n'); let t = html.replace(/\r\n/g, '\n');
  if (SITE) {
    t = t.split(TOKEN).join(SITE);
  } else {
    /* NOINDEX build: drop every tag that needs an absolute URL, strip {{SITE_URL}} from JSON-LD, and tell crawlers to stay away */
    t = t.replace(/^[ \t]*<(?:link|meta)\b[^>\n]*\{\{SITE_URL\}\}[^>\n]*>\n/gm, '');
    const sanitizeLd = (v) => {
      if (Array.isArray(v)) return v.map(sanitizeLd).filter(x => x !== undefined);
      if (v && typeof v === 'object') {
        for (const k of Object.keys(v)) {
          if ((k === 'url' || k === 'item' || k === '@id') && typeof v[k] === 'string' && v[k].includes(TOKEN)) {
            delete v[k];
          } else if (typeof v[k] === 'string') {
            v[k] = v[k].split(TOKEN).join('');
          } else {
            const sub = sanitizeLd(v[k]);
            if (sub && typeof sub === 'object' && !Array.isArray(sub) && Object.keys(sub).length === 0) delete v[k];
            else v[k] = sub;
          }
        }
      }
      return v;
    };
    t = t.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (m, body) => {
      try { const j = sanitizeLd(JSON.parse(body)); return '<script type="application/ld+json">\n' + JSON.stringify(j, null, 2) + '\n</script>'; }
      catch { return m.split(TOKEN).join(''); }
    });
    if (/name="robots"/.test(t)) {
      t = t.replace(/<meta\b[^>]*name="robots"[^>]*>/gi, '<meta name="robots" content="noindex, nofollow"/>');
    } else {
      t = t.replace('</head>', '<meta name="robots" content="noindex, nofollow"/>\n</head>');
    }
  }
  if (SITE && !res.local && t.includes('</head>')) {
    const claritySnippet = '\n<!-- Microsoft Clarity -->\n<script type="text/javascript">(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","100v0pcxaja");</script>\n';
    t = t.replace('</head>', claritySnippet + '</head>');
  }
  const vaSnippet = '\n<!-- Vercel Web Analytics & Speed Insights -->\n<script>window.va=window.va||function(){(window.vaq=window.vaq||[]).push(arguments);};window.si=window.si||function(){(window.siq=window.siq||[]).push(arguments);};</script>\n<script defer src="/_vercel/insights/script.js"></script>\n<script defer src="/_vercel/speed-insights/script.js"></script>\n';
  if (t.includes('</body>')) {
    t = t.replace('</body>', vaSnippet + '</body>');
  }
  return crlf ? t.replace(/\n/g, '\r\n') : t;
}
function transformText(txt) { return SITE ? txt.split(TOKEN).join(SITE) : txt.split(TOKEN).join(''); }

/* ---------- build ---------- */
rmrf(outDir); fs.mkdirSync(outDir, { recursive: true });
const manifestFiles = new Set(cfg.pages.map(p => p.file).concat(cfg.noindex));
const copied = [];
for (const f of fs.readdirSync(root)) {
  const full = path.join(root, f); if (!fs.statSync(full).isFile()) continue;
  const ext = path.extname(f).toLowerCase();
  if (ext === '.html') { if (!manifestFiles.has(f)) { console.error(`BUILD FAILED: ${f} is not listed in site.config.json (pages / noindex)`); process.exit(1); } fs.writeFileSync(path.join(outDir, f), transformHtml(fs.readFileSync(full, 'utf8'), f)); copied.push(f); }
  else if (['.js', '.css'].includes(ext)) { copy(full, path.join(outDir, f)); copied.push(f); }
  else if (cfg.assets.includes(f)) {
    if (['.txt'].includes(ext)) fs.writeFileSync(path.join(outDir, f), transformText(fs.readFileSync(full, 'utf8'))); else copy(full, path.join(outDir, f));
    copied.push(f);
  }
}
(function copyDir(rel) { const src = path.join(root, rel); if (!fs.existsSync(src)) return; for (const f of fs.readdirSync(src)) { const s = path.join(src, f); if (fs.statSync(s).isDirectory()) copyDir(path.join(rel, f)); else { copy(s, path.join(outDir, rel, f)); copied.push(path.join(rel, f)); } } })(cfg.vendor);
for (const a of cfg.assets) if (!copied.includes(a)) { console.error(`BUILD FAILED: asset listed in site.config.json is missing: ${a}`); process.exit(1); }

/* ---------- cloud-account configuration (public values only) ---------- */
export function cloudConfig(env, csp) {
  const url = (env.NX_SUPABASE_URL || '').trim(), key = (env.NX_SUPABASE_ANON_KEY || '').trim();
  const providers = (env.NX_OAUTH_PROVIDERS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!url && !key) { if (providers.length) return { error: 'NX_OAUTH_PROVIDERS is set but cloud accounts are not configured' }; return { cfg: { supabaseUrl: '', supabaseAnonKey: '', oauthProviders: [] } }; }
  if (!url || !key) return { error: 'Set BOTH NX_SUPABASE_URL and NX_SUPABASE_ANON_KEY (or neither)' };
  let u; try { u = new URL(url); } catch { return { error: `NX_SUPABASE_URL is not a valid URL: "${url}"` }; }
  if (u.protocol !== 'https:' || u.pathname !== '/' || u.search || u.hash || u.username) return { error: `NX_SUPABASE_URL must be an https:// origin such as https://abcd.supabase.co (got "${url}")` };
  const parts = key.split('.'); let payload;
  try { if (parts.length !== 3) throw 0; payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return { error: 'NX_SUPABASE_ANON_KEY is not a JWT (the "anon" / "publishable" key from the Supabase API settings is expected)' }; }
  if (payload.role === 'service_role') return { error: 'NX_SUPABASE_ANON_KEY is a SERVICE-ROLE key. That key bypasses all security rules and must NEVER be shipped to browsers. Use the anon key.' };
  if (payload.role !== 'anon') return { error: `NX_SUPABASE_ANON_KEY has role "${payload.role}", expected "anon"` };
  for (const p of providers) if (!['google', 'azure', 'github'].includes(p)) return { error: `NX_OAUTH_PROVIDERS: unsupported provider "${p}" (allowed: google, azure, github)` };
  /* the Content-Security-Policy must allow the browser to talk to that host, otherwise sign-in silently breaks in production */
  const m = /connect-src([^;]*)/.exec(csp || ''); const allowed = (m ? m[1] : '').trim().split(/\s+/);
  const okHost = allowed.some(s => { if (s === `https://${u.hostname}`) return true; const w = /^https:\/\/\*\.(.+)$/.exec(s); return !!w && u.hostname.endsWith('.' + w[1]); });
  if (!okHost) return { error: `vercel.json Content-Security-Policy connect-src does not allow ${u.origin}. Add "${u.origin}" to connect-src, otherwise browsers will block sign-in.` };
  return { cfg: { supabaseUrl: u.origin, supabaseAnonKey: key, oauthProviders: providers } };
}
{
  let csp = ''; try { csp = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')).headers.flatMap(h => h.headers).find(h => h.key === 'Content-Security-Policy').value; } catch {}
  const cc = cloudConfig(process.env, csp);
  if (cc.error) { console.error('BUILD FAILED: ' + cc.error); process.exit(1); }
  fs.writeFileSync(path.join(outDir, 'nx-config.js'), '/* Generated by scripts/build.mjs from NX_* environment variables. Public identifiers only. */\nwindow.NX_CONFIG = ' + JSON.stringify(cc.cfg) + ';\n');
  globalThis.__cloudOn = !!cc.cfg.supabaseUrl;
}

/* sitemap + robots (generated: never hand-edited, never stale) */
if (SITE) {
  const today = new Date().toISOString().slice(0, 10);
  const urls = cfg.pages.map(p => `  <url>\n    <loc>${SITE}${p.path === '/' ? '/' : p.path}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${p.changefreq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>`).join('\n');
  fs.writeFileSync(path.join(outDir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  const bots = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /login',
    'Disallow: /account',
    'Disallow: /verify',
    'Disallow: /profile',
    '',
    '# Welcome AI search & answer-engine crawlers',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    'User-agent: ChatGPT-User',
    'Allow: /',
    'User-agent: GPTBot',
    'Allow: /',
    'User-agent: ClaudeBot',
    'Allow: /',
    'User-agent: Claude-SearchBot',
    'Allow: /',
    'User-agent: PerplexityBot',
    'Allow: /',
    'User-agent: Google-Extended',
    'Allow: /',
    'User-agent: Applebot-Extended',
    'Allow: /',
    '',
    '# AI & LLM documentation',
    `# ${SITE}/llms.txt`,
    `# ${SITE}/llms-full.txt`,
    `LLMs-Txt: ${SITE}/llms.txt`,
    '',
    `Sitemap: ${SITE}/sitemap.xml`,
    ''
  ].join('\n');
  fs.writeFileSync(path.join(outDir, 'robots.txt'), bots);
} else {
  fs.writeFileSync(path.join(outDir, 'robots.txt'), '# GateMeld build without SITE_URL: not intended for indexing.\nUser-agent: *\nDisallow: /\n');
}

/* ---------- self-checks on the OUTPUT ---------- */
const problems = [];
(function scan(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f); if (fs.statSync(p).isDirectory()) { scan(p); continue; }
    if (!/\.(html|txt|xml|json)$/.test(f)) continue;
    const t = fs.readFileSync(p, 'utf8').replace(/data:[a-z\/+-]+;base64,[A-Za-z0-9+\/=]+/g, 'data:X');
    if (t.includes('{{')) problems.push(`${path.relative(outDir, p)}: unreplaced {{...}} placeholder`);
    if (/gateonix\.vercel\.app/i.test(t)) problems.push(`${path.relative(outDir, p)}: stale gateonix.vercel.app reference`);
    if (SITE && f.endsWith('.html') && !manifestFiles.has(f)) problems.push(`${f}: not in config`);
  }
})(outDir);
if (SITE) for (const p of cfg.pages) {
  const t = fs.readFileSync(path.join(outDir, p.file), 'utf8');
  const want = `<link rel="canonical" href="${SITE}${p.path}"/>`;
  if (!t.includes(want)) problems.push(`${p.file}: canonical should be ${SITE}${p.path}`);
  if (!t.includes(`property="og:url" content="${SITE}${p.path}"`)) problems.push(`${p.file}: og:url does not match canonical`);
  if (!t.includes(`content="${SITE}/og-image.png"`)) problems.push(`${p.file}: og:image not absolute`);
}
if (problems.length) { console.error('BUILD FAILED:\n  - ' + problems.join('\n  - ')); process.exit(1); }

console.log(`Built ${copied.length} files -> ${path.relative(root, outDir)}/`);
console.log(globalThis.__cloudOn ? '  Cloud accounts: ENABLED (Supabase configured)' : '  Cloud accounts: off (NX_SUPABASE_URL / NX_SUPABASE_ANON_KEY not set) — local demo accounts + Guest only');
if (SITE) console.log(`  Mode: INDEXABLE   base URL: ${SITE}  (from ${res.source})\n  Generated: sitemap.xml (${cfg.pages.length} URLs), robots.txt`);
else console.log('  Mode: NOINDEX (SITE_URL is not set)\n  !! canonical / Open Graph URLs / sitemap are omitted and crawlers are told to stay away.\n  !! Set SITE_URL to the real public address and rebuild before launch (docs/DEPLOY.md).');
