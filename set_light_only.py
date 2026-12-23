#!/usr/bin/env python3
"""Keep light mode light in Safari.

Safari 27.3 (December 14, 2026) added Adaptive Dark Mode. When a reader turns it
on and their device is in dark mode, Safari repaints light pages dark. A reader
who tapped our light toggle got a dark page and a black logo they could not read.

Apple's opt-out is "color-scheme: only light" (Safari 27.3 release notes). This
sweep changes one line in the light half of each page's LC theme block:

    color-scheme: light;   ->   color-scheme: only light;

The dark half of the block (color-scheme: dark) is untouched, so the site's own
dark mode works as before. Lawsuit Informer carries the same rule in style.css.
Center needs a sweep because most of its pages do not load a shared stylesheet.

Dry run by default; --apply writes. Idempotent: a page that already says
"only light" is left alone, so a rerun reports zero files patched. A page whose
theme block differs from the expected text is reported and makes the run exit 1.
"""
import argparse
import io
import re
from pathlib import Path

BLOCK = re.compile(r'<style id="lc-theme">.*?</style>', re.S)
LIGHT = re.compile(r'(:root\[data-theme="light"\]\s*\{[^{}]*?\bcolor-scheme:\s*)(only light|light)(\s*;)')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--path", default=".")
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    patched, present, problems = [], [], []
    for path in sorted(Path(args.path).rglob("*.html")):
        if ".git" in path.parts or "node_modules" in path.parts:
            continue
        # newline="" keeps each file's own line endings
        with io.open(path, encoding="utf-8", newline="") as fh:
            html = fh.read()
        if 'id="lc-theme"' not in html:
            continue
        blocks = BLOCK.findall(html)
        hits = LIGHT.findall(blocks[0]) if len(blocks) == 1 else []
        if len(hits) != 1:
            problems.append(str(path))
            continue
        if hits[0][1] == "only light":
            present.append(str(path))
            continue
        block = LIGHT.sub(r"\1only light\3", blocks[0])
        patched.append(str(path))
        if args.apply:
            with io.open(path, "w", encoding="utf-8", newline="") as fh:
                fh.write(html.replace(blocks[0], block, 1))

    mode = "APPLIED" if args.apply else "DRY RUN (no files written)"
    print(f"light-only sweep - {mode}")
    print(f"  {len(patched)} files patched, {len(present)} already set")
    print(f"  {len(problems)} files could not be patched")
    for p in problems:
        print(f"    {p}  [SKIPPED - theme block differs from the expected text]")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
