/* submit-challenge — the ONLY way a solution gets onto the leaderboard.
 *
 * The browser sends { challenge_id, circuit }. This function
 *   1. authenticates the caller with Supabase Auth (the user id comes from the verified token, never from the request body),
 *   2. loads the challenge from ITS OWN bundled copy (a client-supplied challenge definition is ignored),
 *   3. validates + re-simulates the circuit with the same engine/checker the site ships,
 *   4. only if every test passes records it through a database function that only the service role may call.
 * Runtime-neutral (Web Request/Response + fetch): index.ts wraps it for Supabase Edge Functions, the tests run it in Node.
 * Environment: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (secret, server only), ALLOWED_ORIGINS (optional, comma list). */
import * as engine from '../_shared/engine.mjs';
import checker from '../_shared/checker.mjs';
import circuitLib from '../_shared/circuit.mjs';
import bank from '../_shared/challenges.mjs';

const CHALLENGES = Object.fromEntries(bank.challenges.map(c => [c.id, c]));
const MAX_BODY = 262144;          // 256 KB: a challenge circuit is tiny (the checker refuses more than 200 components anyway)
const HTTP_TIMEOUT_MS = 8000;

function cors(req, env) {
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const origin = req.headers.get('origin') || '';
  const allow = allowed.length ? (allowed.includes(origin) ? origin : allowed[0]) : '*';   // bearer-token API: no cookies, so '*' is safe when not configured
  return { 'access-control-allow-origin': allow, 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-max-age': '600', vary: 'origin' };
}
const reply = (status, body, headers) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

/* what the browser may see about a verification (never internal details) */
function publicResult(r) {
  return { totalCases: r.totalCases, passedCases: r.passedCases, failingCase: r.failingCase, gateCount: r.gateCount, depth: r.depth === Infinity ? null : r.depth,
    error: r.error ? { code: r.error.code, message: r.error.message } : null };
}

export async function handle(req, env, deps = {}) {
  const f = deps.fetch || fetch, h = cors(req, env);
  const sig = () => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(HTTP_TIMEOUT_MS) : undefined);
  try {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (req.method !== 'POST') return reply(405, { ok: false, error: 'method_not_allowed' }, h);
    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) { console.error('submit-challenge: server is not configured'); return reply(500, { ok: false, error: 'server_not_configured' }, h); }

    /* 1. who is calling?  (asked of Supabase Auth, so expiry / revocation are respected) */
    const m = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i.exec(req.headers.get('authorization') || '');
    if (!m) return reply(401, { ok: false, error: 'unauthenticated' }, h);
    let user = null;
    try {
      const r = await f(env.SUPABASE_URL + '/auth/v1/user', { headers: { apikey: env.SUPABASE_ANON_KEY, authorization: 'Bearer ' + m[1] }, signal: sig() });
      if (r.ok) user = await r.json();
    } catch (e) { console.error('submit-challenge: auth service unreachable', String(e)); return reply(502, { ok: false, error: 'auth_unavailable' }, h); }
    if (!user || !/^[0-9a-f-]{36}$/i.test(String(user.id || ''))) return reply(401, { ok: false, error: 'unauthenticated' }, h);

    /* 2. the request */
    const declared = Number(req.headers.get('content-length') || 0);
    if (declared > MAX_BODY) return reply(413, { ok: false, error: 'too_large' }, h);
    const text = await req.text();
    if (text.length > MAX_BODY) return reply(413, { ok: false, error: 'too_large' }, h);
    let body; try { body = JSON.parse(text); } catch { return reply(400, { ok: false, error: 'bad_json' }, h); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.challenge_id !== 'string') return reply(400, { ok: false, error: 'bad_request' }, h);
    const challenge = Object.prototype.hasOwnProperty.call(CHALLENGES, body.challenge_id) ? CHALLENGES[body.challenge_id] : null;   // OUR copy; anything the client says about the challenge is ignored
    if (!challenge) return reply(404, { ok: false, error: 'unknown_challenge' }, h);

    const san = circuitLib.sanitize(body.circuit, engine.GATE_DEFS);
    if (!san.ok) return reply(200, { ok: true, passed: false, result: { totalCases: 0, passedCases: 0, failingCase: null, gateCount: 0, error: { code: 'bad_circuit', message: san.error } } }, h);

    /* 3. rate limit (database-backed, so it holds across function instances) */
    const rpc = async (name, args) => {
      const r = await f(env.SUPABASE_URL + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY, 'content-type': 'application/json' }, body: JSON.stringify(args), signal: sig() });
      const data = await r.json().catch(() => null);
      if (!r.ok) { const err = new Error('rpc ' + name + ' failed: ' + (data && data.message)); err.status = r.status; err.code = data && data.code; throw err; }
      return data;
    };
    let allowedNow;
    try { allowedNow = await rpc('check_submission_rate', { p_user: user.id }); } catch (e) { console.error('submit-challenge:', String(e)); return reply(502, { ok: false, error: 'database_unavailable' }, h); }
    if (allowedNow !== true) return reply(429, { ok: false, error: 'rate_limited', message: 'Too many attempts. Please wait a minute.' }, h);

    /* 4. verify with the real engine */
    const result = checker.verifyCircuit(san.circuit.gates, san.circuit.connections, challenge, { simulate: engine.simulateCircuit });
    if (!result.passed) return reply(200, { ok: true, passed: false, result: publicResult(result) }, h);

    /* 5. record (points and tier are decided inside the database from its own catalogue) */
    let progress;
    try { progress = await rpc('record_challenge_solution', { p_user: user.id, p_challenge: challenge.id, p_gate_count: result.gateCount, p_wire_count: result.wireCount, p_circuit: san.circuit }); }
    catch (e) { console.error('submit-challenge:', String(e)); return reply(e.code === 'P0002' ? 404 : 502, { ok: false, error: e.code === 'P0002' ? 'unknown_challenge' : 'database_unavailable' }, h); }
    return reply(200, { ok: true, passed: true, progress, result: publicResult(result) }, h);
  } catch (e) {
    console.error('submit-challenge: unexpected', String(e && e.stack || e));
    return reply(500, { ok: false, error: 'internal_error' }, h);
  }
}
