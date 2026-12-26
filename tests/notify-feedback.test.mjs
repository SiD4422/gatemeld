/* Unit tests for notify-feedback Edge Function handler.mjs using stubbed fetch (no external network). */
import assert from 'node:assert';
import { handle } from '../backend/supabase/functions/notify-feedback/handler.mjs';

const SID = 'sid_' + 'a'.repeat(32);
const ENV = {
  SUPABASE_URL: 'https://proj.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'srv-secret',
  RESEND_API_KEY: 're_test_key',
  FEEDBACK_TO_EMAIL: 'nodexi.official@gmail.com',
};

let n = 0;
function req(method, body = {}) {
  return new Request('https://proj.supabase.co/functions/v1/notify-feedback', {
    method,
    headers: { origin: 'https://gatemeld.com', 'content-type': 'application/json' },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
}

async function test(name, fn) { await fn(); n++; }

await test('OPTIONS preflight returns 204 CORS headers', async () => {
  const r = await handle(req('OPTIONS'), ENV);
  assert.strictEqual(r.status, 204);
});

await test('rejects non-POST, bad JSON, and invalid session_id', async () => {
  assert.strictEqual((await handle(req('GET'), ENV)).status, 405);
  assert.strictEqual((await handle(req('POST', '{bad'), ENV)).status, 400);
  assert.strictEqual((await handle(req('POST', { session_id: 'bad' }), ENV)).status, 400);
});

await test('returns 503 cleanly when RESEND_API_KEY is unset', async () => {
  const r = await handle(req('POST', { session_id: SID }), { ...ENV, RESEND_API_KEY: '' });
  assert.strictEqual(r.status, 503);
  assert.strictEqual((await r.json()).error, 'email_not_configured');
});

await test('returns skipped when no un-emailed DB row exists (prevents direct endpoint spam)', async () => {
  const stubFetch = async url => {
    return new Response('[]', { status: 200 });
  };
  const r = await handle(req('POST', { session_id: SID }), ENV, { fetch: stubFetch });
  const j = await r.json();
  assert.strictEqual(r.status, 200);
  assert.strictEqual(j.sent, 0);
  assert.strictEqual(j.skipped, 'no_pending_row');
});

await test('claims row, escapes XSS HTML, sends Resend email to nodexi.official@gmail.com', async () => {
  const sentEmails = [];
  const patches = [];
  const row = {
    id: 'msg-1',
    session_id: SID,
    name: '<script>alert(1)</script>',
    message: '[Bug] Wire broken <img src=x onerror=alert(1)>',
    is_developer: false,
    created_at: '2026-12-26T08:50:00Z',
  };
  const stubFetch = async (url, init = {}) => {
    if (url.includes('emailed_at=gte.')) return new Response('[]', { status: 200 });
    if (url.includes('emailed_at=is.null') && (!init.method || init.method === 'GET')) return new Response(JSON.stringify([row]), { status: 200 });
    if (init.method === 'PATCH') {
      patches.push(JSON.parse(init.body));
      return new Response(JSON.stringify([{ ...row, emailed_at: '2026-12-26T08:50:01Z' }]), { status: 200 });
    }
    if (url === 'https://api.resend.com/emails') {
      sentEmails.push({ auth: init.headers.Authorization, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: 're_email_123' }), { status: 200 });
    }
    throw new Error('unexpected fetch: ' + url);
  };
  const r = await handle(req('POST', { session_id: SID, page: '/simulator#halfadder' }), ENV, { fetch: stubFetch });
  const j = await r.json();
  assert.strictEqual(r.status, 200);
  assert.strictEqual(j.sent, 1);
  assert.strictEqual(sentEmails.length, 1);
  assert.strictEqual(sentEmails[0].auth, 'Bearer re_test_key');
  assert.deepStrictEqual(sentEmails[0].body.to, ['nodexi.official@gmail.com']);
  assert(sentEmails[0].body.subject.includes('[GateMeld Bug]'));
  assert(!sentEmails[0].body.html.includes('<script>'));
  assert(!sentEmails[0].body.html.includes('<img '));
  assert(sentEmails[0].body.html.includes('&lt;script&gt;'));
  assert(sentEmails[0].body.text.includes('/simulator#halfadder'));
  assert.strictEqual(patches.length, 1);
});

await test('rolls back emailed_at on Resend error so message can be retried', async () => {
  const patches = [];
  const row = { id: 'msg-2', session_id: SID, name: 'Test', message: 'Hello', is_developer: false, created_at: '2026-12-26T08:50:00Z' };
  const stubFetch = async (url, init = {}) => {
    if (url.includes('emailed_at=gte.')) return new Response('[]', { status: 200 });
    if (url.includes('emailed_at=is.null') && (!init.method || init.method === 'GET')) return new Response(JSON.stringify([row]), { status: 200 });
    if (init.method === 'PATCH') { patches.push(JSON.parse(init.body)); return new Response(JSON.stringify([row]), { status: 200 }); }
    if (url === 'https://api.resend.com/emails') return new Response('{"message":"invalid key"}', { status: 403 });
    throw new Error('unexpected fetch: ' + url);
  };
  const r = await handle(req('POST', { session_id: SID }), ENV, { fetch: stubFetch });
  assert.strictEqual(r.status, 502);
  assert.strictEqual(patches.length, 2);
  assert(patches[0].emailed_at !== null);
  assert.strictEqual(patches[1].emailed_at, null);
});

await test('enforces global hourly rate cap cleanly', async () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ id: 'm' + i }));
  let resendCalled = false;
  const stubFetch = async url => {
    if (url.includes('emailed_at=gte.')) return new Response(JSON.stringify(rows), { status: 200 });
    if (url === 'https://api.resend.com/emails') resendCalled = true;
    return new Response('[]', { status: 200 });
  };
  const r = await handle(req('POST', { session_id: SID }), ENV, { fetch: stubFetch });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await r.json()).skipped, 'hourly_cap');
  assert.strictEqual(resendCalled, false);
});

console.log(`notify-feedback tests: ${n} passed`);
