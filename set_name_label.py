#!/usr/bin/env python3
"""Set the Name field's label to "First and last name" on every form.

form-validation.js rejects a one-word name with "Please enter both a first
and last name." The label above the field read "Name", "Your Name" or
"Your name" on 34 of 35 forms, so the reader learned the rule only from the
error. In the form-step data for Nov 18 to 29, 2026, three of the eight
readers who reached the field typed one word and hit that error.

This sweep rewrites the label text and nothing else:

  * English pages:  <label for="name" class="field-label">First and last name</label>
  * /es/ pages:     <label for="name" class="field-label">Nombre y apellido</label>

The field's name, id and autocomplete stay "name", so Netlify, the Lead Desk
and lead-events.js read the same field as before. No consent wording is
touched, so the consent_version on each form does not change.

index.html carries hidden Netlify form stubs with a name input and no label.
Those are left alone. A visible name field with no label for="name" is
reported as a problem, which is how a form built with different markup gets
caught.

Idempotent: a page that already carries the label is left alone.

Usage
-----
    python3 set_name_label.py
    python3 set_name_label.py --apply

Options
-------
    --path DIR   directory to scan (default .)
    --apply      write changes; without it the script only reports
"""

import argparse
import os
import re
import sys

LABEL_EN = "First and last name"
LABEL_ES = "Nombre y apellido"

LABEL_RE = re.compile(r'(<label\b[^>]*\bfor="name"[^>]*>)([^<]*)(</label>)')
# A visible name field carries id="name". The hidden Netlify stubs on
# index.html have name="name" with no id, so they do not match.
VISIBLE_FIELD_RE = re.compile(r'<input\b[^>]*\bid="name"[^>]*>')


def wanted(rel):
    parts = rel.replace(os.sep, "/").split("/")
    return LABEL_ES if parts[0] == "es" else LABEL_EN


def sweep(rel, html):
    """Return (new_html, notes, problem). notes is None when the page has no name field."""
    labels = LABEL_RE.findall(html)
    fields = VISIBLE_FIELD_RE.findall(html)
    if not labels and not fields:
        return html, None, False
    if fields and not labels:
        return html, ['no label for="name" on a visible name field'], True
    if len(labels) > 1:
        return html, ['%d labels for="name", expected one' % len(labels)], True

    target = wanted(rel)
    old = labels[0][1].strip()
    if old == target:
        return html, [], False
    new = LABEL_RE.sub(lambda m: m.group(1) + target + m.group(3), html, count=1)
    return new, ['"%s" -> "%s"' % (old, target)], False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--path", default=".")
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    changed, current, problems = [], [], []
    for root, dirs, files in os.walk(args.path):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d != "node_modules")
        for fn in sorted(files):
            if not fn.endswith(".html"):
                continue
            p = os.path.join(root, fn)
            rel = os.path.relpath(p, args.path)
            with open(p, encoding="utf-8", newline="") as fh:
                html = fh.read()
            new, notes, problem = sweep(rel, html)
            if notes is None:
                continue
            if problem:
                problems.append((rel, notes))
                continue
            if new == html:
                current.append(rel)
                continue
            changed.append((rel, notes))
            if args.apply:
                with open(p, "w", encoding="utf-8", newline="") as fh:
                    fh.write(new)

    verb = "changed" if args.apply else "would change"
    print(f"{len(changed):3d} pages {verb}")
    print(f"{len(current):3d} pages already current")
    print(f"{len(problems):3d} pages with problems")
    print()
    for rel, notes in changed:
        print(f"  {rel}: {', '.join(notes)}")
    if problems:
        print()
        for rel, notes in problems:
            print(f"  PROBLEM {rel}: {', '.join(notes)}")
        sys.exit(1)


if __name__ == "__main__":
    main()
