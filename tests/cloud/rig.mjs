#!/usr/bin/env node
/* Test rig that looks like a Supabase project to the browser:
 *   /rest/v1/*  -> a REAL PostgREST process in front of a REAL Postgres database that has the REAL migration (RLS and all)
 *   /auth/v1/*  -> a small STAND-IN for Supabase Auth (GoTrue): sign-up, password sign-in, refresh, user, logout, recover.
 *                  It stores users in auth.users and mints real HS256 JWTs that PostgREST verifies.
 * NOT covered by the stand-in: real e-mail delivery/confirmation, OAuth, password-strength rules, rate limits.
 * Prints one JSON line when ready:  {"ready":true,"url":"http://localhost:PORT","anonKey":"..."}   (or {"skipped":"reason"}) */
import http from 'node:http'; import crypto from 'node:crypto'; import cp from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..');
const PG = { host: process.env.PGHOST || '127.0.0.1', port: process.env.PGPORT || '54329', user: process.env.PGUSER || 'postgres' };
const DB = process.env.NX_E2E_DB || 'nx_e2e';
const PGRST = process.env.POSTGREST_BIN || (fs.existsSync('/tmp/pgrst/postgrest') ? '/tmp/pgrst/postgrest' : 'postgrest');
const SECRET = 'rig-secret-' + 'x'.repeat(40);
const skip = r => { console.log(JSON.stringify({ skipped: r })); process.exit(0); };

