#!/usr/bin/env python3
"""Fail if .repopt/notes/*.md cite a repo-rooted file path that no longer exists."""
import pathlib, re, sys
tops = {p.name for p in pathlib.Path(".").iterdir() if p.is_dir() and not p.name.startswith(".")} | {".github"}
pat = re.compile(r"`((?:%s)/[\w./-]+\.(?:md|mjs|js|py|java|yml|json))(?:#[^`]*)?`" % "|".join(sorted(tops)))
bad = sorted({f"{n.name}: {r}" for n in pathlib.Path(".repopt/notes").glob("*.md")
              for r in pat.findall(n.read_text(encoding="utf-8")) if not pathlib.Path(r).exists()})
sys.exit("Dead note refs:\n" + "\n".join(bad) if bad else 0)
