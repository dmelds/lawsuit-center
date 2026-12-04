/* Lawsuit Center voice input. voice_input v2.
 *
 * v2, Dec 3, 2026: a blocked microphone resets the button at once. Needs
 * microphone=(self) in _headers; the site sent microphone=() until then,
 * which blocked every tap with not-allowed.
 *
 * Adds a "Speak instead" button under a form's description box, so a visitor
 * can say what happened instead of typing it. A textarea opts in with the
 * data-lc-voice attribute. As of Dec 3, 2026 only afff-case-review carries
 * it, as a test: the AFFF form had the most phone visitors of any Center form
 * over the prior 28 days (16 of 30 sessions), and the description box is the
 * longest thing a visitor has to type on a phone.
 *
 * It uses the browser's own speech recognition (SpeechRecognition, or the
 * webkit-prefixed version in Chrome and Safari). A browser without it, such
 * as Firefox, never sees the button. The browser sends the audio to its
 * speech service (Google for Chrome on Android and desktop, Apple for any
 * browser on an iPhone, Microsoft for Edge), and the note under the button
 * says so without naming every vendor.
 *
 * What it does to the form:
 *   - The words are ADDED after anything already in the box. Nothing typed
 *     is replaced.
 *   - Each tap records one stretch of speech and stops after a pause. A
 *     visitor taps again to add more. One stretch per tap is used because
 *     continuous mode repeats words on Chrome for Android.
 *   - After the words land, it fires input and change on the textarea, so
 *     form-steps.js saves the answer and lead-events.js counts the field as
 *     filled, the same as typing would.
 *   - The button is type="button", so it never submits the form, and
 *     lead-events.js does not count it as a field.
 *
 * Reports GA4 event form_voice, kept apart from form_step so it never
 * becomes a session's last action in network.v_form_stops:
 *   lead_form    the form's name attribute
 *   voice_action start, text_added, no_speech, error, stopped
 *   voice_error  the browser's error code, on error only
 *   voice_chars  how many characters were added, on text_added only
 * No spoken or typed words are sent.
 *
 * To read the test, join form_voice sessions to network.v_form_stops on
 * user_pseudo_id and session_id and compare the lead rate of sessions with a
 * text_added against sessions on the same form without one.
 */
