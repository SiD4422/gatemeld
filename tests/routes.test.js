/* Static & built SEO, route heading visibility, NodeSim links, and legacy-brand hygiene tests. */
const cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'site.config.json'), 'utf8'));

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; }
  catch (e) { console.error('FAIL', name, '\n ', e.message); process.exitCode = 1; }
}

test('every indexable page has a real non-empty visible <h1> and no blank hero text-fill', () => {
  for (const p of cfg.pages) {
    const html = fs.readFileSync(path.join(root, p.file), 'utf8');
    const h1Match = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
    assert(h1Match, `${p.file} is missing <h1>`);
    const text = h1Match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    assert(text.length >= 3, `${p.file} has empty <h1>`);
    assert(!/hero\s+h1[^}]*-webkit-text-fill-color\s*:\s*transparent/i.test(html), `${p.file} uses transparent text-fill on h1`);
  }
});

test('legacy gateonix/Firebase references are gone from runtime HTML/CSS/JS', () => {
  const skip = new Set(['docs', 'tests', 'dist', '.git', 'node_modules', 'backend', 'vendor']);
  function walk(dir) {
    for (const f of fs.readdirSync(dir)) {
      if (skip.has(f)) continue;
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) { walk(p); continue; }
      if (!/\.(html|js|css|json)$/.test(f)) continue;
      const s = fs.readFileSync(p, 'utf8');
      assert(!/gateonix-86df2|gateonix_feedback|firebasejs|<[^>]*>Gate<span>onix<\/span>/i.test(s), `${path.relative(root, p)} still contains legacy gateonix/Firebase reference`);
    }
  }
  walk(root);
});

test('companion NodeSim analog simulator links are present on educational/overview pages', () => {
  for (const file of ['about.html', 'learn.html', 'help.html']) {
    const s = fs.readFileSync(path.join(root, file), 'utf8');
    assert(s.includes('https://nodesimapp.com'), `${file} should include a gentle link to https://nodesimapp.com`);
  }
});

test('production build with SITE_URL=https://gatemeld.com aligns canonicals, sitemap.xml, and robots.txt', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nxroutes-'));
  const clean = Object.assign({}, process.env);
  delete clean.VERCEL_ENV; delete clean.VERCEL_PROJECT_PRODUCTION_URL;
  const r = cp.spawnSync('node', [path.join(root, 'scripts/build.mjs'), '--out', out, '--require-site-url'], {
    env: Object.assign(clean, { SITE_URL: 'https://gatemeld.com' }),
    encoding: 'utf8'
  });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const sitemap = fs.readFileSync(path.join(out, 'sitemap.xml'), 'utf8');
  const robots = fs.readFileSync(path.join(out, 'robots.txt'), 'utf8');
  assert(robots.includes('Sitemap: https://gatemeld.com/sitemap.xml'));
  for (const bot of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'OAI-SearchBot', 'LLMs-Txt: https://gatemeld.com/llms.txt']) {
    assert(robots.includes(bot), `robots.txt missing ${bot}`);
  }
  const llms = fs.readFileSync(path.join(out, 'llms.txt'), 'utf8');
  const llmsFull = fs.readFileSync(path.join(out, 'llms-full.txt'), 'utf8');
  assert(llms.includes('https://gatemeld.com') && !llms.includes('{{SITE_URL}}'), 'llms.txt must expand SITE_URL');
  assert(llmsFull.includes('https://gatemeld.com') && !llmsFull.includes('{{SITE_URL}}'), 'llms-full.txt must expand SITE_URL');
  for (const p of cfg.pages) {
    assert(sitemap.includes(`<loc>https://gatemeld.com${p.path}</loc>`), `sitemap missing ${p.path}`);
    const html = fs.readFileSync(path.join(out, p.file), 'utf8');
    assert(html.includes(`<link rel="canonical" href="https://gatemeld.com${p.path}"/>`), `${p.file} canonical mismatch`);
  }
  fs.rmSync(out, { recursive: true, force: true });
});

test('all indexable pages meet SEO/AEO/GEO/AIO/SXO structural quality gates', () => {
  const decode = s => s.replace(/&amp;/g, '&').replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"');
  const idx = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const nav = fs.readFileSync(path.join(root, 'nav.js'), 'utf8');
  const reachable = new Set(['index.html']);
  for (const m of idx.matchAll(/\bhref="([^"#?]+)(?:[#?][^"]*)?"/g)) {
    const ref = m[1].replace(/^\//, '');
    if (ref.endsWith('.html')) reachable.add(ref);
    else if (/^[a-z0-9_-]+$/i.test(ref)) reachable.add(ref + '.html');
  }
  for (const m of nav.matchAll(/['"]\/([a-z0-9_-]+)(?:\.html)?['"]/gi)) reachable.add(m[1] + '.html');

  for (const p of cfg.pages) {
    const html = fs.readFileSync(path.join(root, p.file), 'utf8');
    const title = decode(/<title>([^<]+)<\/title>/.exec(html)[1]).trim();
    const desc = decode(/<meta\s+name="description"\s+content="([^"]+)"/.exec(html)[1]).trim();
    assert(title.length >= 10 && title.length <= 62, `${p.file} title length ${title.length}`);
    assert(desc.length >= 80 && desc.length <= 165, `${p.file} desc length ${desc.length}`);
    assert((html.match(/<main\b[^>]*\bid="main-content"[^>]*>/gi) || []).length === 1, `${p.file} missing unique <main id="main-content">`);
    assert(html.includes('BreadcrumbList'), `${p.file} missing BreadcrumbList JSON-LD`);
    assert(html.includes('href="/llms.txt"'), `${p.file} missing /llms.txt alternate link`);
    for (const img of html.matchAll(/<img\b[^>]*>/gi)) {
      assert(/\bwidth="/i.test(img[0]) && /\bheight="/i.test(img[0]), `${p.file} <img> missing width/height`);
    }
    assert(reachable.has(p.file), `${p.file} is unreachable from index.html or nav.js`);
  }
  assert(idx.includes('href="landing.css"') && !idx.includes('tailwindcss.com'), 'index.html must use static landing.css without third-party Tailwind CDN');
});

test('landing hero exposes quick interactive tool paths and graceful offline-safe community stats keepalive', () => {
  const idx = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const href of ['/challenges', '/kmap', '/boolean-algebra-truth-table', '/simulator', '/leaderboard']) {
    assert(idx.includes(`href="${href}"`), `index.html missing quick-launch or stat link ${href}`);
  }
  assert(idx.includes('data-preset-launch="adder_4bit"'), 'index.html missing above-the-fold 4-bit adder launcher');
  assert(idx.includes('/rest/v1/rpc/get_leaderboard'), 'index.html missing non-blocking Supabase keepalive read');
  assert(idx.includes('navigator.onLine === false'), 'index.html community pulse must remain offline-safe');

  const keepaliveWf = path.join(root, '.github/workflows/supabase-keepalive.yml');
  assert(fs.existsSync(keepaliveWf), 'missing .github/workflows/supabase-keepalive.yml');
  const wf = fs.readFileSync(keepaliveWf, 'utf8');
  assert(wf.includes('https://gatemeld.com/nx-config.js') && wf.includes('/rest/v1/rpc/get_leaderboard'));
});

console.log(`routes & seo tests: ${passed} passed`);
