/* Lawsuit Center form steps. form_steps v1.
 *
 * Shows a claimant intake form as two or three short screens ON PHONES:
 *
 *   1  the situation question, as tap rows in place of the phone's pop-up list
 *   2  the questions about what happened
 *   3  state, name, email, phone, consent, reCAPTCHA and Submit
 *
 * It is the same form underneath. Nothing is added to, removed from or
 * renamed in what the form posts, the fields keep their page order, and there
 * is still one submission. A form opts in with data-lc-steps on its <form>
 * tag, which form_steps.py writes. With this script blocked or missing, the
 * form shows as the one long page it is in the HTML.
 *
 * Desktop and tablet visitors get that same one long page. ONLY_WHEN below
 * is the media query that decides, read once when the page loads: a window
 * narrower than 768px, or a touch device turned sideways. Over Oct 5 to
 * Dec 2, 2026, 16 of 32 desktop visitors who started a form finished it
 * against 8 of 37 on phones, so the desktop form is left as it is and serves
 * as the comparison for reading whether the screens helped. Set ONLY_WHEN to
 * "" to show the screens on every device.
 *
 * Why: in the form_step data for Nov 17 to Dec 2, 2026, 19 US phone visitors
 * touched a form and 2 sent it. Ten of the other 17 left within the first
 * one to three questions.
 *
 * How the screens are cut, from the form's direct children in page order:
 *   screen 1  the first child that holds a visible field. It must hold a
 *             required <select>; a form built any other way is left alone.
 *   last      from the child that holds "country" or "state" to the end.
 *   middle    whatever sits between. A form with nothing between has two
 *             screens.
 *
 * Works beside the other two form scripts, and depends on their order:
 *
 *   form-validation.js  checks name, email and phone on Submit. All three are
 *     on the last screen, so it runs as before.
 *   lead-events.js      records form_step per field from focus and change
 *     events. A tap row sets the select and dispatches change, so the
 *     situation field is recorded as before. Continue never calls
 *     checkValidity() or reportValidity(), because both raise the "invalid"
 *     event that lead-events.js reports as submit_blocked. Continue reads
 *     validity.valid, which raises nothing, and marks a missed field
 *     aria-invalid, which lead-events.js reports as an error on that field.
 *
 * This file is loaded with defer AFTER lead-events.js, and starts on
 * DOMContentLoaded, so a ?situation= prefill has already been applied when
 * the first screen is chosen. A visitor who arrives with the situation
 * already picked starts on screen 2 with their answer shown and a Change
 * button.
 *
 * Reports GA4 event form_screen when a visitor moves between screens:
 * lead_form, screen (the one arrived at), screen_total, screen_dir (next or
 * back) and screen_at (seconds since page load). No field value is sent.
 * Since 12/8/26 the same move also raises the DOM event lc-screen on the
 * form (detail: screen, total, dir), which lead-events.js v6 adds to the
 * form trace Center's own server receives, so a reader whose browser blocks
 * Google Analytics still shows the screens they moved between.
 *
 * Answers are kept in sessionStorage under lc_form:<form name> so that a
 * visitor who switches apps and comes back to a reloaded tab keeps them.
 * Checkboxes, the honeypot and the reCAPTCHA token are never stored. The
 * entry is removed when the form posts, and sessionStorage ends with the tab.
 */
