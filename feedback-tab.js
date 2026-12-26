/* =========================================================================
   GateMeld (by Nodexi) Feedback Console
   Drop-in feedback tab. Builds its own DOM and syncs messages through
   Supabase (table: public.feedback_messages + RPC get_feedback_messages)
   using window.NX_CONFIG (supabaseUrl, supabaseAnonKey).
   ========================================================================= */

const MAX_MESSAGE_LEN = 500;
const MAX_NAME_LEN = 60;
const FEED_LIMIT = 50;
const SUBMIT_COOLDOWN_MS = 20000;
const SUBMIT_TIMEOUT_MS = 12000;
const POLL_INTERVAL_MS = 15000;

function readConfig() {
  const cfg = (typeof window !== "undefined" && window.NX_CONFIG) || {};
  const url = String(cfg.supabaseUrl || "").trim().replace(/\/+$/, "");
  const key = String(cfg.supabaseAnonKey || "").trim();
  return { url, key, ok: Boolean(url && key) };
}

function getSessionId() {
  let sid = null;
  try { sid = localStorage.getItem("gtx_fb_sid"); } catch { /* storage unavailable */ }
  if (!sid || !/^sid_[0-9a-f]{32}$/.test(sid)) {
    const b = new Uint8Array(16);
    (self.crypto || window.crypto).getRandomValues(b);
    sid = "sid_" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    try { localStorage.setItem("gtx_fb_sid", sid); } catch { /* ignore */ }
  }
  return sid;
}
const SESSION_ID = getSessionId();

// ---- DOM ----------------------------------------------------------------

function buildWidget() {
  const embedTarget = document.getElementById("gtx-fb-embed");
  const isEmbed = !!embedTarget;

  const root = document.createElement("div");
  root.className = isEmbed ? "gtx-feedback-embed" : "gtx-feedback-widget";
  root.id = isEmbed ? "gtx-feedback-embed-root" : "gtx-feedback-widget";
  root.dataset.open = isEmbed ? "true" : "false";

  const chatHTML = `
    <header class="gtx-chat-header">
      <div class="gtx-chat-avatar">
        <span class="avatar-icon">⬡</span>
        <div class="status-dot"></div>
      </div>
      <div class="gtx-chat-info">
        <h3>GateMeld · Nodexi</h3>
        <p>Direct feedback thread</p>
      </div>
      ${!isEmbed ? '<button type="button" class="gtx-chat-close" id="gtx-fb-close-btn" aria-label="Close chat">✕</button>' : ''}
    </header>
    <div class="gtx-chat-feed" id="gtx-fb-feed">
      <p class="gtx-fb-status" id="gtx-fb-status">Connecting…</p>
    </div>
    <form class="gtx-chat-input-bar" id="gtx-fb-form" novalidate>
      <div class="gtx-fb-meta-row">
        <div class="gtx-fb-topics" role="group" aria-label="Feedback topic (optional)">
          <button type="button" class="gtx-fb-chip" data-topic="Bug" aria-pressed="false">Bug</button>
          <button type="button" class="gtx-fb-chip" data-topic="Feature" aria-pressed="false">Feature</button>
          <button type="button" class="gtx-fb-chip" data-topic="Challenge" aria-pressed="false">Challenge</button>
          <button type="button" class="gtx-fb-chip" data-ctx="1" aria-pressed="false" title="Attach current page path">Attach Page</button>
        </div>
        <span class="gtx-fb-counter" id="gtx-fb-counter">0 / ${MAX_MESSAGE_LEN}</span>
      </div>
      <input class="gtx-chat-name" id="gtx-fb-name" type="text" maxlength="${MAX_NAME_LEN}" placeholder="Name (optional)" autocomplete="off">
      <div class="gtx-chat-input-wrapper">
        <textarea class="gtx-chat-textarea" id="gtx-fb-message" maxlength="${MAX_MESSAGE_LEN}" placeholder="Type your feedback, bug report, or request..." required rows="1"></textarea>
        <button type="submit" class="gtx-chat-send" id="gtx-fb-send-btn" title="Send" aria-label="Send feedback">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
        </button>
      </div>
      <div class="gtx-fb-hp" aria-hidden="true">
        <label for="gtx-fb-website">Leave blank</label>
        <input id="gtx-fb-website" name="website" type="text" tabindex="-1" autocomplete="off">
      </div>
      <p class="gtx-fb-form-msg" id="gtx-fb-form-msg" role="status" hidden></p>
    </form>
  `;

  if (isEmbed) {
    root.innerHTML = `<section class="gtx-chat-window" id="gtx-fb-panel">${chatHTML}</section>`;
    embedTarget.appendChild(root);
  } else {
    root.innerHTML = `
      <button type="button" class="gtx-fb-tab" id="gtx-fb-tab-btn" aria-expanded="false" aria-controls="gtx-fb-panel">
        <span class="gtx-fb-tab-dot" aria-hidden="true"></span>Feedback
      </button>
      <div class="gtx-fb-overlay" id="gtx-fb-overlay"></div>
      <section class="gtx-chat-window gtx-chat-window-floating" id="gtx-fb-panel" role="dialog" aria-label="Feedback" aria-hidden="true">
        ${chatHTML}
      </section>
    `;
    document.body.appendChild(root);
  }

  guardSubmit(root);
  return { root, isEmbed };
}

