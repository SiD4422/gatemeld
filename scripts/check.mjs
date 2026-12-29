#!/usr/bin/env node
/* Static checks (this project has no linter/type-checker/bundler, so this is the lint step):
 *   - syntax of every .js file (feedback-tab.js as an ES module) and of every inline <script>
 *   - broken local links / script / stylesheet / image references, and in-page #anchors
 *   - high-signal secret patterns
 *   - SEO source consistency (canonical / og tags with the {{SITE_URL}} placeholder on every public page)
 *   - gates.js (the simulation engine) is byte-identical to the audited original
 * Exit code 1 on any problem. */
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'site.config.json'), 'utf8'));
const problems = [], notes = []; let checks = 0;
const bad = m => problems.push(m);
const SKIP = new Set(['node_modules', 'dist', '.git', 'tests', 'docs']);
const files = (dir, rel = '') => fs.readdirSync(dir).flatMap(f => { if (SKIP.has(f)) return []; const p = path.join(dir, f), r = path.join(rel, f); return fs.statSync(p).isDirectory() ? files(p, r) : [r]; });
const all = files(root);

/* 1. syntax */
for (const f of all.filter(f => f.endsWith('.js') && !f.startsWith('vendor'))) {
  checks++; const src = fs.readFileSync(path.join(root, f), 'utf8');
  try { if (f === 'feedback-tab.js') new vm.SourceTextModule(src); else new vm.Script(src, { filename: f }); }
  catch (e) { if (f === 'feedback-tab.js' && /SourceTextModule/.test(String(e))) { const r = (await import('node:child_process')).spawnSync('node', ['--input-type=module', '--check'], { input: src, encoding: 'utf8' }); if (r.status) bad(`${f}: ${r.stderr.split('\n')[0]}`); } else bad(`${f}: ${e.message}`); }
}
const pages = all.filter(f => f.endsWith('.html'));
for (const f of pages) {
  const html = fs.readFileSync(path.join(root, f), 'utf8');
  [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)].forEach((m, i) => {
    if (/ld\+json/.test(m[1])) { checks++; try { JSON.parse(m[2].replace(/\{\{SITE_URL\}\}/g, 'https://x.test')); } catch (e) { bad(`${f}: invalid JSON-LD (${e.message})`); } return; }
    if (!m[2].trim()) return; checks++;
    try { if (/type="module"/.test(m[1])) return; new vm.Script(m[2].replace(/<!--/g, '//'), { filename: `${f}#inline${i}` }); } catch (e) { bad(`${f}: inline script ${i}: ${e.message}`); }
  });
}

