"""Run the actual unmodified coglet harness/cases, not a synthesized transcript.

Optional --coglet points to an actual checkout at the frozen revision; otherwise
run the byte-pinned copy of that repo's harness and surface suite for offline CI.
"""
import argparse
import asyncio
import json
from pathlib import Path
import subprocess
import sys

from binding import HERE, verify_pin


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--coglet', type=Path)
    parser.add_argument('--junit', type=Path, default=HERE / 'results/conformance.xml')
    args = parser.parse_args()
    pin = verify_pin()
    root = args.coglet.resolve() if args.coglet else HERE / 'upstream'
    if args.coglet:
        head = subprocess.check_output(['git', '-C', str(root), 'rev-parse', 'HEAD'], text=True).strip()
        if head != pin['revision']:
            raise RuntimeError('actual coglet checkout differs from frozen revision')
        # A matching HEAD with dirty conformance files is not pinned provenance.
        for path in (HERE / 'upstream/conformance').rglob('*'):
            if path.is_file() and '__pycache__' not in path.parts:
                if path.read_bytes() != (root / path.relative_to(HERE / 'upstream')).read_bytes():
                    raise RuntimeError('actual coglet harness/case bytes changed')
    sys.path.insert(0, str(root / 'conformance'))
    from harness import cases_for, report, run_case, validate_impl
    impl = dict(name='craftmax-runtime-core', suites=['surface'], peer_roles=['runtime'],
                transport='stdio', fixture_clock=True, ready_line='COGLET_PYTHON_READY',
                command=[sys.executable, str(HERE / 'conformance_peer.py')],
                fixtures={'surface-base': {}, 'kill-at-100ms': dict(env={'COGLET_FIXTURE_KILL_MS': '100'})})
    validate_impl(impl)
    async def run():
        rows = []
        for case in cases_for(root / 'conformance', 'surface'):
            row = await run_case(impl, 'surface', case)
            rows.append(row)
            print(('FAIL' if row[3] else 'SKIP' if row[4] else 'PASS'), row[1], row[3] or row[4] or '')
        return rows
    rows = asyncio.run(run())
    report(args.junit, rows)
    counts = dict(total=len(rows), passed=sum(r[3] is None and r[4] is None for r in rows),
                  failed=sum(r[3] is not None for r in rows), skipped=sum(r[4] is not None for r in rows))
    print(json.dumps(dict(revision=pin['revision'], harness=str(root / 'conformance/harness.py'), **counts)))
    # Only the two opposite-role runtime-under-test cases may be skipped.
    expected_skips = {c['name'] for c in cases_for(root / 'conformance', 'surface') if c['peer_role'] == 'surface'}
    actual_skips = {r[1] for r in rows if r[4] is not None}
    return int(counts['failed'] != 0 or actual_skips != expected_skips)


if __name__ == '__main__':
    raise SystemExit(main())
