"""Emit a bounded tracked-source Docker context, on classic AND BuildKit engines.

No working-tree state, ignored files, credentials, reference server or adapter.
"""
from pathlib import Path
import subprocess
import sys
import tarfile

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
    if name in EXACT:
        return True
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


if __name__ == '__main__':
    main()