/* 2. links */
const exists = p => fs.existsSync(path.join(root, p));
function resolveRef(ref) {
  let p = ref.split('#')[0].split('?')[0]; if (!p) return true;
  p = p.replace(/^\//, ''); if (p === '') return true;
  return exists(p) || exists(p + '.html') || ['llms.txt', 'llms-full.txt'].includes(p);
}
const ids = f => new Set([...fs.readFileSync(path.join(root, f), 'utf8').matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
for (const f of pages) {
  const html = fs.readFileSync(path.join(root, f), 'utf8').replace(/data:[a-z\/+-]+;base64,[A-Za-z0-9+\/=]+/g, 'data:X');
  for (const m of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
    const ref = m[1]; checks++;
    if (/^(https?:|mailto:|tel:|data:|javascript:|\/\/|\{\{)/.test(ref)) { if (/^javascript:/i.test(ref)) bad(`${f}: javascript: URL`); continue; }
    if (ref.startsWith('#')) { if (ref.length > 1 && !ids(f).has(ref.slice(1))) bad(`${f}: anchor ${ref} has no matching id`); continue; }
    if (!resolveRef(ref)) bad(`${f}: broken reference "${ref}"`);
    else if (ref.includes('#')) { const [p, a] = ref.split('#'); const tf = fs.existsSync(path.join(root, p.replace(/^\//, ''))) ? p.replace(/^\//, '') : p.replace(/^\//, '') + '.html'; if (a && tf.endsWith('.html') && !ids(tf).has(a)) bad(`${f}: ${ref} -> no id "${a}" in ${tf}`); }
  }
}
for (const need of cfg.assets.concat(['vendor/jspdf.umd.min.js'])) { checks++; if (!exists(need)) bad(`missing required file: ${need}`); }
{ const mf = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')); for (const i of mf.icons || []) { checks++; if (!exists(i.src.replace(/^\//, ''))) bad(`manifest icon missing: ${i.src}`); } }

/* 3. secrets */
const PATTERNS = [[/AKIA[0-9A-Z]{16}/, 'AWS access key'], [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'], [/sk_live_[0-9a-zA-Z]{10,}/, 'Stripe live key'], [/gh[pousr]_[0-9A-Za-z]{30,}/, 'GitHub token'], [/xox[baprs]-[0-9A-Za-z-]{10,}/, 'Slack token'], [/"private_key"\s*:/, 'service-account JSON'], [/client_secret/i, 'client secret']];
for (const f of all.filter(f => /\.(js|html|json|css|txt|md|mjs|py)$/.test(f) && !f.startsWith('vendor') && f !== path.join('scripts', 'check.mjs'))) {
  const t = fs.readFileSync(path.join(root, f), 'utf8'); checks++;
  PATTERNS.forEach(([re, what]) => { if (re.test(t)) bad(`${f}: looks like a ${what}`); });
  if (/AIza[0-9A-Za-z_-]{35}/.test(t)) notes.push(`${f}: contains a Google/Firebase WEB api key (public by design; restrict it in Google Cloud — see docs/FEEDBACK_SETUP.md)`);
}
for (const f of fs.readdirSync(root)) if (/^\.env($|\.)/.test(f) && f !== '.env.example') bad(`${f}: environment file must not be committed`);

/* 4. SEO / AEO / GEO / AIO / SXO source consistency */
const decodeEnt = s => s.replace(/&amp;/g, '&').replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
for (const p of cfg.pages) {
  checks++; const t = fs.readFileSync(path.join(root, p.file), 'utf8');
  if (!t.includes(`<link rel="canonical" href="{{SITE_URL}}${p.path}"/>`)) bad(`${p.file}: canonical must be {{SITE_URL}}${p.path}`);
  ['og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt'].forEach(k => { if (!t.includes(`property="${k}"`)) bad(`${p.file}: missing ${k}`); });
  ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image'].forEach(k => { if (!t.includes(`name="${k}"`)) bad(`${p.file}: missing ${k}`); });
  const tm = /<title>([^<]+)<\/title>/.exec(t), dm = /<meta\s+name="description"\s+content="([^"]+)"/.exec(t);
  const tLen = tm ? decodeEnt(tm[1]).trim().length : 0, dLen = dm ? decodeEnt(dm[1]).trim().length : 0;
  if (tLen < 10 || tLen > 62) bad(`${p.file}: title length ${tLen} out of 10..62 range`);
  if (dLen < 80 || dLen > 165) bad(`${p.file}: meta description length ${dLen} out of 80..165 range`);
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(t);
  if (!h1 || !h1[1].replace(/<[^>]+>/g, ' ').trim()) bad(`${p.file}: missing or empty visible <h1>`);
  const mains = [...t.matchAll(/<main\b[^>]*\bid="main-content"[^>]*>/gi)];
  if (mains.length !== 1) bad(`${p.file}: expected exactly 1 <main id="main-content"> landmark (found ${mains.length})`);
  if (!t.includes('BreadcrumbList')) bad(`${p.file}: missing BreadcrumbList JSON-LD`);
  if (!t.includes('href="/llms.txt"')) bad(`${p.file}: missing <link rel="alternate" ... href="/llms.txt"/>`);
  if (t.includes('fonts.googleapis.com') && !/rel="preconnect"[^>]*fonts\.gstatic\.com[^>]*crossorigin/i.test(t)) bad(`${p.file}: missing fonts.gstatic.com crossorigin preconnect`);
  for (const img of t.matchAll(/<img\b[^>]*>/gi)) {
    if (!/\bwidth="/i.test(img[0]) || !/\bheight="/i.test(img[0])) bad(`${p.file}: <img> missing explicit width/height`);
  }
  if (/https?:\/\/[^"' ]*(?:gateonix|nodexi)\.vercel\.app/i.test(t) || /gateonix-86df2|gateonix_feedback/i.test(t)) bad(`${p.file}: hard-coded legacy domain or project`);
}
checks++;
{
  const idx = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const nav = fs.readFileSync(path.join(root, 'nav.js'), 'utf8');
  const reachable = new Set(['index.html']);
  for (const m of idx.matchAll(/\bhref="([^"#?]+)(?:[#?][^"]*)?"/g)) {
    const ref = m[1].replace(/^\//, '');
    if (ref.endsWith('.html')) reachable.add(ref);
    else if (/^[a-z0-9_-]+$/i.test(ref)) reachable.add(ref + '.html');
  }
  for (const m of nav.matchAll(/['"]\/([a-z0-9_-]+)(?:\.html)?['"]/gi)) reachable.add(m[1] + '.html');
  for (const p of cfg.pages) if (!reachable.has(p.file)) bad(`${p.file}: orphan indexable page (not linked from index.html or nav.js)`);
}
checks++;
if (/gateonix-86df2|gateonix_feedback/i.test(fs.readFileSync(path.join(root, 'feedback-tab.js'), 'utf8'))) bad('feedback-tab.js: legacy Firebase reference remains');
for (const f of cfg.noindex) { checks++; if (!/name="robots" content="noindex/.test(fs.readFileSync(path.join(root, f), 'utf8'))) bad(`${f}: must be noindex`); }

/* 5. engine lock */
checks++; const want = fs.readFileSync(path.join(root, 'tests/gates.sha256'), 'utf8').split(/\s+/)[0];
const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'gates.js'))).digest('hex');
if (got !== want) bad(`gates.js changed (sha256 ${got}) — it must match the audited original ${want}. If the change is deliberate, re-audit and update tests/gates.sha256.`);

console.log(`check: ${checks} checks, ${problems.length} problems`); notes.forEach(n => console.log('  note: ' + n));
if (problems.length) { problems.forEach(p => console.error('  - ' + p)); process.exit(1); }