const psql = (sql, vars = {}, db = DB) => cp.spawnSync('psql', ['-h', PG.host, '-p', PG.port, '-U', PG.user, '-d', db, '-X', '-At', '-v', 'ON_ERROR_STOP=1', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-f', '-'], { input: sql, encoding: 'utf8' });
if (psql('select 1', {}, 'postgres').status !== 0) skip('no Postgres reachable');
if (cp.spawnSync(PGRST, ['--version']).status !== 0) skip('PostgREST binary not found (set POSTGREST_BIN)');
psql(`drop database if exists ${DB};`, {}, 'postgres'); psql(`create database ${DB};`, {}, 'postgres');
const migDir = path.join(root, 'backend/supabase/migrations');
for (const f of [path.join(root, 'tests/db/auth_shim.sql'), ...fs.readdirSync(migDir).filter(n => n.endsWith('.sql')).sort().map(n => path.join(migDir, n))]) { const r = psql(fs.readFileSync(f, 'utf8')); if (r.status !== 0) skip('migration failed: ' + path.basename(f) + ' ' + r.stderr.slice(0, 200)); }

/* ---------- JWT ---------- */
const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const sign = claims => { const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64(claims), s = crypto.createHmac('sha256', SECRET).update(h + '.' + p).digest('base64url'); return `${h}.${p}.${s}`; };
const verify = tok => { const [h, p, s] = String(tok || '').split('.'); if (!s) return null; const e = crypto.createHmac('sha256', SECRET).update(h + '.' + p).digest('base64url'); if (e !== s) return null; const c = JSON.parse(Buffer.from(p, 'base64url')); return c.exp && c.exp < Date.now() / 1000 ? null : c; };
const anonKey = sign({ role: 'anon', iss: 'rig', exp: Math.floor(Date.now() / 1000) + 86400 * 365 });
const serviceKey = sign({ role: 'service_role', iss: 'rig', exp: Math.floor(Date.now() / 1000) + 86400 * 365 });   /* held by the server function only; never printed to the browser */

/* ---------- stand-in auth ---------- */
const refresh = new Map(), mails = []; let confirmMode = false, ttl = 3600;
const hash = pw => { const salt = crypto.randomBytes(8).toString('hex'); return salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex'); };
const check = (pw, h) => { const [s, k] = String(h || '').split(':'); return !!k && crypto.timingSafeEqual(Buffer.from(k, 'hex'), crypto.scryptSync(pw, s, 32)); };
const userRow = email => { const r = psql(`select row_to_json(u) from (select id, email, raw_user_meta_data, encrypted_password, created_at from auth.users where lower(email) = lower(:'e')) u;`, { e: email }); return r.stdout.trim() ? JSON.parse(r.stdout.trim()) : null; };
const userById = id => { const r = psql(`select row_to_json(u) from (select id, email, raw_user_meta_data, created_at from auth.users where id = :'i') u;`, { i: id }); return r.stdout.trim() ? JSON.parse(r.stdout.trim()) : null; };
const pub = u => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.created_at, app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: u.raw_user_meta_data || {}, created_at: u.created_at });
function session(u) {
  const exp = Math.floor(Date.now() / 1000) + ttl, rt = crypto.randomBytes(16).toString('hex'); refresh.set(rt, u.id);
  return { access_token: sign({ sub: u.id, role: 'authenticated', aud: 'authenticated', email: u.email, exp, iat: exp - ttl, user_metadata: u.raw_user_meta_data || {} }), token_type: 'bearer', expires_in: ttl, expires_at: exp, refresh_token: rt, user: pub(u) };
}
const err = (res, code, error_code, msg) => json(res, code, { code, error_code, msg });
function json(res, code, body) { res.writeHead(code, { 'content-type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)); }
const readBody = req => new Promise(r => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });

async function auth(req, res, url, body) {
  const j = () => { try { return JSON.parse(body.toString() || '{}'); } catch { return {}; } };
  const p = url.pathname.replace('/auth/v1', '');
  if (p === '/signup' && req.method === 'POST') {
    const { email, password, data } = j();
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err(res, 422, 'validation_failed', 'Unable to validate email address: invalid format');
    if (!password || password.length < 6) return err(res, 422, 'weak_password', 'Password should be at least 6 characters.');
    if (userRow(email)) return err(res, 422, 'user_already_exists', 'User already registered');
    const r = psql(`insert into auth.users (email, raw_user_meta_data, encrypted_password) values (:'e', (:'d')::jsonb, :'h') returning id;`, { e: email, d: JSON.stringify(data || {}), h: hash(password) });
    if (r.status !== 0) return err(res, 500, 'unexpected_failure', r.stderr.slice(0, 120));
    const u = userRow(email); return confirmMode ? json(res, 200, pub(u)) : json(res, 200, session(u));
  }
  if (p === '/token' && req.method === 'POST') {
    const grant = url.searchParams.get('grant_type'), b = j();
    if (grant === 'password') { const u = userRow(b.email || ''); if (!u || !check(b.password || '', u.encrypted_password)) return err(res, 400, 'invalid_credentials', 'Invalid login credentials'); return json(res, 200, session(u)); }
    if (grant === 'refresh_token') { const id = refresh.get(b.refresh_token); if (!id) return err(res, 400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found'); refresh.delete(b.refresh_token); const u = userById(id); return u ? json(res, 200, session(u)) : err(res, 400, 'user_not_found', 'user not found'); }
    return err(res, 400, 'validation_failed', 'unsupported grant_type');
  }
  if (p === '/user') {
    const c = verify((req.headers.authorization || '').replace(/^Bearer /i, '')); if (!c || !c.sub) return err(res, 401, 'bad_jwt', 'invalid JWT');
    const u = userById(c.sub); if (!u) return err(res, 403, 'user_not_found', 'User from sub claim in JWT does not exist');
    if (req.method === 'GET') return json(res, 200, pub(u));
    if (req.method === 'PUT') { const b = j(); if (b.data) psql(`update auth.users set raw_user_meta_data = raw_user_meta_data || (:'d')::jsonb where id = :'i';`, { d: JSON.stringify(b.data), i: u.id }); if (b.password) psql(`update auth.users set encrypted_password = :'h' where id = :'i';`, { h: hash(b.password), i: u.id }); return json(res, 200, pub(userById(u.id))); }
  }
  if (p === '/logout') return json(res, 204);
  if (p === '/recover' && req.method === 'POST') { mails.push({ type: 'recover', to: j().email, at: Date.now() }); return json(res, 200, {}); }
  return err(res, 404, 'not_found', 'unsupported in test rig: ' + p);
}

/* ---------- PostgREST ---------- */
const prPort = 3900 + Math.floor(Math.random() * 90);
const pr = cp.spawn(PGRST, [], { env: { ...process.env, PGRST_DB_URI: `postgres://authenticator:test@${PG.host}:${PG.port}/${DB}`, PGRST_DB_SCHEMAS: 'public', PGRST_DB_ANON_ROLE: 'anon', PGRST_JWT_SECRET: SECRET, PGRST_SERVER_PORT: String(prPort), PGRST_DB_POOL: '5', PGRST_LOG_LEVEL: 'error' }, stdio: ['ignore', 'ignore', 'pipe'] });
let prErr = ''; pr.stderr.on('data', d => { prErr += d; });
process.on('exit', () => { try { pr.kill(); } catch {} }); ['SIGTERM', 'SIGINT'].forEach(s => process.on(s, () => process.exit(0)));

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version, prefer, accept-profile, content-profile, range, accept', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS', 'access-control-expose-headers': 'content-range, content-type', 'access-control-max-age': '600' };
const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, 'http://x'), body = await readBody(req);
  try {
    if (url.pathname.startsWith('/_rig/')) {
      if (url.pathname === '/_rig/reset') { psql('truncate auth.users cascade;'); refresh.clear(); mails.length = 0; confirmMode = false; ttl = 3600; return json(res, 200, { ok: true }); }
      if (url.pathname === '/_rig/mode') { const b = JSON.parse(body.toString() || '{}'); if ('confirm' in b) confirmMode = !!b.confirm; if (b.ttl) ttl = +b.ttl; return json(res, 200, { confirmMode, ttl }); }
      if (url.pathname === '/_rig/mails') return json(res, 200, mails);
      if (url.pathname === '/_rig/sql') { const r = psql(JSON.parse(body.toString()).sql); return json(res, 200, { out: r.stdout, err: r.stderr }); }
      if (url.pathname === '/_rig/revoke') { refresh.clear(); return json(res, 200, { ok: true }); }
      return json(res, 404, {});
    }
    const key = req.headers.apikey || ''; if (!verify(key)) return err(res, 401, 'invalid_api_key', 'No API key found in request');   /* the gateway checks the key like Supabase does */
    if (url.pathname === '/functions/v1/submit-challenge') {              /* the REAL handler.mjs, run in-process like an Edge Function */
      const { handle } = await import(pathToFileURL(path.join(root, 'backend/supabase/functions/submit-challenge/handler.mjs')).href);
      const fr = new Request('http://rig' + req.url, { method: req.method, headers: new Headers(Object.entries(req.headers).filter(([k]) => !['host', 'connection', 'content-length'].includes(k)).map(([k, v]) => [k, String(v)])), body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : body });
      const fres = await handle(fr, { SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, SUPABASE_ANON_KEY: anonKey, SUPABASE_SERVICE_ROLE_KEY: serviceKey, ALLOWED_ORIGINS: '' });
      fres.headers.forEach((v, k) => res.setHeader(k, v)); res.statusCode = fres.status; return res.end(Buffer.from(await fres.arrayBuffer()));
    }
    if (url.pathname.startsWith('/auth/v1/')) return auth(req, res, url, body);
    if (url.pathname.startsWith('/rest/v1/')) {
      const headers = { ...req.headers, host: `127.0.0.1:${prPort}` }; delete headers.origin; delete headers['content-length'];
      const upstream = http.request({ host: '127.0.0.1', port: prPort, method: req.method, path: url.pathname.replace('/rest/v1', '') + url.search, headers: { ...headers, 'content-length': body.length } }, up => {
        const h = { ...up.headers }; for (const k of Object.keys(CORS)) delete h[k]; res.writeHead(up.statusCode, h); up.pipe(res); });
      upstream.on('error', e => json(res, 502, { message: 'upstream: ' + e.message })); upstream.end(body); return;
    }
    json(res, 404, { message: 'not found' });
  } catch (e) { json(res, 500, { message: String(e).slice(0, 200) }); }
});
/* wait for PostgREST */
for (let i = 0; i < 60; i++) { const ok = await new Promise(r => http.get({ host: '127.0.0.1', port: prPort, path: '/' }, x => { x.resume(); r(true); }).on('error', () => r(false))); if (ok) break; await new Promise(r => setTimeout(r, 250)); if (i === 59) skip('PostgREST did not start: ' + prErr.slice(0, 300)); }
server.listen(0, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, url: `http://localhost:${server.address().port}`, anonKey })));
