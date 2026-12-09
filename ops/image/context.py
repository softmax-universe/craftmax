"""Emit a bounded tracked-source Docker context, on classic AND BuildKit engines.

No working-tree state, ignored files, credentials, reference server or adapter.
"""
from pathlib import Path
import subprocess
import sys
import tarfile
import os
import io
import json
import hashlib

ROOT = Path(__file__).resolve().parents[2]
EXACT = {
    'ops/image/Dockerfile', 'ops/image/service.py', 'ops/image/test_service.py',
    'ops/image/version.json', 'ops/image/package.json', 'ops/image/package-lock.json',
    'driver/src/schema.mjs', 'driver/src/text-authority.mjs',
    'sdk/js/package.json', 'sdk/js/src/index.mjs', 'sdk/js/src/client.mjs',
    'sdk/js/src/agent-session.mjs', 'sdk/js/src/schema.mjs',
    'sdk/js/src/transport.mjs', 'sdk/js/src/trace.mjs', 'sdk/js/src/close-diagnostic.mjs',
    'minds/package.json', 'connector/test/endpoint.mjs',
    'minds/village-director/dialogue.js',
    'connector/runtime/requirements.txt', 'connector/runtime/upstream.json',
}
MIND_DIRS = {'core', 'instructions', 'limits', 'memory', 'menu', 'model-port',
             'programs', 'replies', 'reply-filter', 'villager'}


def allowed(name):
    parts = Path(name).parts
    if name in EXACT or name in {'ops/image/launch.py', 'ops/image/product-version.json'}:
        return True
    if parts[:3] == ('connector', 'runtime', 'product'):
        return len(parts) == 4 and name.endswith(('.py', '.mjs', '.json')) and not parts[-1].startswith('test_')
    if len(parts) == 2 and parts[0] == 'connector' and name.endswith('.mjs'):
        return True
    if len(parts) == 3 and parts[:2] == ('connector', 'runtime'):
        return name.endswith(('.py', '.mjs'))
    if parts[:3] in [('connector', 'runtime', 'vendor'), ('connector', 'runtime', 'upstream')]:
        return name.endswith(('.py', '.json', '.md', '.toml'))
    if parts[:3] == ('sdk', 'js', 'src') and len(parts) == 4:
        return name.endswith(('.mjs', '.d.ts', '.d.mts'))
    if parts[0] == 'spec':
        return name.endswith('.json')
    return len(parts) == 3 and parts[0] == 'minds' and parts[1] in MIND_DIRS and name.endswith(('.js', '.json'))


def main():
    names = subprocess.check_output(['git', '-C', str(ROOT), 'ls-files', '-z']).decode().split('\0')
    selected = sorted(name for name in names if name and allowed(name))
    if not EXACT <= set(selected):
        raise RuntimeError('stage the image sources before building')
    with tarfile.open(fileobj=sys.stdout.buffer, mode='w|gz', format=tarfile.GNU_FORMAT) as archive:
        for name in selected:
            path = ROOT / name
            if not path.is_file() or path.is_symlink() or path.resolve() != path:
                raise RuntimeError('only regular non-symlink build inputs allowed')
            archive.add(path, arcname=name, recursive=False)
        if os.environ.get('AIDE_SOURCE'):
            source = Path(os.environ['AIDE_SOURCE']).resolve()
            pin = 'a95c88151e4b7ad1cbe33f611f37be59cb43a2a1'
            head = subprocess.check_output(['git', '-C', str(source), 'rev-parse', 'HEAD']).decode().strip()
            dirty = subprocess.check_output(['git', '-C', str(source), 'status', '--porcelain', '--untracked-files=no'])
            if head != pin or dirty:
                raise RuntimeError('clean pinned backend source required')
            files = subprocess.check_output(['git', '-C', str(source), 'ls-files', '-z']).decode().split('\0')
            hashes = {}
            for name in sorted(n for n in files if n and (n == 'registry.json' or
                    n.startswith(('controller/', 'aide-interface/', 'message-router/')))
                    and '/test/' not in n and '/node_modules/' not in n):
                path = source / name
                if not path.is_file() or not path.resolve().is_relative_to(source):
                    raise RuntimeError('regular backend source required')
                hashes[name] = hashlib.sha256(path.read_bytes()).hexdigest()
                info = archive.gettarinfo(str(path.resolve()), arcname='product-backend/'+name)
                with path.open('rb') as payload:
                    archive.addfile(info, payload)
            raw = json.dumps(dict(revision=pin, files=hashes), sort_keys=True).encode()
            info = tarfile.TarInfo('product-backend/product-source.json')
            info.size = len(raw)
            archive.addfile(info, io.BytesIO(raw))


if __name__ == '__main__':
    main()