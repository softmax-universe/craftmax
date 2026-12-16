"""Explicit development-only Cargo overrides; never reset or clean a worktree."""
import json
import pathlib
import sys
import tomllib

root = pathlib.Path(sys.argv[1]).resolve()
print('[patch."https://github.com/softmax-universe/coglet"]')
for manifest in sorted(root.glob("**/Cargo.toml")):
    if any(part in {"target", ".git"} for part in manifest.relative_to(root).parts):
        continue
    package = tomllib.loads(manifest.read_text()).get("package", {})
    if "name" in package:
        print(f'{json.dumps(package["name"])} = {{ path = {json.dumps(str(manifest.parent))} }}')