(function () {
  "use strict";

  var ONLY_WHEN = "(max-width: 767px), (max-height: 500px) and (pointer: coarse)";
  var STORE_PREFIX = "lc_form:";
  var EVENT = "form_screen";
  var GTAG_POLL_MS = 250;
  var GTAG_POLL_LIMIT = 40;
  var pageStart = Date.now();
  var started = false;

  var TEXT = {
    count: function (n, total) { return "Step " + n + " of " + total; },
    next: "Continue",
    back: "Back",
    change: "Change",
    pick: "Please pick one to continue.",
    fill: "Please fill this in to continue.",
    middleTitle: "A few details",
    lastTitle: "Where can a firm reach you?"
  };

  var CSS =
    "form[data-lc-step]>[data-lc-off]{display:none!important}" +
    "form[data-lc-step] textarea{min-height:96px}" +
    ".lc-steps__head{display:flex;flex-direction:column;gap:8px}" +
    ".lc-steps__count{margin:0;font-size:13px;font-weight:600;letter-spacing:.04em;color:var(--amber)}" +
    ".lc-steps__track{height:6px;border-radius:3px;background:var(--border-strong)}" +
    ".lc-steps__fill{height:6px;border-radius:3px;background:var(--amber);transition:width .2s ease}" +
    ".lc-steps__title{margin:0;font-family:var(--display);font-weight:500;font-size:22px;line-height:1.25;color:var(--ink)}" +
    ".lc-steps__title:focus{outline:none}" +
    ".lc-steps__native{display:none!important}" +
    ".lc-opts{display:flex;flex-direction:column;gap:8px}" +
    ".lc-opt{display:flex;align-items:center;gap:12px;width:100%;min-height:48px;padding:10px 14px;text-align:left;" +
      "background:var(--bg);border:1px solid var(--border-strong);border-radius:10px;color:var(--ink);" +
      "font:inherit;font-size:16px;line-height:1.35;cursor:pointer}" +
    ".lc-opt::before{content:'';flex:none;box-sizing:border-box;width:18px;height:18px;border:2px solid var(--ink-soft);border-radius:50%}" +
    ".lc-opt[aria-pressed='true']{border-color:var(--amber)}" +
    ".lc-opt[aria-pressed='true']::before{border-color:var(--amber);background:radial-gradient(circle,var(--amber) 0 45%,transparent 50%)}" +
    ".lc-opt:focus-visible,.lc-steps__back:focus-visible,.lc-chip__change:focus-visible{outline:2px solid var(--amber);outline-offset:2px}" +
    ".lc-chip{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;" +
      "border:1px solid var(--amber);border-radius:10px;font-size:14.5px;line-height:1.4;color:var(--ink)}" +
    ".lc-chip__change,.lc-steps__back{background:none;border:0;padding:12px 4px;min-height:44px;font:inherit;font-size:14.5px;" +
      "font-weight:600;color:var(--amber);cursor:pointer;white-space:nowrap}" +
    ".lc-steps__nav{display:flex;flex-direction:column;align-items:stretch;gap:4px}" +
    ".lc-steps__next{width:100%;padding:16px 30px;font-size:15.5px;border:0;cursor:pointer}" +
    ".lc-steps__back{align-self:center}" +
    ".lc-step-error{margin:6px 0 0;font-size:13px;line-height:1.5;color:#e07a5f}";

  function read(key) {
    try { return sessionStorage.getItem(key); } catch (e) { return null; }
  }
  function write(key, value) {
    try { sessionStorage.setItem(key, value); } catch (e) {}
  }
  function clear(key) {
    try { sessionStorage.removeItem(key); } catch (e) {}
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }

  function report(params) {
    var polls = 0;
    (function send() {
      if (typeof window.gtag === "function") { window.gtag("event", EVENT, params); return; }
      polls += 1;
      if (polls < GTAG_POLL_LIMIT) setTimeout(send, GTAG_POLL_MS);
    })();
  }

  /* A field the visitor can see and fill. Hidden inputs, the honeypot and
     the reCAPTCHA token are not fields. */
  function isField(node, honeypot) {
    var tag = (node.tagName || "").toLowerCase();
    if (tag !== "input" && tag !== "select" && tag !== "textarea") return false;
    var type = (node.getAttribute("type") || "").toLowerCase();
    if (type === "hidden" || type === "submit" || type === "button" || type === "reset" || type === "image") return false;
    var name = node.getAttribute("name") || "";
    if (!name || name === honeypot || name.indexOf("g-recaptcha") === 0) return false;
    return true;
  }

  function fieldsIn(node, honeypot) {
    var out = [];
    var all = node.querySelectorAll ? node.querySelectorAll("input, select, textarea") : [];
    for (var i = 0; i < all.length; i++) if (isField(all[i], honeypot)) out.push(all[i]);
    return out;
  }

  function setUp(form) {
    var formName = form.getAttribute("name") || "unknown";
    var honeypot = form.getAttribute("netlify-honeypot") || "bot-field";
    var storeKey = STORE_PREFIX + formName;

    /* ---- cut the form's children into screens ---- */
    var kids = [];
    for (var k = 0; k < form.children.length; k++) kids.push(form.children[k]);

    var firstAt = -1;
    var lastAt = -1;
    for (var i = 0; i < kids.length; i++) {
      var inside = fieldsIn(kids[i], honeypot);
      if (!inside.length) continue;
      if (firstAt === -1) firstAt = i;
      for (var j = 0; j < inside.length; j++) {
        var nm = inside[j].getAttribute("name");
        if (lastAt === -1 && i > firstAt && (nm === "country" || nm === "state")) lastAt = i;
      }
    }
    if (firstAt === -1 || lastAt === -1) return;
    var select = kids[firstAt].querySelector("select");
    if (!select || !select.required) return;

    var hasMiddle = lastAt > firstAt + 1;
    var total = hasMiddle ? 3 : 2;
    var lastScreen = total;

    var screens = { 1: [kids[firstAt]], 2: [], 3: [] };
    var m;
    if (hasMiddle) for (m = firstAt + 1; m < lastAt; m++) screens[2].push(kids[m]);
    for (m = lastAt; m < kids.length; m++) screens[lastScreen].push(kids[m]);

    /* ---- screen 1: tap rows in place of the pop-up list ---- */
    var firstField = kids[firstAt];
    var label = firstField.querySelector("label");
    var labelId = "";
    if (label) {
      labelId = label.id || ("lc-steps-label-" + formName);
      label.id = labelId;
    }
    var opts = el("div", "lc-opts");
    opts.setAttribute("role", "group");
    if (labelId) opts.setAttribute("aria-labelledby", labelId);
    var rows = [];
    for (var o = 0; o < select.options.length; o++) {
      if (!select.options[o].value) continue;
      (function (option) {
        var row = el("button", "lc-opt", option.textContent.replace(/\s+/g, " ").trim());
        row.type = "button";
        row.setAttribute("aria-pressed", "false");
        row.setAttribute("data-value", option.value);
        row.addEventListener("click", function () {
          choose(option.value);
          go(2, "next");
        });
        rows.push(row);
        opts.appendChild(row);
      })(select.options[o]);
    }
    select.classList.add("lc-steps__native");
    select.setAttribute("tabindex", "-1");
    select.parentNode.insertBefore(opts, select.nextSibling);
    var pickError = el("p", "lc-step-error", TEXT.pick);
    pickError.setAttribute("role", "alert");
    pickError.style.display = "none";
    opts.parentNode.insertBefore(pickError, opts.nextSibling);

    function selectedText() {
      var option = select.options[select.selectedIndex];
      return option && option.value ? option.textContent.replace(/\s+/g, " ").trim() : "";
    }

    function syncRows() {
      for (var r = 0; r < rows.length; r++) {
        rows[r].setAttribute("aria-pressed", rows[r].getAttribute("data-value") === select.value ? "true" : "false");
      }
      chipText.textContent = selectedText();
      firstNav.style.display = select.value ? "" : "none";
      if (select.value) pickError.style.display = "none";
    }

    function choose(value) {
      if (select.value !== value) {
        select.value = value;
        try { select.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
      }
      syncRows();
    }

    /* ---- the pieces this script adds, each a direct child of the form ---- */
    var head = el("div", "lc-steps__head");
    var count = el("p", "lc-steps__count");
    count.setAttribute("aria-live", "polite");
    var track = el("div", "lc-steps__track");
    track.setAttribute("aria-hidden", "true");
    var fill = el("div", "lc-steps__fill");
    track.appendChild(fill);
    head.appendChild(count);
    head.appendChild(track);
    form.insertBefore(head, kids[firstAt]);

    function navBlock(withNext, withBack) {
      var nav = el("div", "lc-steps__nav");
      if (withNext) {
        var next = el("button", "btn btn--amber lc-steps__next", TEXT.next);
        next.type = "button";
        next.addEventListener("click", function () { advance(); });
        nav.appendChild(next);
      }
      if (withBack) {
        var back = el("button", "lc-steps__back", TEXT.back);
        back.type = "button";
        back.addEventListener("click", function () { go(current - 1, "back"); });
        nav.appendChild(back);
      }
      return nav;
    }

    /* Screen 1 shows Continue only once an answer is picked: a tap on a row
       moves on by itself, and Continue is there for a visitor who came back
       to this screen or arrived with the answer already set. */
    var firstNav = navBlock(true, false);
    form.insertBefore(firstNav, kids[firstAt].nextSibling);
    screens[1].push(firstNav);

    var chip = el("div", "lc-chip");
    var chipText = el("span", "lc-chip__text");
    var chipChange = el("button", "lc-chip__change", TEXT.change);
    chipChange.type = "button";
    chipChange.addEventListener("click", function () { go(1, "back"); });
    chip.appendChild(chipText);
    chip.appendChild(chipChange);

    var titles = {};
    function title(text) {
      var node = el("p", "lc-steps__title", text);
      node.setAttribute("tabindex", "-1");
      return node;
    }

    if (hasMiddle) {
      titles[2] = title(TEXT.middleTitle);
      form.insertBefore(chip, screens[2][0]);
      form.insertBefore(titles[2], screens[2][0]);
      var midNav = navBlock(true, true);
      form.insertBefore(midNav, kids[lastAt]);
      screens[2].unshift(chip, titles[2]);
      screens[2].push(midNav);
    }
    titles[lastScreen] = title(TEXT.lastTitle);
    form.insertBefore(titles[lastScreen], kids[lastAt]);
    screens[lastScreen].unshift(titles[lastScreen]);
    if (!hasMiddle) {
      form.insertBefore(chip, titles[lastScreen]);
      screens[lastScreen].unshift(chip);
    }
    var lastNav = navBlock(false, true);
    form.appendChild(lastNav);
    screens[lastScreen].push(lastNav);

    /* ---- per-screen checks, without raising the browser's invalid event ---- */
    function errorFor(field) {
      var node = field.parentNode.querySelector('.lc-step-error[data-for="' + field.name + '"]');
      if (node) return node;
      node = el("p", "lc-step-error");
      node.setAttribute("data-for", field.name);
      node.setAttribute("role", "alert");
      node.style.display = "none";
      field.parentNode.appendChild(node);
      return node;
    }

    function clearMark(field) {
      var node = field.parentNode.querySelector('.lc-step-error[data-for="' + field.name + '"]');
      if (node) node.style.display = "none";
      if (field.getAttribute("data-lc-marked")) {
        field.removeAttribute("data-lc-marked");
        field.removeAttribute("aria-invalid");
      }
    }

    /* A page's own script may hide a field that does not apply (inline
       display:none or the hidden attribute). Such a field is not asked for. */
    function switchedOff(field) {
      for (var node = field; node && node !== form; node = node.parentNode) {
        if (node.hidden || (node.style && node.style.display === "none")) return true;
      }
      return false;
    }

    function firstInvalid(n) {
      var list = screens[n];
      for (var a = 0; a < list.length; a++) {
        var fields = fieldsIn(list[a], honeypot);
        for (var b = 0; b < fields.length; b++) {
          if (switchedOff(fields[b])) continue;
          if (fields[b].validity && !fields[b].validity.valid) return fields[b];
        }
      }
      return null;
    }

    function mark(field) {
      if (field === select) {
        pickError.style.display = "block";
        if (rows.length) rows[0].focus();
        return;
      }
      var node = errorFor(field);
      node.textContent = field.validity.valueMissing
        ? (field.tagName.toLowerCase() === "select" ? TEXT.pick : TEXT.fill)
        : (field.validationMessage || TEXT.fill);
      node.style.display = "block";
      field.setAttribute("data-lc-marked", "1");
      field.setAttribute("aria-invalid", "true");
      try { field.focus(); } catch (e) {}
    }

    function advance() {
      var bad = firstInvalid(current);
      if (bad) { mark(bad); return; }
      go(current + 1, "next");
    }

    /* ---- moving between screens ---- */
    var current = 0;

    function show(n) {
      current = n;
      form.setAttribute("data-lc-step", String(n));
      for (var s = 1; s <= 3; s++) {
        for (var c = 0; c < screens[s].length; c++) {
          if (s === n) screens[s][c].removeAttribute("data-lc-off");
          else screens[s][c].setAttribute("data-lc-off", "");
        }
      }
      count.textContent = TEXT.count(n, total);
      fill.style.width = Math.round((n / total) * 100) + "%";
      syncRows();
    }

    function go(n, dir) {
      if (n < 1 || n > total || n === current) return;
      show(n);
      save();
      try {
        var top = form.getBoundingClientRect().top + (window.pageYOffset || 0) - 96;
        window.scrollTo(0, Math.max(0, top));
      } catch (e) {}
      var focusOn = titles[n] || (rows.length ? (form.querySelector('.lc-opt[aria-pressed="true"]') || rows[0]) : null);
      if (focusOn) { try { focusOn.focus({ preventScroll: true }); } catch (e2) {} }
      report({
        lead_form: formName,
        screen: n,
        screen_total: total,
        screen_dir: dir,
        screen_at: Math.max(0, Math.round((Date.now() - pageStart) / 1000))
      });
      try {
        form.dispatchEvent(new CustomEvent("lc-screen", { detail: { screen: n, total: total, dir: dir } }));
      } catch (e3) {}
    }

    /* ---- keeping answers across a reload of the same tab ---- */
    function storable(field) {
      var type = (field.getAttribute("type") || "").toLowerCase();
      return type !== "checkbox" && type !== "radio" && type !== "password" && type !== "file";
    }

    function save() {
      var values = {};
      var all = fieldsIn(form, honeypot);
      for (var a = 0; a < all.length; a++) {
        if (storable(all[a]) && all[a].value) values[all[a].name] = all[a].value;
      }
      write(storeKey, JSON.stringify({ step: current, values: values }));
    }

    function restore() {
      var raw = read(storeKey);
      if (!raw) return 0;
      var kept;
      try { kept = JSON.parse(raw); } catch (e) { clear(storeKey); return 0; }
      if (!kept || !kept.values) return 0;
      var all = fieldsIn(form, honeypot);
      for (var a = 0; a < all.length; a++) {
        var field = all[a];
        /* A value already on the page (a URL prefill, browser autofill) wins. */
        if (!storable(field) || field.value || !kept.values.hasOwnProperty(field.name)) continue;
        field.value = kept.values[field.name];
        if (field.value !== kept.values[field.name]) field.value = "";
      }
      return parseInt(kept.step, 10) || 0;
    }

    form.addEventListener("input", function (event) {
      if (isField(event.target, honeypot)) clearMark(event.target);
    });
    form.addEventListener("change", function (event) {
      if (!isField(event.target, honeypot)) return;
      clearMark(event.target);
      if (event.target === select) syncRows();
      save();
    });

    /* Enter in a text field would post the form from a screen that has no
       Submit button on it. It moves on to the next screen. */
    form.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" || current === lastScreen) return;
      var tag = (event.target.tagName || "").toLowerCase();
      var type = (event.target.getAttribute("type") || "").toLowerCase();
      if (tag !== "input" || type === "checkbox" || type === "radio") return;
      event.preventDefault();
      advance();
    });

    /* Submit is on the last screen. An earlier screen can only be incomplete
       if a restored tab landed past it, and the browser cannot point at a
       field it is not showing, so the visitor is taken back to it. */
    form.addEventListener("click", function (event) {
      var target = event.target;
      var button = target && target.closest ? target.closest('button[type="submit"], input[type="submit"]') : null;
      if (!button || current !== lastScreen) return;
      for (var s = 1; s < lastScreen; s++) {
        var bad = firstInvalid(s);
        if (bad) {
          event.preventDefault();
          go(s, "back");
          mark(bad);
          return;
        }
      }
    }, true);

    form.addEventListener("submit", function (event) {
      /* Registered last, so form-validation.js has already ruled. */
      if (!event.defaultPrevented) clear(storeKey);
    });

    /* ---- choose the opening screen ---- */
    var keptStep = restore();
    var open = 1;
    if (select.value) open = 2;
    if (keptStep > open) open = Math.min(keptStep, total);
    for (var s2 = 1; s2 < open; s2++) {
      if (firstInvalid(s2)) { open = s2; break; }
    }
    show(open);
  }

  function undo(form) {
    var j;
    form.removeAttribute("data-lc-step");
    var off = form.querySelectorAll("[data-lc-off]");
    for (j = 0; j < off.length; j++) off[j].removeAttribute("data-lc-off");
    var added = form.querySelectorAll(".lc-steps__head, .lc-opts, .lc-chip, .lc-steps__nav, .lc-steps__title, .lc-step-error");
    for (j = 0; j < added.length; j++) if (added[j].parentNode) added[j].parentNode.removeChild(added[j]);
    var hiddenSelects = form.querySelectorAll(".lc-steps__native");
    for (j = 0; j < hiddenSelects.length; j++) {
      hiddenSelects[j].classList.remove("lc-steps__native");
      hiddenSelects[j].removeAttribute("tabindex");
    }
  }

  function start() {
    if (started) return;
    started = true;
    var forms = document.querySelectorAll("form[data-lc-steps]");
    if (!forms.length) return;
    if (ONLY_WHEN) {
      /* A browser that cannot answer the question keeps the long page. */
      var fits = false;
      try { fits = !!(window.matchMedia && window.matchMedia(ONLY_WHEN).matches); } catch (e0) {}
      if (!fits) return;
    }
    var style = document.createElement("style");
    style.id = "lc-form-steps-css";
    style.textContent = CSS;
    document.head.appendChild(style);
    for (var i = 0; i < forms.length; i++) {
      try { setUp(forms[i]); } catch (e) {
        /* Never let the screens break a form: show it whole. */
        undo(forms[i]);
      }
    }
  }

  if (document.readyState === "complete") {
    start();
  } else {
    document.addEventListener("DOMContentLoaded", start);
    window.addEventListener("load", start);
  }
})();
