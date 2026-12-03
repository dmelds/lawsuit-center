#!/usr/bin/env python3
"""Turn the claimant intake forms into short screens and one consent box.

Why
---
lead-events.js has sent a form_step event per field since Nov 17, 2026. From
then to Dec 2, 19 US phone visitors touched an intake form and 2 sent it. Ten
of the other 17 left within the first one to three questions, 2 at the
description, 2 at State, 2 at the consent boxes and 1 after touching only the
email field. Over Oct 5 to Dec 2, phone visitors started a form twice as often
as desktop visitors (37 of 125 form-page visits against 32 of 209) and
finished less than half as often (8 of 37 against 16 of 32).

What the sweep does
-------------------
On every claimant intake form (a form named case-review or *-case-review,
class "form", outside /es/):

  * adds data-lc-steps="1" to the <form> tag and loads /form-steps.js (defer)
    right after /lead-attribution.js. That script shows the form as two or
    three short screens with the situation question as tap rows. It changes
    nothing in what the form posts. See the header of form-steps.js.

  * replaces the two consent boxes (legal-understanding and contact-consent)
    with ONE box named agree-and-consent, the name case-review and text-review
    already post and the Lead Desk already accepts, carrying BOX_TEXT, and
    puts TERMS_TEXT on a line under it (<p class="form-note consent-terms">).
    Any other box on the form (developing-law, no-images on the AI forms) is
    left alone.

On text-review only the consent wording changes: it is the short form sent to
callers by text and stays one screen.

Not touched: the Spanish form under /es/, educational-review (retainer
review, not a claim, with its own consent wording) and
lung-cancer-asbestos-review (a different build). They keep two boxes and
their current consent_version until someone decides otherwise.

HOLD keeps a form out until a date. depo-provera-case-review has a title and
description test held through Dec 18, 2026, so the sweep skips it before
Dec 19 and picks it up on the first run on or after that day. LABELS gives
that form shorter answer labels when it is picked up; the option VALUES, which
the Lead Desk's routing rules match on, never change.

The description stays required and State stays a typed field. Of the 7 phone
visitors in the form_step data who reached the description, 5 wrote it. The
2 who stopped at State were both on the talc form, the one form where State is
already a pick list, and all 5 who reached a typed State field filled it. To
make the description optional, set SUMMARY_OPTIONAL = True and run with
--apply.

This script does not set consent_version. Run add_attribution.py --apply
after it (the workflow does), which fingerprints the new wording.

Idempotent: a rerun on a swept tree reports zero pages changed.

Usage
-----
    python3 form_steps.py
    python3 form_steps.py --apply

Options
-------
    --path DIR     directory to scan (default .)
    --apply        write changes; without it the script only reports
    --today DATE   YYYY-MM-DD, the day HOLD is judged against (default: today, UTC)
"""

import argparse
import datetime
import io
import os
import re
import sys

BOX_NAME = "agree-and-consent"
BOX_TEXT = ("I agree that Lawsuit Center and participating law firms may call, text, or email me about "
            "my request, including autodialed or prerecorded calls. This does not make me a client of "
            "David Meldofsky or any law firm.")
TERMS_TEXT = "Consent is not a condition of any service. Message and data rates may apply. Reply STOP to opt out."
TERMS_CLASS = "form-note consent-terms"

# The wording each form carries before the sweep. A form whose wording is
# neither one of these nor the new wording is reported as a problem and left
# alone, which is how a form with consent text nobody reviewed gets caught.
OLD_LEGAL = "I understand that submitting this form does not make me a client of David Meldofsky or of any law firm."
OLD_CONTACT = ("I consent to being contacted by Lawsuit Center and participating law firms by phone, including "
               "autodialed calls and prerecorded voice messages, email, or text message about my case review "
               "request. Consent is not a condition of any service. Message and data rates may apply. Reply STOP "
               "to opt out.")
OLD_COMBINED = ("I understand that submitting this request does not make me a client of David Meldofsky or of "
                "any law firm. " + OLD_CONTACT)

SUMMARY_OPTIONAL = False
OPTIONAL_SUFFIX = " (optional)"

# page -> first day (UTC) the sweep may touch it.
HOLD = {
    "depo-provera-case-review.html": "2026-12-19",
}

# page -> {option value: shorter label}. Applied when the page is swept.
LABELS = {
    "depo-provera-case-review.html": {
        "Long-Term Depo-Provera + Meningioma": "Depo-Provera 1+ year, meningioma",
        "Depo-SubQ Provera + Meningioma": "Depo-SubQ Provera 104, meningioma",
        "Generic MPA + Meningioma": "Generic shot (MPA), meningioma",
        "Multiple Meningiomas": "More than one meningioma",
        "Meningioma Surgery": "Surgery for a meningioma",
        "Meningioma Radiation or Monitoring": "Radiation or regular scans",
        "Symptoms Without Diagnosis": "Symptoms, no diagnosis yet",
        "Short-Term Depo-Provera Use": "Under 1 year of use, meningioma",
        "Loved One Affected": "A family member was diagnosed",
        "Not Sure": "Not sure yet",
    },
}