(function () {
  "use strict";

  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return;

  var EVENT = "form_voice";
  var GTAG_POLL_MS = 250;
  var GTAG_POLL_LIMIT = 40;

  var TEXT = {
    idle: "Speak instead",
    listening: "Listening. Tap to stop",
    again: "Tap to add more",
    note: "Your browser sends your voice to its speech service, such as Google's or Apple's, to turn it into text. Read the words over before you continue.",
    heard: "Added to your description. Read it over and fix any words that came out wrong.",
    noSpeech: "We did not hear anything. Tap the button and try again.",
    blocked: "Your browser blocked the microphone. You can type your description instead.",
    failed: "Voice input stopped working. You can type your description instead."
  };

  var CSS =
    ".lc-voice{display:flex;flex-direction:column;gap:6px;margin-top:10px}" +
    ".lc-voice__btn{display:inline-flex;align-items:center;gap:8px;align-self:flex-start;min-height:44px;padding:10px 18px;" +
      "background:transparent;border:1px solid var(--amber);border-radius:999px;color:var(--amber);" +
      "font:inherit;font-size:14.5px;font-weight:600;cursor:pointer}" +
    ".lc-voice__btn svg{width:18px;height:18px;flex:none}" +
    ".lc-voice__btn[aria-pressed='true']{background:var(--amber);color:#1a1306}" +
    ".lc-voice__btn[aria-pressed='true'] svg{animation:lc-voice-pulse 1.2s ease-in-out infinite}" +
    ".lc-voice__btn:focus-visible{outline:2px solid var(--amber);outline-offset:2px}" +
    ".lc-voice__status{min-height:0;font-size:13px;line-height:1.5;color:var(--ink-soft);margin:0}" +
    ".lc-voice__status:empty{display:none}" +
    "@keyframes lc-voice-pulse{0%,100%{opacity:1}50%{opacity:.45}}" +
    "@media (prefers-reduced-motion:reduce){.lc-voice__btn[aria-pressed='true'] svg{animation:none}}";

  var MIC =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="9" y="3" width="6" height="11" rx="3"></rect>' +
    '<path d="M5 11a7 7 0 0 0 14 0"></path><path d="M12 18v3"></path></svg>';

  function report(params) {
    var polls = 0;
    (function send() {
      if (typeof window.gtag === "function") { window.gtag("event", EVENT, params); return; }
      polls += 1;
      if (polls < GTAG_POLL_LIMIT) setTimeout(send, GTAG_POLL_MS);
    })();
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }

  function fire(target, type) {
    var event;
    try { event = new Event(type, { bubbles: true }); }
    catch (e) { event = document.createEvent("Event"); event.initEvent(type, true, false); }
    target.dispatchEvent(event);
  }

  function setup(box) {
    var form = box.form;
    if (!form || box.getAttribute("data-lc-voice-on")) return;
    box.setAttribute("data-lc-voice-on", "1");
    var formName = form.getAttribute("name") || "";

    var wrap = el("div", "lc-voice");
    var btn = el("button", "lc-voice__btn");
    btn.type = "button";
    btn.setAttribute("aria-pressed", "false");
    btn.setAttribute("aria-controls", box.id || "");
    var label = el("span", "lc-voice__label", TEXT.idle);
    btn.innerHTML = MIC;
    btn.appendChild(label);

    var note = el("p", "form-note lc-voice__note", TEXT.note);
    var status = el("p", "lc-voice__status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    if (!note.id) note.id = (box.id || "box") + "-voice-note";
    btn.setAttribute("aria-describedby", note.id);

    wrap.appendChild(btn);
    wrap.appendChild(status);
    wrap.appendChild(note);
    box.parentNode.insertBefore(wrap, box.nextSibling);

    var rec = null;
    var listening = false;
    var base = "";
    var finalText = "";
    var added = false;
    var failed = false;

    function joined(extra) {
      if (!extra) return base;
      var sep = base && !/\s$/.test(base) ? " " : "";
      return base + sep + extra;
    }

    function show(state) {
      listening = state;
      btn.setAttribute("aria-pressed", state ? "true" : "false");
      label.textContent = state ? TEXT.listening : (added ? TEXT.again : TEXT.idle);
    }

    function finish() {
      var words = finalText.replace(/\s+/g, " ").trim();
      box.value = joined(words);
      if (words) {
        added = true;
        status.textContent = TEXT.heard;
        fire(box, "input");
        fire(box, "change");
        report({ lead_form: formName, voice_action: "text_added", voice_chars: words.length });
      } else if (!failed) {
        status.textContent = TEXT.noSpeech;
        report({ lead_form: formName, voice_action: "no_speech" });
      }
      rec = null;
      show(false);
    }

    function start() {
      try {
        rec = new Recognition();
      } catch (e) {
        status.textContent = TEXT.failed;
        report({ lead_form: formName, voice_action: "error", voice_error: "construct" });
        return;
      }
      rec.lang = document.documentElement.getAttribute("lang") || "en-US";
      if (rec.lang === "en") rec.lang = "en-US";
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      base = box.value;
      finalText = "";
      failed = false;
      status.textContent = "";

      rec.onresult = function (event) {
        var interim = "";
        for (var i = event.resultIndex; i < event.results.length; i++) {
          var piece = event.results[i][0] ? event.results[i][0].transcript : "";
          if (event.results[i].isFinal) finalText += piece;
          else interim += piece;
        }
        box.value = joined((finalText + interim).replace(/\s+/g, " ").trim());
      };
      rec.onerror = function (event) {
        var code = (event && event.error) || "unknown";
        if (code === "no-speech" || code === "aborted") return;
        failed = true;
        status.textContent = (code === "not-allowed" || code === "service-not-allowed") ? TEXT.blocked : TEXT.failed;
        report({ lead_form: formName, voice_action: "error", voice_error: code });
        /* Chrome for Android does not always send end after a blocked
           microphone, which left the button reading "Listening". The button
           resets here, and the end that may follow is ignored. */
        var dead = rec;
        rec = null;
        show(false);
        if (dead) {
          dead.onresult = null;
          dead.onend = null;
          try { dead.abort(); } catch (e) {}
        }
      };
      rec.onend = finish;

      try {
        rec.start();
      } catch (e) {
        rec = null;
        status.textContent = TEXT.failed;
        report({ lead_form: formName, voice_action: "error", voice_error: "start" });
        return;
      }
      show(true);
      report({ lead_form: formName, voice_action: "start" });
    }

    function stop(reason) {
      if (!rec) return;
      if (reason) report({ lead_form: formName, voice_action: "stopped" });
      try { rec.stop(); } catch (e) { finish(); }
    }

    btn.addEventListener("click", function () {
      if (listening) stop("tap");
      else start();
    });

    /* A visitor who submits, switches apps or leaves mid-sentence keeps what
       was heard so far. */
    form.addEventListener("submit", function () { stop(""); });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") stop("");
    });
  }

  function init() {
    if (!document.getElementById("lc-voice-css")) {
      var style = document.createElement("style");
      style.id = "lc-voice-css";
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    var boxes = document.querySelectorAll("textarea[data-lc-voice]");
    for (var i = 0; i < boxes.length; i++) setup(boxes[i]);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
