/* notify-feedback — forwards newly inserted visitor feedback rows to nodexi.official@gmail.com via Resend.
 *
 * Security model (spam-proof without blocking anonymous feedback):
 *   1. Validates session_id matches ^sid_[0-9a-f]{32}$ and ignores untrusted client message text.
 *   2. Fetches only un-emailed visitor rows (emailed_at IS NULL, is_developer = false, created within 10 minutes)
 *      directly from public.feedback_messages using the service role key.
 *   3. Atomically claims each row with PATCH ...?id=eq.<id>&emailed_at=is.null before calling Resend so
 *      concurrent retries cannot double-send. Restores emailed_at = NULL if Resend returns an error.
 *   4. Caps outbound notification emails globally per hour so bots cannot exhaust quota. */

const DEFAULT_TO = 'nodexi.official@gmail.com';
const DEFAULT_FROM = 'GateMeld Feedback <onboarding@resend.dev>';
const HTTP_TIMEOUT_MS = 8000;
const MAX_PENDING_PER_CALL = 3;
const LOOKBACK_MS = 10 * 60 * 1000;
const HOURLY_EMAIL_CAP = 40;

function cors(req, env) {
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const origin = req.headers.get('origin') || '';
  const allow = allowed.length ? (allowed.includes(origin) ? origin : allowed[0]) : '*';
  return {
    'access-control-allow-origin': allow,
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-max-age': '600',
    vary: 'origin',
  };
}

const reply = (status, body, headers) => new Response(
  body === null ? null : JSON.stringify(body),
  { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } },
);

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function parseTopicAndBody(rawMessage) {
  const msg = String(rawMessage || '').trim();
  const m = /^\[(Bug|Feature|Challenge|General)\]\s*([\s\S]*)$/i.exec(msg);
  return m ? { topic: m[1], body: m[2] || msg } : { topic: 'Feedback', body: msg };
}

function buildEmailHtml(row, page) {
  const parsed = parseTopicAndBody(row.message);
  const sender = (row.name || '').trim() || 'Anonymous visitor';
  const created = row.created_at || new Date().toISOString();
  const pageClean = String(page || '/').slice(0, 200);
  return {
    subject: `[GateMeld ${parsed.topic}] from ${sender}`,
    html:
      `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;padding:20px;background:#f8fafc;color:#0f172a;">` +
        `<div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:20px;">` +
          `<div style="font-size:12px;font-weight:700;color:#2563eb;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">GateMeld by Nodexi · New ${esc(parsed.topic)}</div>` +
          `<h2 style="margin:0 0 14px;font-size:18px;color:#0f172a;">Message from ${esc(sender)}</h2>` +
          `<div style="background:#f1f5f9;border-left:3px solid #2563eb;border-radius:6px;padding:12px 14px;white-space:pre-wrap;font-size:14px;line-height:1.55;color:#0f172a;">${esc(row.message)}</div>` +
          `<table style="width:100%;margin-top:16px;font-size:12.5px;color:#475569;border-collapse:collapse;">` +
            `<tr><td style="padding:4px 0;font-weight:600;width:110px;">Page</td><td>${esc(pageClean)}</td></tr>` +
            `<tr><td style="padding:4px 0;font-weight:600;">Time (UTC)</td><td>${esc(created)}</td></tr>` +
            `<tr><td style="padding:4px 0;font-weight:600;">Session ID</td><td style="font-family:monospace;">${esc(row.session_id)}</td></tr>` +
            `<tr><td style="padding:4px 0;font-weight:600;">Message ID</td><td style="font-family:monospace;">${esc(row.id)}</td></tr>` +
          `</table>` +
        `</div>` +
        `<p style="font-size:11.5px;color:#64748b;margin:12px 4px 0;">Saved in Supabase table <code>public.feedback_messages</code>.</p>` +
      `</div>`,
    text:
      `GateMeld by Nodexi - New ${parsed.topic}\n` +
      `From: ${sender}\n` +
      `Page: ${pageClean}\n` +
      `Time (UTC): ${created}\n` +
      `Session ID: ${row.session_id}\n` +
      `Message ID: ${row.id}\n\n` +
      `${row.message}\n`,
  };
}