function guardSubmit(root) {
  const form = root.querySelector("#gtx-fb-form");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (form.dataset.ready === "true") return;
    const cfg = readConfig();
    const text = cfg.ok
      ? "Connecting to chat... try again shortly."
      : "Feedback storage isn't connected on this deployment.";
    showFormMsg(form.querySelector("#gtx-fb-form-msg"), text, "error");
  });
}

// ---- open / close ---------------------------------------------------------

function initInteractions({ root, isEmbed }) {
  const textarea = root.querySelector("#gtx-fb-message");
  const form = root.querySelector("#gtx-fb-form");
  let pollTimer = 0;

  textarea.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (form.dataset.ready === "true" && form.checkValidity()) {
        form.dispatchEvent(new Event("submit", { cancelable: true }));
      }
    }
  });

  if (isEmbed) {
    connectFeedback(root, (fn) => {
      clearInterval(pollTimer);
      pollTimer = setInterval(() => { if (!document.hidden) fn(); }, POLL_INTERVAL_MS);
    });
    window.addEventListener("pagehide", () => clearInterval(pollTimer));
    return;
  }

  const tabBtn = root.querySelector("#gtx-fb-tab-btn");
  const closeBtn = root.querySelector("#gtx-fb-close-btn");
  const overlay = root.querySelector("#gtx-fb-overlay");
  const panel = root.querySelector("#gtx-fb-panel");

  let connected = false;
  let refreshFn = null;

  function open() {
    root.dataset.open = "true";
    tabBtn.setAttribute("aria-expanded", "true");
    panel.setAttribute("aria-hidden", "false");
    form.querySelector("#gtx-fb-message").focus();

    if (!connected) {
      connected = true;
      connectFeedback(root, (fn) => { refreshFn = fn; });
    } else if (refreshFn) {
      refreshFn();
    }
    clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (root.dataset.open === "true" && !document.hidden && refreshFn) refreshFn();
    }, POLL_INTERVAL_MS);
  }

  function close() {
    root.dataset.open = "false";
    tabBtn.setAttribute("aria-expanded", "false");
    panel.setAttribute("aria-hidden", "true");
    clearInterval(pollTimer);
    tabBtn.focus();
  }

  function toggle() {
    if (root.dataset.open === "true") close();
    else open();
  }

  tabBtn.addEventListener("click", toggle);
  closeBtn.addEventListener("click", close);
  overlay.addEventListener("click", close);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && root.dataset.open === "true") close();
  });
  window.addEventListener("pagehide", () => clearInterval(pollTimer));

  window.GateMeldFeedback = window.NodexiFeedback = { open, close, toggle };
}

// ---- Supabase connection ------------------------------------------------

