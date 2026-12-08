// Lawsuit Center. Copyright (c) 2026 David Meldofsky. All rights reserved.
// No license is granted to copy, modify or redistribute this code.
//
// POST /.netlify/functions/form-trace   (added 12/8/26)
//
// lead-events.js v5 posts here, with navigator.sendBeacon, the form_step list of a visitor who
// touched an intake form, when they leave the page or post the form. GA4 never hears from a
// visitor whose browser blocks Google Analytics; this same-origin path still does. This function
// checks the trace field by field, keeps nothing a visitor typed (none is sent), adds phone,
// tablet or desktop from the browser string, drops crawlers, and forwards the trace to the Lead
// Desk's trace function, which stores it for the nightly BigQuery load (desk.form_traces).
//
// No IP address, browser string, cookie or form value is forwarded. Anything that does not match
// the expected shape is dropped whole. The reply is always 204, so the page never waits on it.
//
// Netlify env vars, already set for submission-created.js:
//   DESK_INGEST_URL  https://desk.lawsuit.center/.netlify/functions/ingest  (the trace URL is the
//                    same address ending in /trace; DESK_TRACE_URL overrides it when set)
//   DESK_INGEST_KEY  the desk's INGEST_KEY

const MAX_BODY = 16384;
const MAX_EVENTS = 120;
const TIMEOUT_MS = 5000;
// reenter, screen_next and screen_back since lead-events.js v6 (12/8/26).
const ACTIONS = new Set(["view", "enter", "reenter", "filled", "empty", "error", "submit_blocked", "submit_sent",
  "leave_page", "screen_next", "screen_back"]);
const RECAPTCHA = new Set(["solved", "unsolved", "not_loaded", "none"]);
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|python|curl|wget|httpclient/i;

function done() { return { statusCode: 204 }; }

function str(v, re, max) {
  if (typeof v !== "string") return null;
  const s = v.slice(0, max);
  return re.test(s) ? s : null;
}
function int(v) {
  return Number.isInteger(v) && v >= 0 && v <= 86400 ? v : null;
}

// Same rule as the Lead Desk's deviceOf (export.mjs). iPads on iPadOS 13 and later send a Mac
// browser string, so most iPads count as desktop.
function deviceOf(ua) {
  if (!/Mozilla\//.test(ua)) return null;
  if (/iPad|Tablet|Kindle|Silk\//.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) return "tablet";
  if (/iPhone|iPod|Android|Mobi/.test(ua)) return "phone";
  if (/Windows|Macintosh|CrOS|X11|Linux/.test(ua)) return "desktop";
  return null;
}

function clean(raw) {
  if (!raw || raw.v !== 1 || !Array.isArray(raw.ev) || !raw.ev.length) return null;
  const id = str(raw.id, /^[0-9a-f]{8,32}$/, 32);
  const form = str(raw.form, /^[a-z0-9-]{1,60}$/, 60);
  if (!id || !form) return null;
  const ev = [];
  for (const e of raw.ev.slice(0, MAX_EVENTS)) {
    if (!e || !ACTIONS.has(e.a)) return null;
    const f = str(e.f, /^[A-Za-z0-9_-]{1,60}$/, 60);
    const t = int(e.t);
    if (f === null || t === null) return null;
    const out = { a: e.a, f, t };
    if (e.s != null && int(e.s) !== null) out.s = e.s;
    if (e.e != null) { const r = str(e.e, /^[a-z0-9_-]{1,40}$/, 40); if (r) out.e = r; }
    if (e.n != null) { const n = str(e.n, /^[A-Za-z0-9_,-]{1,100}$/, 100); if (n) out.n = n; }
    if (e.r != null && RECAPTCHA.has(e.r)) out.r = e.r;
    for (const k of ["k", "d", "o", "c"]) if (e[k] != null && int(e[k]) !== null) out[k] = e[k];
    ev.push(out);
  }
  return {
    id,
    form,
    page: str(raw.page, /^\/[A-Za-z0-9_\-\/.]{0,120}$/, 121) || null,
    slot: str(raw.slot, /^[A-Za-z0-9_-]{1,100}$/, 100) || null,
    ga: raw.ga === true,
    ev,
  };
}

exports.handler = async function (event) {
  if (event.httpMethod !== "POST") return done();
  const body = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : (event.body || "");
  if (!body || body.length > MAX_BODY) return done();
  const ua = (event.headers && (event.headers["user-agent"] || event.headers["User-Agent"])) || "";
  if (!ua || BOT.test(ua)) return done();

  let raw;
  try { raw = JSON.parse(body); } catch (e) { return done(); }
  const trace = clean(raw);
  if (!trace) return done();
  trace.device = deviceOf(ua);
  trace.received_at = new Date().toISOString();

  const key = process.env.DESK_INGEST_KEY || "";
  const url = process.env.DESK_TRACE_URL || (process.env.DESK_INGEST_URL || "").replace(/\/ingest\/?$/, "/trace");
  if (!key || !/\/trace$/.test(url)) {
    console.error("form-trace: DESK_TRACE_URL or DESK_INGEST_URL/DESK_INGEST_KEY not set; trace dropped");
    return done();
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Ingest-Key": key },
      body: JSON.stringify({ trace }),
      signal: ctrl.signal,
    });
    if (res.status >= 300) console.error(`form-trace: desk answered ${res.status} for ${trace.form} ${trace.id}`);
  } catch (e) {
    console.error(`form-trace: desk not reached for ${trace.form} ${trace.id}: ${e.message}`);
  } finally {
    clearTimeout(timer);
  }
  return done();
};
