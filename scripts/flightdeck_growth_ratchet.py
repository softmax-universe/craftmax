#!/usr/bin/env python3
"""Reject growth in top-level Flightdeck .mjs modules (stdlib + Git only)."""
import argparse
import os
from pathlib import Path, PurePosixPath
import subprocess
import sys

DECK = "examples/flightdeck"


def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args], stderr=subprocess.PIPE)


def is_module(name):
    path = PurePosixPath(name)
    return str(path.parent) == DECK and path.suffix == ".mjs"


def check(root, base_ref):
    # Missing history must not turn into a zero/assumed baseline.
    base = git(root, "rev-parse", "--verify", f"{base_ref}^{{commit}}").decode().strip()
    old = {os.fsdecode(p) for p in git(root, "ls-tree", "-r", "--name-only", "-z", base, "--", DECK).split(b"\0")
           if p and is_module(os.fsdecode(p))}
    deck = root / DECK
    if not deck.is_dir() or deck.is_symlink():
        raise ValueError(f"{DECK} must be a real directory")
    # Include staged, unstaged and untracked files, even ignored modules. This
    # deliberately counts only direct children, not tests/vendor/KB subtrees.
    current = {f"{DECK}/{p.name}" for p in deck.iterdir() if p.suffix == ".mjs"}
    errors = []
    for name in sorted(current):
        path = root / name
        if path.is_symlink() or not path.is_file():
            errors.append(f"{name}: module must be a regular file")
    if len(current) > len(old):
        errors.append(f"Flightdeck .mjs count grew {len(old)} -> {len(current)}; "
                      "implement generic runtime in Softmax-Universe/coglet, not Flightdeck. "
                      f"Added: {', '.join(sorted(current - old))}")
    return base, len(old), len(current), errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-ref", default=os.environ.get("CRAFTMAX_GATE_BASE", "origin/main"))
    args = parser.parse_args()
    try:
        base, before, after, errors = check(Path(__file__).resolve().parents[1], args.base_ref)
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        print(f"flightdeck growth ratchet ERROR: {exc}", file=sys.stderr)
        return 1
    if errors:
        print("flightdeck growth ratchet FAIL:\n" + "\n".join(errors), file=sys.stderr)
        return 1
    print(f"flightdeck growth ratchet PASS modules={after} ceiling={before} base={base}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
