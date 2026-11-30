/* Lawsuit Center. Copyright (c) 2026 David Meldofsky. All rights reserved.
   No license is granted to copy, modify or redistribute this code.

   Send-the-form prompt on the thank-you pages. share_prompt v1.

   A reader who has just sent an intake form sees one line under "What may happen next":
   "Know someone else in the same situation?" and a button, "Send them this form". On a
   phone the button opens the phone's own share menu. On a computer it copies the link and
   says so. Nothing is offered in return for sending it.

   WHICH FORM. The link is a clean copy of the form the reader just sent, never the address
   in their address bar. That address still carries the tags of the Lawsuit Informer button
   they arrived on, so a forwarded copy of it credits a friend's request to that button. The
   form is read from two places, in order:
     1. lc_lead in sessionStorage, the record lead-events.js wrote on submit (its "source"
        is the form page's path). This script is deferred, so it runs before
        DOMContentLoaded, which is when lead-events.js sends and clears that record.
     2. document.referrer, when it is a page on this site.
   The path must be an intake page: /case-review, /<name>-case-review or the same under
   /es/. Anything else leaves the prompt hidden: the contact form, the retainer review, the
   missed-call text form, and a thank-you page opened from a bookmark.

   The prompt also stays hidden while lc_wait says "long". afff-case-review.html sets that
   flag while few AFFF cases are being filed, and asking that reader to send the form on
   would bring in more requests no firm is taking. Removing the setter there brings the
   prompt back for AFFF with no change here.

   THE LINK.
     https://lawsuit.center/<form>?utm_source=share&utm_medium=referral
       &utm_campaign=reader_share&utm_content=thankyou_share&slot=thankyou_share
   lead-attribution.js reads those tags on the friend's visit, so a request that came from a
   forwarded link reaches the Lead Desk with utm_source "share". slot repeats utm_content
   for browsers that strip utm tags, the same way Informer's buttons do.

   A press of the button is GA4 event "share" with method "native" or "copy", content_type
   "intake_form", item_id the form's path, and slot.

   The words come from data- attributes on the block, so the English and Spanish pages share
   this file. The block ships hidden and this script shows it, so a reader without JavaScript
   never sees a button that does nothing. */
(function () {
  "use strict";

  var HOST = "https://lawsuit.center";
  var SLOT = "thankyou_share";
  var FORM = /^\/(es\/)?([a-z0-9-]+-)?case-review$/;

  function read(key) {
    try { return sessionStorage.getItem(key); } catch (e) { return null; }
  }
  function clean(path) {
    return String(path || "").split("#")[0].split("?")[0].replace(/\.html$/, "").replace(/\/+$/, "");
  }
  function bare(host) { return String(host || "").replace(/^www\./, ""); }

  /* Read both records now. Both are removed by handlers that run on DOMContentLoaded. */
  var path = "";
  try {
    var lead = JSON.parse(read("lc_lead") || "null");
    if (lead && lead.source) path = clean(lead.source);
  } catch (e) { path = ""; }
  if (!FORM.test(path)) {
    path = "";
    try {
      var ref = new URL(document.referrer);
      if (bare(ref.hostname) === bare(location.hostname)) path = clean(ref.pathname);
    } catch (e) { path = ""; }
  }
  if (!FORM.test(path)) return;

  try {
    var wait = JSON.parse(read("lc_wait") || "null");
    if (wait && wait.wait === "long" && typeof wait.at === "number" && Date.now() - wait.at < 3600000) return;
  } catch (e) { /* no flag */ }

  var url = HOST + path + "?utm_source=share&utm_medium=referral&utm_campaign=reader_share" +
            "&utm_content=" + SLOT + "&slot=" + SLOT;

  function boot() {
    var box = document.getElementById("share-prompt");
    var btn = document.getElementById("share-prompt-btn");
    var st = document.getElementById("share-prompt-status");
    if (!box || !btn || !st) return;

    var copied = box.getAttribute("data-copied") || "Link copied.";
    var byHandLead = box.getAttribute("data-by-hand") || "Copy this link:";
    var title = box.getAttribute("data-title") || document.title;
    var touch = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

    function say(text) { st.textContent = text; }
    function byHand() { say(byHandLead + " " + url); }
    function oldCopy() {
      var ok = false, ta = document.createElement("textarea");
      ta.value = url;
      ta.setAttribute("readonly", "");
      ta.setAttribute("aria-hidden", "true");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      btn.focus();
      return ok;
    }
    function copy() {
      function done() { say(copied); }
      function fallback() { if (oldCopy()) done(); else byHand(); }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try { navigator.clipboard.writeText(url).then(done, fallback); } catch (e) { fallback(); }
      } else {
        fallback();
      }
    }
    function ga(method) {
      if (typeof window.gtag !== "function") return;
      window.gtag("event", "share", {
        method: method, content_type: "intake_form", item_id: path.slice(1), slot: SLOT
      });
    }

    btn.addEventListener("click", function () {
      var native = touch && typeof navigator.share === "function";
      ga(native ? "native" : "copy");
      if (!native) { copy(); return; }
      try {
        navigator.share({ title: title, url: url }).catch(function (err) {
          /* Closing the share menu without sending is not an error. */
          if (!err || err.name !== "AbortError") copy();
        });
      } catch (e) { copy(); }
    });

    box.hidden = false;
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
