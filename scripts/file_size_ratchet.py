#!/usr/bin/env python3
"""Check physical source LOC without dependencies or rewriting the allowlist."""
import argparse
import json
import os
from pathlib import Path, PurePosixPath
import subprocess
import sys

ALLOWLIST = ".repopt/file-size-allowlist.json"
SOURCE_SUFFIXES = {
    ".js", ".mjs", ".cjs", ".jsx", ".ts", ".mts", ".cts", ".tsx",
    ".java", ".kt", ".kts", ".py", ".sh", ".bash", ".rs", ".c", ".h",
    ".cpp", ".hpp", ".go", ".swift", ".gradle", ".html", ".css", ".scss",
}
# Path-based exclusions, not self-declared comments that can hide handwritten code.
EXCLUDED_DIRS = {
    "generated", "vendor", "vendored", "node_modules", "build", "dist", "target",
    "__snapshots__",
}


def source_limit(name):
    p = PurePosixPath(name)
    is_source = (p.suffix in SOURCE_SUFFIXES or p.name == "Dockerfile"
                 or p.name.endswith(".Dockerfile")
                 or (not p.suffix and "bin" in p.parts[:-1]))
    if (not is_source or EXCLUDED_DIRS.intersection(p.parts[:-1])
            or ".generated." in p.name or ".snap." in p.name
            or p.name.endswith(".lock")):
        return None
    # Conservative scope: all minds source modules, including tests/host glue.
    return 500 if p.parts[0] == "minds" else 1000


def loc(data):
    # Physical lines, including blanks/comments and an unterminated final line.
    return data.count(b"\n") + int(bool(data) and not data.endswith(b"\n"))


def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args], stderr=subprocess.PIPE)


def parse_allowlist(data):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError(f"duplicate allowlist path: {key}")
            result[key] = value
        return result
    entries = json.loads(data, object_pairs_hook=unique)
    if not isinstance(entries, dict):
        raise ValueError("allowlist must be a path -> physical LOC object")
    if list(entries) != sorted(entries):
        raise ValueError("allowlist paths must be sorted lexicographically")
    for name, ceiling in entries.items():
        p = PurePosixPath(name)
        limit = source_limit(name)
        if (p.is_absolute() or ".." in p.parts or str(p) != name or limit is None
                or type(ceiling) is not int or ceiling <= limit):
            raise ValueError(f"invalid oversized source allowance: {name}: {ceiling}")
    return entries


def check(root, base_ref):
    # Resolve separately so missing history never masquerades as bootstrap.
    base = git(root, "rev-parse", "--verify", f"{base_ref}^{{commit}}").decode().strip()
    base_paths = set(os.fsdecode(p) for p in git(root, "ls-tree", "-r", "--name-only", "-z", base).split(b"\0") if p)
    bootstrap = ALLOWLIST not in base_paths
    old = {} if bootstrap else parse_allowlist(git(root, "show", f"{base}:{ALLOWLIST}"))
    allowances = parse_allowlist((root / ALLOWLIST).read_bytes())
    errors = []
    # An initial adoption can grandfather only already-oversized base files.
    # Afterwards additions are forbidden, even for files oversized on the base.
    for name, ceiling in allowances.items():
        if name not in base_paths or (not bootstrap and name not in old):
            errors.append(f"{name}: new allowlist exemption forbidden")
            continue
        base_count = loc(git(root, "show", f"{base}:{name}"))
        maximum = base_count if bootstrap else min(base_count, old[name])
        limit = source_limit(name)
        assert limit is not None  # validated allowlist source path
        if base_count <= limit or ceiling > maximum:
            errors.append(f"{name}: allowance {ceiling} grows base ceiling {maximum}")

    paths = set(os.fsdecode(p) for p in git(root, "ls-files", "--cached", "--others", "--exclude-standard", "-z").split(b"\0") if p)
    counts = {}
    for name in sorted(paths):
        limit = source_limit(name)
        path = root / name
        if limit is None:
            continue
        if path.is_symlink():
            errors.append(f"{name}: source symlinks cannot bypass LOC accounting")
            continue
        if not path.exists():  # unstaged deletion; stale allowances still fail below
            continue
        count = counts[name] = loc(path.read_bytes())
        ceiling = allowances.get(name, limit)
        if count > ceiling:
            errors.append(f"{name}: {count} LOC > {ceiling}; decompose by responsibility")
    for name, ceiling in allowances.items():
        count = counts.get(name)
        if count is None or count <= source_limit(name):
            errors.append(f"{name}: remove obsolete allowance")
        elif count < ceiling:
            errors.append(f"{name}: lower allowance {ceiling} to {count} (shrink-only)")
    return base, len(counts), errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-ref", default=os.environ.get("CRAFTMAX_GATE_BASE", "origin/main"))
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    try:
        base, count, errors = check(root, args.base_ref)
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        print(f"file-size ratchet ERROR: {exc}", file=sys.stderr)
        return 1
    if errors:
        print("file-size ratchet FAIL:\n" + "\n".join(errors), file=sys.stderr)
        return 1
    print(f"file-size ratchet PASS sources={count} base={base}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
