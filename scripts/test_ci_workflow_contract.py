"""Stdlib guards for CI event isolation and the native shard contract."""
import itertools
from pathlib import Path
import re
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / '.github/workflows'


def concurrency(workflow, event, ref):
    text = (WORKFLOWS / workflow).read_text()
    block = text.split('\nconcurrency:\n', 1)[1].split('\njobs:', 1)[0]
    group = re.search(r'^  group: (.+)$', block, re.M).group(1)
    group = group.replace('${{ github.event_name }}', event).replace('${{ github.ref }}', ref)
    expression = re.search(r'cancel-in-progress: \$\{\{ (.+) \}\}', block).group(1)
    # Interpret only this deliberately small expression, not arbitrary YAML/code.
    expected = "github.event_name == 'pull_request' || (github.event_name == 'push' && github.ref == 'refs/heads/main')"
    if expression != expected:
        raise AssertionError(f'Unexpected cancellation policy: {expression}')
    cancel = event == 'pull_request' or (event == 'push' and ref == 'refs/heads/main')
    return group, cancel


class WorkflowContract(unittest.TestCase):
    def test_event_table(self):
        events = [
            ('pull_request', 'refs/pull/706/merge', True),
            ('pull_request', 'refs/pull/725/merge', True),
            ('push', 'refs/heads/main', True),
            ('push', 'refs/heads/feature', False),
            ('merge_group', 'refs/heads/gh-readonly-queue/main/pr-706-a', False),
            ('merge_group', 'refs/heads/gh-readonly-queue/main/pr-725-b', False),
            ('schedule', 'refs/heads/main', False),
            ('workflow_dispatch', 'refs/heads/main', False),
        ]
        for workflow in ('demo.yml', 'factory-companion.yml'):
            for event, ref, expected in events:
                with self.subTest(workflow=workflow, event=event, ref=ref):
                    group, cancel = concurrency(workflow, event, ref)
                    self.assertEqual(cancel, expected)
                    self.assertNotIn('${{', group)
            for a, b in itertools.combinations(events, 2):
                self.assertNotEqual(concurrency(workflow, *a[:2])[0], concurrency(workflow, *b[:2])[0])
            # Successive heads of the same PR/main share a group and cancel.
            for event, ref, expected in events[:3]:
                self.assertEqual(concurrency(workflow, event, ref), concurrency(workflow, event, ref))
                self.assertTrue(concurrency(workflow, event, ref)[1])

    def test_native_queue_coverage_and_summary(self):
        text = (WORKFLOWS / 'factory-companion.yml').read_text()
        self.assertIn('\n  merge_group:\n', text.split('\npermissions:')[0])
        self.assertIn('needs: [build-companion, flightdeck-and-smoke, rust-tests]', text)
        self.assertIn('if: always()', text)
        script = text.split('      - name: Verify every factory-companion shard succeeded\n', 1)[1].split('run: |\n', 1)[1]
        script = '\n'.join(line[10:] for line in script.splitlines())
        for results in itertools.product(('success', 'failure', 'cancelled', 'skipped'), repeat=3):
            result = subprocess.run(['bash', '-e', '-c', script], env={'RESULTS': ' '.join(results)}, capture_output=True)
            self.assertEqual(result.returncode == 0, results == ('success',) * 3, results)
        for results in ('', 'success', 'success success', 'success success success success'):
            self.assertNotEqual(subprocess.run(['bash', '-e', '-c', script], env={'RESULTS': results}, capture_output=True).returncode, 0)

    def test_native_acceptance_commands_preserved(self):
        text = (WORKFLOWS / 'factory-companion.yml').read_text()
        for command in (
            'bash examples/coglet-companion/build.sh --release',
            'cargo fmt --package craftmax-coglet-companion -- --check',
            'cargo check --locked',
            'node --test --test-concurrency=1 examples/flightdeck/test/*.test.mjs',
            'timeout 30 python3 examples/coglet-companion/voice_smoke.py',
            'timeout 120 python3 smoke.py --binary target/release/craftmax-coglet-companion',
            'timeout 120 python3 guest_smoke.py',
            'cargo test --locked --manifest-path coglets/minecraft-product/Cargo.toml',
            'cargo test --locked --release -p craftmax-coglet-companion --test daemon',
            'timeout 300 cargo test --release --locked -- --test-threads=1',
        ):
            self.assertIn(command, text)
        self.assertIn('include-hidden-files: true', text)
        self.assertIn('examples/coglet-companion/.build/', text)
        for guest in ('fast-loop', 'fast-loop-work', 'face', 'memory'):
            self.assertIn(f'examples/coglet-companion/.source/coglet/coglets/{guest}/manifest.json', text)
        self.assertIn('chmod +x "$COGLET_BIN"', text)

    def test_three_dot_changes_filter(self):
        text = (WORKFLOWS / 'demo.yml').read_text()
        self.assertIn('git diff --name-only "${BASE_SHA}...${HEAD_SHA}"', text)
        self.assertNotIn('git diff --name-only "${BASE_SHA}..${HEAD_SHA}"', text)


if __name__ == '__main__':
    unittest.main()
