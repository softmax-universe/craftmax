#!/usr/bin/env python3
"""Verify bidirectional sync between docs/behavior/*.md contracts and test witnesses."""

from __future__ import annotations

from collections import defaultdict
from pathlib import Path
import re
import sys

REPO_ROOT = Path(__file__).resolve().parents[1]
CONTRACT_DIR = REPO_ROOT / "docs" / "behavior"
TEST_DIRS = ("driver/test", "sdk/js/test", "scripts", "connector", "minds", "adapter", "coglets", "ops", "evals", "examples")
TEST_EXTS = frozenset({".mjs", ".js", ".ts", ".py", ".rs", ".java"})
SKIP_DIRS = frozenset({".git", "node_modules", "target", ".venv", "__pycache__", "build", "dist", ".build", ".source"})

BEHAVIOR_ID = r"[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+"
ROW_RE = re.compile(r"^- \*\*(" + BEHAVIOR_ID + r")\*\*(.*)$")
DECLARED_GAP_RE = re.compile(r"\(witness:\s*none\b[^)]*\)")
WITNESS_RE = re.compile(r"^\s*(?:#|//)\s*behavior:\s*(" + BEHAVIOR_ID + r")\b", re.MULTILINE)


def _bullets(text: str) -> list[str]:
    bullets: list[str] = []
    for line in text.splitlines():
        if line.startswith("- "):
            bullets.append(line)
        elif bullets and line.startswith("  ") and line.strip():
            bullets[-1] += " " + line.strip()
        else:
            bullets.append("")
    return [b for b in bullets if b]


def main() -> int:
    declared: dict[str, list[tuple[str, bool]]] = defaultdict(list)
    if CONTRACT_DIR.is_dir():
        for path in sorted(CONTRACT_DIR.glob("*.md")):
            if path.name.lower() == "readme.md":
                continue
            for bullet in _bullets(path.read_text(encoding="utf-8")):
                match = ROW_RE.match(bullet)
                if match:
                    declared[match.group(1)].append((path.name, bool(DECLARED_GAP_RE.search(match.group(2)))))

    witnesses: dict[str, list[str]] = defaultdict(list)
    for rel_dir in TEST_DIRS:
        base = REPO_ROOT / rel_dir
        if not base.is_dir():
            continue
        for path in sorted(base.rglob("*")):
            if not path.is_file() or path.suffix not in TEST_EXTS:
                continue
            if any(part in SKIP_DIRS for part in path.relative_to(REPO_ROOT).parts):
                continue
            text = path.read_text(encoding="utf-8", errors="ignore")
            rel = path.relative_to(REPO_ROOT).as_posix()
            for match in WITNESS_RE.finditer(text):
                witnesses[match.group(1)].append(rel)

    errors: list[str] = []
    duplicates = sorted(bid for bid, places in declared.items() if len(places) > 1)
    missing = sorted(bid for bid, places in declared.items() if not any(g for _, g in places) and bid not in witnesses)
    stale_gaps = sorted(bid for bid, places in declared.items() if any(g for _, g in places) and bid in witnesses)
    orphans = sorted(bid for bid in witnesses if bid not in declared)

    if not declared:
        errors.append("no behavior contracts found in docs/behavior/*.md")
    if duplicates:
        errors.append(f"duplicate declarations: {', '.join(duplicates)}")
    if missing:
        errors.append(f"missing witnesses: {', '.join(missing)}")
    if stale_gaps:
        errors.append(f"stale (witness: none) gaps: {', '.join(stale_gaps)}")
    if orphans:
        errors.append(f"orphan witness markers: {', '.join(orphans)}")

    if errors:
        for err in errors:
            print(f"ERROR: behavior-contracts: {err}", file=sys.stderr)
        return 1

    print(f"behavior-contracts OK: {len(declared)} declared, {len(witnesses)} witnessed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