# Forms that get the one consent box but stay one screen.
CONSENT_ONLY = {"text-review"}

SCRIPT_TAG = '<script src="/form-steps.js" defer></script>'
SCRIPT_GUARD = 'src="/form-steps.js"'
SCRIPT_ANCHOR = re.compile(r'^([ \t]*)<script src="/lead-attribution\.js" defer></script>[ \t]*\n', re.M)

FORM = re.compile(r'(<form\b[^>]*>)(.*?)(</form>)', re.S | re.I)
NAME_ATTR = re.compile(r'\bname="([^"]+)"')
CLASS_FORM = re.compile(r'\bclass="form"')
WS = re.compile(r'\s+')
TAG = re.compile(r'<[^>]+>')


def label_block(field):
    """A whole checkbox label for one field name, with the line it starts on."""
    return re.compile(
        r'(?P<indent>[ \t]*)<label\b[^>]*>\s*'
        r'(?P<input><input\b[^>]*\bname="%s"[^>]*>)\s*'
        r'<span\b[^>]*>(?P<text>.*?)</span>\s*</label>[ \t]*\n' % re.escape(field),
        re.S)


LEGAL = label_block("legal-understanding")
CONTACT = label_block("contact-consent")
COMBINED = label_block(BOX_NAME)
TERMS = re.compile(r'<p\b[^>]*class="[^"]*\bconsent-terms\b[^"]*"[^>]*>(.*?)</p>', re.S)
SUMMARY = re.compile(r'<textarea\b[^>]*\bname="summary"[^>]*>')
SUMMARY_LABEL = re.compile(r'(<label\b[^>]*\bfor="summary"[^>]*>)([^<]*)(</label>)')


def text_of(fragment):
    return WS.sub(" ", TAG.sub(" ", fragment)).strip()


def new_box(indent):
    pad = indent + "  "
    return (
        '%s<label class="checkbox-row">\n'
        '%s<input type="checkbox" name="%s" value="yes" required />\n'
        '%s<span>\n'
        '%s  %s\n'
        '%s</span>\n'
        '%s</label>\n'
        '%s<p class="%s">%s</p>\n'
    ) % (indent, pad, BOX_NAME, pad, pad, BOX_TEXT, pad, indent, indent, TERMS_CLASS, TERMS_TEXT)


def consent(body):
    """Return (new_body, note, problem) for one form body."""
    combined = COMBINED.search(body)
    legal = LEGAL.search(body)
    contact = CONTACT.search(body)
    terms = TERMS.search(body)

    if combined and not legal and not contact:
        have = text_of(combined.group("text"))
        if have == BOX_TEXT and terms and text_of(terms.group(1)) == TERMS_TEXT:
            return body, None, None
        if have == BOX_TEXT:
            return body, None, "one consent box with the new wording but no consent-terms line under it"
        if have != OLD_COMBINED:
            return body, None, "one consent box whose wording is not the wording this sweep replaces"
        return (body[:combined.start()] + new_box(combined.group("indent")) + body[combined.end():],
                "one consent box reworded", None)

    if legal and contact and not combined:
        if text_of(legal.group("text")) != OLD_LEGAL:
            return body, None, "legal-understanding wording is not the wording this sweep replaces"
        if text_of(contact.group("text")) != OLD_CONTACT:
            return body, None, "contact-consent wording is not the wording this sweep replaces"
        if legal.start() > contact.start():
            return body, None, "consent boxes are not in the expected order"
        # Drop the first box, put the one box where the second was. Any box
        # between the two (developing-law, no-images) stays where it is.
        before = body[:legal.start()]
        between = body[legal.end():contact.start()]
        # The dropped box has a blank line on each side; do not leave two.
        if re.search(r'\n[ \t]*\n\Z', before):
            between = re.sub(r'\A[ \t]*\n', "", between, count=1)
        out = before + between + new_box(contact.group("indent")) + body[contact.end():]
        return out, "two consent boxes made one", None

    return body, None, "consent boxes not found in a form this sweep knows"


def summary(body):
    if not SUMMARY_OPTIONAL:
        return body, None
    tag = SUMMARY.search(body)
    if not tag or not re.search(r'\brequired\b', tag.group(0)):
        return body, None
    new_tag = re.sub(r'\s+required\b(="[^"]*")?', "", tag.group(0))
    out = body[:tag.start()] + new_tag + body[tag.end():]

    def relabel(m):
        text = m.group(2)
        return m.group(1) + (text if text.rstrip().endswith(OPTIONAL_SUFFIX.strip()) else text.rstrip() + OPTIONAL_SUFFIX) + m.group(3)

    out = SUMMARY_LABEL.sub(relabel, out, count=1)
    return out, "description made optional"


