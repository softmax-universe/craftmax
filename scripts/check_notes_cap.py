#!/usr/bin/env python3
"""Shared dependency-free note check, extracted from repopt.yml / PR #338.

Use the repository/repopt doctor's ceil(chars/4) estimator, not word counts.
PR enforcement is strict; --warn-only is available for cron diagnostics only.
"""
import argparse
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
NOTE_NAMES = ("project", "worker", "judge", "session-gotchas")


def estimate_tokens(text):
    return max(1, (len(text) + 3) // 4) if text else 0


def check_notes(root, cap=None):
    if cap is None:
        manifest = (root / ".repopt/repo-loop.yaml").read_text(encoding="utf-8")
        match = re.search(r"max_tokens_per_file:\s*(\d+)", manifest)
        if match is None:
            raise ValueError("Missing notes.max_tokens_per_file")
        cap = int(match.group(1))
    errors = []
    for name in NOTE_NAMES:
        rel = f".repopt/notes/{name}.md"
        text = (root / rel).read_text(encoding="utf-8")
        tokens = estimate_tokens(text)
        if tokens > cap:
            errors.append(f"{rel}: {tokens} est. tokens exceeds cap {cap}")
        subjects = set()
        for subject in re.findall(r"^- \*\*([^*]+)\*\*", text, re.MULTILINE):
            key = " ".join(subject.casefold().split()).rstrip(":")
            if key in subjects:
                errors.append(f"{rel}: duplicate note subject `{subject}`; consolidate superseded entries")
            subjects.add(key)
    return errors


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--warn-only", action="store_true")
    args = parser.parse_args(argv)
    errors = check_notes(ROOT)
    for error in errors:
        print(f"{'WARNING' if args.warn_only else 'ERROR'}: {error}", file=sys.stderr)
    return int(bool(errors) and not args.warn_only)


if __name__ == "__main__":
    sys.exit(main())