export async function handle(req, env, deps = {}) {
  const f = deps.fetch || fetch;
  const h = cors(req, env);
  const sig = () => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(HTTP_TIMEOUT_MS) : undefined);

  try {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (req.method !== 'POST') return reply(405, { ok: false, error: 'method_not_allowed' }, h);

    const supaUrl = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
    const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!supaUrl || !serviceKey) return reply(500, { ok: false, error: 'server_not_configured' }, h);

    const text = await req.text();
    if (text.length > 4096) return reply(413, { ok: false, error: 'too_large' }, h);
    let body;
    try { body = text ? JSON.parse(text) : {}; } catch { return reply(400, { ok: false, error: 'bad_json' }, h); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply(400, { ok: false, error: 'bad_request' }, h);

    const sid = String(body.session_id || '').trim();
    if (!/^sid_[0-9a-f]{32}$/.test(sid)) return reply(400, { ok: false, error: 'invalid_session_id' }, h);

    const resendKey = String(env.RESEND_API_KEY || '').trim();
    if (!resendKey) return reply(503, { ok: false, error: 'email_not_configured' }, h);

    const toList = String(env.FEEDBACK_TO_EMAIL || DEFAULT_TO).split(',').map(s => s.trim()).filter(Boolean);
    if (!toList.length) return reply(500, { ok: false, error: 'recipient_not_configured' }, h);
    const fromAddr = String(env.RESEND_FROM || DEFAULT_FROM).trim() || DEFAULT_FROM;

    const restHeaders = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    };

    const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
    const capRes = await f(`${supaUrl}/rest/v1/feedback_messages?select=id&emailed_at=gte.${encodeURIComponent(oneHourAgo)}&limit=${HOURLY_EMAIL_CAP}`, {
      headers: restHeaders,
      signal: sig(),
    });
    if (!capRes.ok) return reply(502, { ok: false, error: 'database_unavailable' }, h);
    const recentSent = await capRes.json().catch(() => []);
    if (Array.isArray(recentSent) && recentSent.length >= HOURLY_EMAIL_CAP) {
      return reply(200, { ok: true, skipped: 'hourly_cap' }, h);
    }

    const since = new Date(Date.now() - LOOKBACK_MS).toISOString();
    const q = `session_id=eq.${sid}&is_developer=eq.false&emailed_at=is.null&created_at=gte.${encodeURIComponent(since)}&order=created_at.asc&limit=${MAX_PENDING_PER_CALL}`;
    const pendingRes = await f(`${supaUrl}/rest/v1/feedback_messages?${q}`, { headers: restHeaders, signal: sig() });
    if (!pendingRes.ok) return reply(502, { ok: false, error: 'database_unavailable' }, h);
    const pending = await pendingRes.json().catch(() => []);
    if (!Array.isArray(pending) || !pending.length) {
      return reply(200, { ok: true, sent: 0, skipped: 'no_pending_row' }, h);
    }

    let sentCount = 0;
    for (const row of pending) {
      const claimRes = await f(`${supaUrl}/rest/v1/feedback_messages?id=eq.${encodeURIComponent(row.id)}&emailed_at=is.null`, {
        method: 'PATCH',
        headers: { ...restHeaders, Prefer: 'return=representation' },
        body: JSON.stringify({ emailed_at: new Date().toISOString() }),
        signal: sig(),
      });
      const claimed = await claimRes.json().catch(() => []);
      if (!claimRes.ok || !Array.isArray(claimed) || !claimed.length) continue;

      const mail = buildEmailHtml(row, body.page);
      let emailOk = false;
      try {
        const emailRes = await f('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: fromAddr, to: toList, subject: mail.subject, html: mail.html, text: mail.text }),
          signal: sig(),
        });
        emailOk = emailRes.ok;
        if (!emailOk) {
          const errBody = await emailRes.text().catch(() => '');
          console.error('notify-feedback: resend rejected', emailRes.status, errBody.slice(0, 240));
        }
      } catch (e) {
        console.error('notify-feedback: resend network error', String(e));
      }

      if (!emailOk) {
        await f(`${supaUrl}/rest/v1/feedback_messages?id=eq.${encodeURIComponent(row.id)}`, {
          method: 'PATCH',
          headers: restHeaders,
          body: JSON.stringify({ emailed_at: null }),
          signal: sig(),
        }).catch(() => {});
        return reply(502, { ok: false, error: 'email_delivery_failed', sent: sentCount }, h);
      }
      sentCount++;
    }

    return reply(200, { ok: true, sent: sentCount }, h);
  } catch (e) {
    console.error('notify-feedback:', String(e));
    return reply(500, { ok: false, error: 'internal_error' }, h);
  }
}
