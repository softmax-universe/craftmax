#!/usr/bin/env python3
"""Static guard: Mac capacity is discovered fresh, never hardcoded (stdlib only)."""
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
INVARIANT = "Authorized Mini One Placement, Fresh Mac Health"
HOST = re.compile(r"(?i)\b(?:daveey-)?mini-?0\b")
EXCLUSION = re.compile(r"(?i)exclu|unavailable|restor|retired|obsolete|down for now|superseded|candidate|discover|hardcod|status=online|capabilities include")
SCAN = ["OPTIMIZE.md", "AGENTS.md", "docs/specs/active", "docs/runbooks", ".repopt/notes", ".github/workflows", "scripts", "examples/macos-ptt", "ops"]
SKIP = {"scripts/check_mac_capacity_contract.py", "scripts/test_check_mac_capacity_contract.py"}
SUFFIXES = {".md", ".yml", ".yaml", ".sh", ".py", ".mjs", ".json", ".swift", ".txt"}


def files(root):
    for entry in SCAN:
        p = root / entry
        if p.is_file():
            yield p
        elif p.is_dir():
            for f in sorted(p.rglob("*")):
                if f.is_file() and f.suffix in SUFFIXES:
                    yield f


def check(root=ROOT):
    errors = []
    opt = root / "OPTIMIZE.md"
    if not opt.is_file() or INVARIANT not in opt.read_text(encoding="utf-8"):
        errors.append(f"OPTIMIZE.md: missing invariant `{INVARIANT}`")
    # Keep the explicit owner ruling in all three canonical contract surfaces.
    for rel in ("OPTIMIZE.md", "docs/specs/active/2026-12-14-mac-capacity-discovery.md",
                "docs/runbooks/craftmax-app-mini-one.md"):
        p = root / rel
        text = p.read_text(encoding="utf-8") if p.is_file() else ""
        for required in ("daveey-mini-1", "host-choice reconfirmation", "t_651a0891f3504052",
                         "PR #509", "TCC", "Linux"):
            if required not in text:
                errors.append(f"{rel}: missing Mini One contract term `{required}`")
    for f in files(root):
        rel = f.relative_to(root).as_posix()
        if rel in SKIP:
            continue
        for n, line in enumerate(f.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            if HOST.search(line) and not EXCLUSION.search(line):
                errors.append(f"{rel}:{n}: names mini-0 as a hardcoded target (use fresh capability discovery)")
    return errors


if __name__ == "__main__":
    errs = check()
    for e in errs:
        print(e, file=sys.stderr)
    sys.exit(1 if errs else 0)
