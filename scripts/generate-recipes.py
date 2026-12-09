#!/usr/bin/env python3
"""Generate the offline vanilla recipe snapshot from a pinned mcmeta checkout.

Usage: python3 scripts/generate-recipes.py /path/to/mcmeta
The input is Mojang-generated vanilla data, not executable third-party code.
"""
import json
from pathlib import Path
import subprocess
import sys

PIN = '89c7054bcae0bcb1640d7c4a1462c69995f83b34'
VERSION = '1.21.8'
root = Path(sys.argv[1]).resolve()
assert subprocess.check_output(['git', '-C', str(root), 'rev-parse', 'HEAD'], text=True).strip() == PIN
assert not subprocess.check_output(['git', '-C', str(root), 'status', '--porcelain'], text=True).strip(), 'input checkout must be clean'
assert json.loads((root / 'version.json').read_text())['id'] == VERSION
base = root / 'data/minecraft'
recipes = {f'minecraft:{p.stem}': json.loads(p.read_text()) for p in sorted((base / 'recipe').glob('*.json'))}
tags = {}


def resolve(name, path=()):
    assert name not in path, f'tag cycle: {path} -> {name}'
    if name in tags:
        return tags[name]
    assert name.startswith('minecraft:')
    data = json.loads((base / 'tags/item' / (name.split(':')[1] + '.json')).read_text())
    values = set()
    for value in data['values']:
        assert isinstance(value, str), value
        values.update(resolve(value[1:], (*path, name)) if value.startswith('#') else [value])
    tags[name] = sorted(values)
    return tags[name]


def walk(value):
    if isinstance(value, str) and value.startswith('#minecraft:'):
        resolve(value[1:])
    elif isinstance(value, dict):
        for child in value.values():
            walk(child)
    elif isinstance(value, list):
        for child in value:
            walk(child)


walk(recipes)
output = {'version': VERSION, 'source': f'https://github.com/misode/mcmeta/tree/{PIN}',
          'recipes': recipes, 'tags': dict(sorted(tags.items()))}
path = Path(__file__).resolve().parents[1] / 'connector/data/recipes-1.21.8.json'
path.parent.mkdir(parents=True, exist_ok=True)
path.write_text(json.dumps(output, sort_keys=True, separators=(',', ':')) + '\n')
print(f'{len(recipes)} recipes, {len(tags)} resolved item tags -> {path}')