async function supaFetch(cfg, path, body, method = "POST", timeoutMs = SUBMIT_TIMEOUT_MS, extraHeaders = {}) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => { if (ctrl) ctrl.abort(); }, timeoutMs);
  try {
    const resp = await fetch(`${cfg.url}${path}`, {
      method,
      signal: ctrl ? ctrl.signal : undefined,
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        "Content-Type": "application/json",
        ...extraHeaders,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await resp.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
    if (!resp.ok) {
      const msg = (json && (json.message || json.error || json.hint)) || `HTTP ${resp.status}`;
      throw new Error(msg);
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

async function connectFeedback(root, registerPoller) {
  const feedEl = root.querySelector("#gtx-fb-feed");
  const form = root.querySelector("#gtx-fb-form");
  const cfg = readConfig();

  if (!cfg.ok) {
    setStatus(feedEl, "Feedback storage isn't connected on this deployment.", "error");
    disableForm(form, "Feedback is unavailable right now.");
    return;
  }

  let firstLoad = true;
  const pendingEntries = [];

  async function refreshThread(silent) {
    try {
      const rows = await supaFetch(cfg, "/rest/v1/rpc/get_feedback_messages", { p_session_id: SESSION_ID });
      const list = Array.isArray(rows) ? rows.slice(0, FEED_LIMIT) : [];
      list.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
      renderFeed(feedEl, list.concat(pendingEntries), firstLoad);
      firstLoad = false;
      return true;
    } catch (err) {
      if (!silent) {
        setStatus(feedEl, "Couldn't reach feedback storage.", "error");
        disableForm(form, "Feedback is unavailable right now.");
      }
      return false;
    }
  }

  const ok = await refreshThread(false);
  if (!ok) return;

  form.dataset.ready = "true";
  if (registerPoller) registerPoller(() => refreshThread(true));
  wireSubmit(form, feedEl, cfg, pendingEntries, () => refreshThread(true));
}

// ---- feed rendering -----------------------------------------------------

function renderFeed(feedEl, entries, firstLoad) {
  const prevScrollTop = feedEl.scrollTop;
  const isScrolledToBottom = feedEl.scrollHeight - feedEl.clientHeight <= feedEl.scrollTop + 10;

  if (!entries || entries.length === 0) {
    feedEl.innerHTML = `<p class="gtx-fb-empty">No messages yet. Report a bug, suggest a component or challenge, or say hello.</p>`;
    return;
  }

  feedEl.innerHTML = "";
  const sorted = [...entries].sort((a, b) => {
    const tA = a.created_at ? new Date(a.created_at).getTime() : Date.now();
    const tB = b.created_at ? new Date(b.created_at).getTime() : Date.now();
    return tA - tB;
  });

  for (const entry of sorted) {
    const isDev = entry.is_developer === true || entry.isDeveloper === true;
    const sid = entry.session_id || entry.sessionId;
    const isMine = sid === SESSION_ID && !isDev;

    const card = document.createElement("div");
    card.className = isMine ? "gtx-chat-bubble-right" : "gtx-chat-bubble-left";

    const bubble = document.createElement("div");
    bubble.className = "gtx-chat-bubble-inner";

    if (!isMine) {
      const name = document.createElement("span");
      name.className = "gtx-chat-name-lbl";
      name.textContent = isDev ? "GateMeld Team" : ((entry.name || "").trim() || "Anonymous");
      bubble.appendChild(name);
    }

    const msg = document.createElement("p");
    msg.className = "gtx-chat-msg-text";
    msg.textContent = entry.message || "";
    bubble.appendChild(msg);

    const time = document.createElement("span");
    time.className = "gtx-chat-time";
    time.textContent = entry.pending ? "Sending…" : relativeTime(entry.created_at || entry.createdAt);
    if (entry.pending) card.classList.add("gtx-pending");

    card.append(bubble, time);
    feedEl.appendChild(card);
  }

  if (firstLoad || isScrolledToBottom) {
    feedEl.scrollTop = feedEl.scrollHeight;
  } else {
    feedEl.scrollTop = prevScrollTop;
  }
}

function relativeTime(ts) {
  if (!ts) return "just now";
  const d = ts instanceof Date ? ts : (typeof ts.toDate === "function" ? ts.toDate() : new Date(ts));
  if (Number.isNaN(d.getTime())) return "just now";
  const diffMs = Date.now() - d.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString();
}

function setStatus(feedEl, text, kind = "") {
  feedEl.innerHTML = "";
  const p = document.createElement("p");
  p.className = "gtx-fb-status";
  p.dataset.kind = kind;
  p.textContent = text;
  feedEl.appendChild(p);
}

function disableForm(form, reason) {
  form.querySelector("#gtx-fb-send-btn").disabled = true;
  const textarea = form.querySelector("#gtx-fb-message");
  textarea.disabled = true;
  textarea.placeholder = reason;
}

// ---- submit ---------------------------------------------------------------

function wireSubmit(form, feedEl, cfg, pendingEntries, refreshThread) {
  const hpInput = form.querySelector("#gtx-fb-website");
  const sendBtn = form.querySelector("#gtx-fb-send-btn");
  const formMsg = form.querySelector("#gtx-fb-form-msg");
  const msgInput = form.querySelector("#gtx-fb-message");
  const nameInput = form.querySelector("#gtx-fb-name");
  const counterEl = form.querySelector("#gtx-fb-counter");
  const topicBtns = Array.from(form.querySelectorAll(".gtx-fb-chip[data-topic]"));
  const ctxBtn = form.querySelector(".gtx-fb-chip[data-ctx]");
  let selectedTopic = "";
  let attachPage = false;

  topicBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = btn.dataset.topic || "";
      selectedTopic = selectedTopic === val ? "" : val;
      topicBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.topic === selectedTopic)));
    });
  });

  if (ctxBtn) {
    ctxBtn.addEventListener("click", () => {
      attachPage = !attachPage;
      ctxBtn.setAttribute("aria-pressed", String(attachPage));
    });
  }

  function syncCounter() {
    if (!counterEl || !msgInput) return;
    counterEl.textContent = `${msgInput.value.length} / ${MAX_MESSAGE_LEN}`;
  }
  if (msgInput) {
    msgInput.addEventListener("input", () => {
      syncCounter();
      msgInput.style.height = "auto";
      msgInput.style.height = Math.min(120, msgInput.scrollHeight) + "px";
    });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    formMsg.hidden = true;

    if (hpInput && hpInput.value) return;

    const rawMessage = (msgInput.value || "").trim();
    if (!rawMessage) {
      showFormMsg(formMsg, "Write a message first.", "error");
      return;
    }

    const prefix = selectedTopic ? `[${selectedTopic}] ` : "";
    const pageTag = attachPage ? ` (${location.pathname}${location.hash || ""})` : "";
    const message = (prefix + rawMessage + pageTag).trim();

    const waitMs = SUBMIT_COOLDOWN_MS - (Date.now() - getLastSubmitTs());
    if (waitMs > 0) {
      showFormMsg(formMsg, `Wait ${Math.ceil(waitMs / 1000)}s before sending again.`, "error");
      return;
    }

    sendBtn.disabled = true;
    const oldMsg = msgInput.value;
    if (msgInput) {
      msgInput.value = "";
      msgInput.style.height = "auto";
      syncCounter();
    }
    setLastSubmitTs(Date.now());

    const payload = {
      session_id: SESSION_ID,
      message: message.slice(0, MAX_MESSAGE_LEN),
    };
    const name = nameInput ? nameInput.value.trim() : "";
    if (name) payload.name = name.slice(0, MAX_NAME_LEN);

    const pendingItem = {
      id: "pending-" + Date.now(),
      session_id: SESSION_ID,
      name: payload.name || null,
      message: payload.message,
      is_developer: false,
      created_at: new Date().toISOString(),
      pending: true,
    };
    pendingEntries.push(pendingItem);
    renderFeed(feedEl, pendingEntries, true);

    try {
      await supaFetch(cfg, "/rest/v1/feedback_messages", payload, "POST", SUBMIT_TIMEOUT_MS, { Prefer: "return=minimal" });
      try {
        fetch(`${cfg.url}/functions/v1/notify-feedback`, {
          method: "POST",
          headers: {
            apikey: cfg.key,
            Authorization: `Bearer ${cfg.key}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            session_id: SESSION_ID,
            page: `${location.pathname}${location.hash || ""}`.slice(0, 200),
          }),
        }).catch(() => {});
      } catch {
        /* non-blocking email notification trigger */
      }
      const idx = pendingEntries.indexOf(pendingItem);
      if (idx !== -1) pendingEntries.splice(idx, 1);
      selectedTopic = "";
      topicBtns.forEach((b) => b.setAttribute("aria-pressed", "false"));
      attachPage = false;
      if (ctxBtn) ctxBtn.setAttribute("aria-pressed", "false");
      await refreshThread();
      showFormMsg(formMsg, "Sent. Thank you!", "ok");
    } catch (err) {
      const idx = pendingEntries.indexOf(pendingItem);
      if (idx !== -1) pendingEntries.splice(idx, 1);
      await refreshThread();
      if (msgInput) { msgInput.value = oldMsg; syncCounter(); }
      setLastSubmitTs(0);
      showFormMsg(formMsg, "Not confirmed. If your message appears in the chat above it was delivered; otherwise check your connection and try again.", "error");
    } finally {
      sendBtn.disabled = false;
    }
  });
}

function showFormMsg(el, text, kind) {
  el.textContent = text;
  el.dataset.kind = kind;
  el.hidden = false;
}

function getLastSubmitTs() {
  try {
    return Number(localStorage.getItem("gtx_fb_last_submit")) || 0;
  } catch {
    return 0;
  }
}

function setLastSubmitTs(ts) {
  try {
    localStorage.setItem("gtx_fb_last_submit", String(ts));
  } catch {
    /* ignore */
  }
}

// ---- init -----------------------------------------------------------------

function init() {
  if (document.getElementById("gtx-feedback-widget") || document.getElementById("gtx-feedback-embed-root")) return;
  const config = buildWidget();
  initInteractions(config);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
