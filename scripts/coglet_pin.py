#!/usr/bin/env python3
"""Read and validate CraftMax's centralized Coglet dependency pin."""
import argparse
from pathlib import Path
import re
import subprocess
import tomllib

ROOT = Path(__file__).resolve().parents[1]
EXPECTED_REVISION = '7ee2761c94652744543405727af7e1c6558879d1'


def validate(root=ROOT):
    manifest = tomllib.loads((root / 'Cargo.toml').read_text())
    workspace = manifest['workspace']
    pin = workspace['metadata']['coglet']
    assert re.fullmatch(r'[0-9a-f]{40}', pin['revision']), 'full Coglet SHA required'
    assert pin['revision'] == EXPECTED_REVISION, f"unexpected Coglet revision: {pin['revision']}"
    for name, dep in workspace['dependencies'].items():
        if name.startswith('coglet-'):
            assert dep.get('git') == pin['repository'], name
            assert dep.get('rev') == pin['revision'], name
            assert 'path' not in dep and 'branch' not in dep, name
    for overrides in [*manifest.get('patch', {}).values(), manifest.get('replace', {})]:
        for name, dep in overrides.items():
            package = dep.get('package', name) if isinstance(dep, dict) else name
            assert not name.startswith('coglet-') and not package.startswith('coglet-'), f'Coglet override: {name}'
    tracked = subprocess.check_output(['git', '-C', str(root), 'ls-files', '*Cargo.toml'], text=True).splitlines()
    for path in tracked:
        if path == 'Cargo.toml':
            continue
        data = tomllib.loads((root / path).read_text())
        tables = [data, *data.get('target', {}).values()]
        for table in tables:
            for section in ('dependencies', 'dev-dependencies', 'build-dependencies'):
                for name, dep in table.get(section, {}).items():
                    package = dep.get('package', name) if isinstance(dep, dict) else name
                    if name.startswith('coglet-') or package.startswith('coglet-'):
                        assert str(Path(path).parent) in workspace['members'], path
                        assert isinstance(dep, dict) and dep.get('workspace') is True, f'{path}: {name} must inherit workspace pin'
                        assert name in workspace['dependencies'], f'{path}: {name} missing central dependency'
                        assert not {'path', 'git', 'rev', 'branch', 'version', 'package'} & dep.keys(), f'{path}: {name}'
    lock = root / 'Cargo.lock'
    if lock.exists():
        for package in tomllib.loads(lock.read_text())['package']:
            source = package.get('source', '')
            if package['name'].startswith('coglet-') or 'github.com/softmax-universe/coglet' in source:
                assert source == f"git+{pin['repository']}?rev={pin['revision']}#{pin['revision']}", source
    return pin['revision']


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="validate the manifest and lockfile pin (also the default)")
    parser.parse_args()
    print(validate())
