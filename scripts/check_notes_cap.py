#!/usr/bin/env python3
"""Fail if a .repopt note exceeds the token cap (ceil(chars/4), as CI) or repeats a bold subject."""
import pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
cap = int(re.search(r"max_tokens_per_file:\s*(\d+)", (ROOT / ".repopt/repo-loop.yaml").read_text()).group(1))
errors = []
for name in ("project", "worker", "judge"):
    rel = f".repopt/notes/{name}.md"
    txt = (ROOT / rel).read_text(encoding="utf-8")
    tok = (len(txt) + 3) // 4
    if tok > cap:
        errors.append(f"{rel}: {tok} est. tokens exceeds cap {cap}")
    subjects = set()
    for s in re.findall(r"^- \*\*([^*]+)\*\*", txt, re.MULTILINE):
        key = " ".join(s.casefold().split()).rstrip(":")
        if key in subjects:
            errors.append(f"{rel}: duplicate note subject `{s}`; consolidate superseded entries")
        subjects.add(key)
sys.exit("\n".join(errors) if errors else 0)
