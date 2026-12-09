from pathlib import Path
from fnmatch import fnmatchcase
import yaml

root = Path(__file__).resolve().parent.parent
workflow = yaml.load((root / '.github/workflows/coglet-village.yml').read_text(), Loader=yaml.BaseLoader)
events = workflow['on']
expected = ['coglets/**', 'driver/**', 'connector/**', 'minds/**', 'spec/**', '.github/workflows/coglet-village.yml']
cases = {
    'README.md': False,
    'docs/design.md': False,
    'docs/specs/proposed/build-quality-evals.md': False,
    '.repopt/notes/worker.md': False,
    'adapter/src/main/java/Example.java': False,
    'demo/run.sh': False,
    '.github/workflows/demo.yml': False,
    'coglets/minecraft-villager/check.py': True,
    'coglets/minecraft-helper/Cargo.lock': True,
    'driver/package-lock.json': True,
    'connector/runtime/host.py': True,
    'minds/villager/index.js': True,
    'spec/v0.1/actions.json': True,
    '.github/workflows/coglet-village.yml': True,
}
for event in ('pull_request', 'push'):
    patterns = events[event]['paths']
    assert patterns == expected
    for path, wanted in cases.items():
        assert any(fnmatchcase(path, pattern) for pattern in patterns) == wanted, (event, path)
    assert any(fnmatchcase(path, pattern) for path in ['docs/design.md', 'driver/package.json'] for pattern in patterns)
assert events['push']['branches'] == ['main']
assert 'workflow_dispatch' in events
job = workflow['jobs']['five-villager-wasm']
assert job['timeout-minutes'] == '35'
steps = job['steps']
cache = next(s for s in steps if s.get('uses', '').startswith('Swatinem/rust-cache@'))
assert steps.index(cache) > next(i for i, s in enumerate(steps) if s.get('uses') == 'dtolnay/rust-toolchain@stable')
assert steps.index(cache) < next(i for i, s in enumerate(steps) if s.get('name', '').startswith('Install pinned'))
actual = set()
for mapping in cache['with']['workspaces'].splitlines():
    workspace, target = map(str.strip, mapping.split('->'))
    actual.add((root / workspace / target).resolve())
assert actual == {(root / p).resolve() for p in ['coglets/minecraft-helper/target', 'coglets/minecraft-villager/target', 'coglets/minecraft-villager/host/target']}
print(f'PASS: {len(cases) * 2} trigger cases, both mixed diffs, main branch, manual dispatch, timeout and three actual cache targets')