def relabel_options(body, labels):
    changed = 0
    missing = []
    for value, label in labels.items():
        pat = re.compile(r'(<option\b[^>]*\bvalue="%s"[^>]*>)([^<]*)(</option>)' % re.escape(value))
        m = pat.search(body)
        if not m:
            missing.append(value)
            continue
        if m.group(2).strip() != label:
            body = body[:m.start()] + m.group(1) + label + m.group(3) + body[m.end():]
            changed += 1
    return body, changed, missing


def held(rel, today):
    until = HOLD.get(rel)
    return bool(until) and today < until


def sweep(rel, html, today):
    """Return (new_html, notes, problems, held_flag). notes is None when the page has no form in scope."""
    notes, problems = [], []
    in_scope = [False]
    steps_here = [False]

    def one(m):
        open_tag, body, close_tag = m.group(1), m.group(2), m.group(3)
        name = NAME_ATTR.search(open_tag)
        name = name.group(1) if name else ""
        stepped = (name == "case-review" or name.endswith("-case-review")) and bool(CLASS_FORM.search(open_tag))
        if not stepped and name not in CONSENT_ONLY:
            return m.group(0)
        in_scope[0] = True

        new_body, note, problem = consent(body)
        if problem:
            problems.append("%s: %s" % (name, problem))
            return m.group(0)
        if note:
            notes.append(note)

        if stepped:
            steps_here[0] = True
            if 'data-lc-steps="1"' not in open_tag:
                open_tag = CLASS_FORM.sub('class="form"\n    data-lc-steps="1"', open_tag, count=1)
                notes.append("screens switched on")
            new_body, note = summary(new_body)
            if note:
                notes.append(note)
            if rel in LABELS:
                new_body, changed, missing = relabel_options(new_body, LABELS[rel])
                if missing:
                    problems.append("%s: no option with value %s" % (name, ", ".join(missing)))
                    return m.group(0)
                if changed:
                    notes.append("%d answer labels shortened" % changed)
        return open_tag + new_body + close_tag

    if held(rel, today):
        probe = [False]

        def look(m):
            name = NAME_ATTR.search(m.group(1))
            name = name.group(1) if name else ""
            if name == "case-review" or name.endswith("-case-review") or name in CONSENT_ONLY:
                probe[0] = True
            return m.group(0)

        FORM.sub(look, html)
        return html, (None if not probe[0] else []), [], True

    out = FORM.sub(one, html)
    if not in_scope[0]:
        return html, None, [], False
    if problems:
        return html, [], problems, False

    if steps_here[0] and SCRIPT_GUARD not in out:
        anchor = SCRIPT_ANCHOR.search(out)
        if not anchor:
            return html, [], ["page does not load /lead-attribution.js, so there is nowhere to put the form-steps.js tag"], False
        out = out[:anchor.end()] + anchor.group(1) + SCRIPT_TAG + "\n" + out[anchor.end():]
        notes.append("form-steps.js loaded")
    return out, notes, [], False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--path", default=".")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--today", default=datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"))
    args = ap.parse_args()

    changed, current, held_pages, problem_pages = [], [], [], []
    for name in sorted(os.listdir(args.path)):
        if not name.endswith(".html"):
            continue
        path = os.path.join(args.path, name)
        html = io.open(path, encoding="utf-8").read()
        out, notes, problems, is_held = sweep(name, html, args.today)
        if notes is None:
            continue
        if is_held:
            held_pages.append((name, HOLD[name]))
        elif problems:
            problem_pages.append((name, problems))
        elif out != html:
            changed.append((name, notes))
            if args.apply:
                io.open(path, "w", encoding="utf-8").write(out)
        else:
            current.append(name)

    mode = "APPLIED" if args.apply else "DRY RUN (no files written)"
    verb = "changed" if args.apply else "would change"
    print("form steps sweep - %s, judged as of %s" % (mode, args.today))
    print("  %d pages %s" % (len(changed), verb))
    print("  %d pages already current" % len(current))
    print("  %d pages held" % len(held_pages))
    print("  %d pages with problems" % len(problem_pages))
    for name, notes in changed:
        print("  + %s: %s" % (name, "; ".join(notes)))
    for name, until in held_pages:
        print("  ~ %s: held until %s" % (name, until))
    for name, problems in problem_pages:
        for p in problems:
            print("  ! %s: %s" % (name, p))
    return 1 if problem_pages else 0


if __name__ == "__main__":
    sys.exit(main())
