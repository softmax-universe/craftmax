#!/usr/bin/env python3
"""ADR-0035 source identity of every tracked file at the verified Coglet pin."""
import hashlib
import pathlib
import subprocess
import sys


def object_id(kind, content):
    return hashlib.sha256(f"{kind} {len(content)}\0".encode() + content).digest()


def source_tree(root, paths=None):
    directories = {"": []}
    if paths is None:
        paths = subprocess.check_output(["git", "-C", str(root), "ls-files", "-z"]).split(b"\0")
    for raw in filter(None, paths):
        path = "/code/" + raw.decode("utf-8")
        parent, name = path.rsplit("/", 1)
        content = (root / raw.decode("utf-8")).read_bytes()
        directories.setdefault(parent, []).append((name, False, object_id("blob", content)))
        while parent:
            directories.setdefault(parent, [])
            parent = parent.rsplit("/", 1)[0]
    while directories:
        path = max(directories)
        entries = directories.pop(path)
        entries.sort(key=lambda e: e[0].encode() + (b"/" if e[1] else b""))
        body = b"".join((b"40000 " if tree else b"100644 ") + name.encode() + b"\0" + oid for name, tree, oid in entries)
        oid = object_id("tree", body)
        if not path:
            return oid.hex()
        parent, name = path.rsplit("/", 1)
        directories[parent].append((name, True, oid))


if __name__ == "__main__":
    explicit = [p.encode() for p in sys.argv[2:]] or None
    print(source_tree(pathlib.Path(sys.argv[1]), explicit))
