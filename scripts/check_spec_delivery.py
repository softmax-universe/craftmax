#!/usr/bin/env python3
"""Check spec status/location and local Markdown links to specs (stdlib only).

This is structural hygiene, not an acceptance judge: it cannot prove delivery.
"""
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
FRONTMATTER = re.compile(r"\A---\r?\n(.*?)\r?\n---(?:\r?\n|$)", re.S)
STATUS = re.compile(r"^status:\s*([^\r\n#]+)", re.M)
# Repository Markdown uses inline links and reference definitions. Only their
# destinations are read; prose, acceptance claims and source hashes are not.
LINK = re.compile(r"\]\(<?([^\s)>]+)>?(?:\s+[^)]*)?\)|^\s*\[[^]\n]+\]:\s*<?([^\s>]+)>?", re.M)


def check(root=ROOT):
    root = root.resolve()
    specs = root / "docs/specs"
    errors, names = [], {}
    for folder in ("proposed", "active", "implemented"):
        for path in sorted((specs / folder).glob("*.md")):
            if path.name == "README.md":
                continue
            rel = path.relative_to(root).as_posix()
            names.setdefault(path.name, []).append(rel)
            fm = FRONTMATTER.match(path.read_text(encoding="utf-8"))
            statuses = STATUS.findall(fm[1]) if fm else []
            # Legacy active/proposed records without status are outside this
            # completion guard; do not turn it into an unrelated spec sweep.
            if not statuses and folder != "implemented":
                continue
            if len(statuses) != 1:
                errors.append(f"{rel}: expected one frontmatter status")
                continue
            status = statuses[0].strip().strip("\"'")
            if (status == "shipped") != (folder == "implemented"):
                errors.append(f"{rel}: shipped specs belong only in implemented/; got {status!r}")
    for name, paths in sorted(names.items()):
        if len(paths) > 1:
            errors.append(f"{name}: duplicate spec locations: {', '.join(paths)}")
    # Match the docs-contract helpers' root argument for isolated fixture tests.
    documents = sorted(root.glob("*.md"))
    for folder in ("docs", ".repopt"):
        documents.extend(sorted((root / folder).rglob("*.md")))
    for path in documents:
        text = path.read_text(encoding="utf-8")
        for match in LINK.finditer(text):
            url = urlsplit(match[1] or match[2])
            if url.scheme or url.netloc or not url.path:
                continue
            target = unquote(url.path)
            dest = (root / target.lstrip("/") if target.startswith("/")
                    else path.parent / target).resolve()
            if specs in dest.parents and not dest.exists():
                line = text.count("\n", 0, match.start()) + 1
                errors.append(f"{path.relative_to(root).as_posix()}:{line}: missing spec link {target}")
    return errors


if __name__ == "__main__":
    errors = check()
    for error in errors:
        print(error, file=sys.stderr)
    sys.exit(1 if errors else 0)
