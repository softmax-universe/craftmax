"""Stdlib guards for CI event isolation and the native shard contract."""
# behavior: ci.workflow-concurrency-isolation
# behavior: ci.sdk-pr-regressions
import io
import itertools
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import textwrap
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / '.github/workflows'


def concurrency(workflow, event, ref, run_id='100'):
    text = (WORKFLOWS / workflow).read_text()
    block = text.split('\nconcurrency:\n', 1)[1].split('\njobs:', 1)[0]
    group_match = re.search(r'^  group: (.+)$', block, re.M)
    assert group_match
    group = group_match.group(1)
    group = group.replace('${{ github.event_name }}', event).replace('${{ github.ref }}', ref)
    expression_match = re.search(r'cancel-in-progress: \$\{\{ (.+) \}\}', block)
    assert expression_match
    expression = expression_match.group(1)
    # Interpret only this deliberately small expression, not arbitrary YAML/code.
    if workflow == 'factory-companion.yml':
        expected = "github.event_name == 'pull_request' || (github.event_name == 'push' && github.ref == 'refs/heads/main')"
        cancel = event == 'pull_request' or (event == 'push' and ref == 'refs/heads/main')
        suffix = "${{ (" + expected + ") && 'superseding' || github.run_id }}"
        replacement = 'superseding' if cancel else run_id
    else:
        expected = "github.event_name == 'pull_request'"
        cancel = event == 'pull_request'
        suffix = "${{ github.event_name == 'pull_request' && github.ref || github.run_id }}"
        replacement = ref if cancel else run_id
    if expression != expected:
        raise AssertionError(f'Unexpected cancellation policy: {expression}')
    if suffix not in group:
        raise AssertionError('Non-superseding runs need unique identity, including pending runs')
    group = group.replace(suffix, replacement)
    return group, cancel


def check_release_jdk(workflow, jdk_script, gradle):
    """Fail unless release.yml builds with the JDK major that the adapter requires."""
    if 'actions/setup-java@' in workflow:
        raise AssertionError('release.yml must take its JDK from demo/jdk.sh, not setup-java')
    default = re.search(r'^MAJOR=(\d+)$', jdk_script, re.M)
    toolchain = re.search(r'languageVersion\s*=\s*JavaLanguageVersion\.of\((\d+)\)', gradle)
    release = re.search(r'options\.release\s*=\s*(\d+)', gradle)
    if not (default and toolchain and release):
        raise AssertionError('Cannot read the JDK major from demo/jdk.sh or adapter/build.gradle')
    if not default[1] == toolchain[1] == release[1]:
        raise AssertionError(f'Release JDK {default[1]} differs from adapter toolchain {toolchain[1]}'
                             f' or release {release[1]}')
    steps = [step for step in re.split(r'(?m)^      - ', workflow) if './gradlew' in step]
    if not steps:
        raise AssertionError('release.yml has no Gradle step')
    select = 'JAVA_HOME="$(demo/jdk.sh home)"\n          export JAVA_HOME\n'
    for step in steps:
        if select not in step.split('./gradlew', 1)[0] or step.count('JAVA_HOME=') != 1:
            raise AssertionError('Every release Gradle step must use JAVA_HOME from demo/jdk.sh home')


def regression_gate_fetch_script(workflow):
    """Require the shallow candidate checkout; return the baseline fetch step's script."""
    job = re.split(r'\n  [\w-]+:\n', workflow.split('\n  regression-gate:\n', 1)[1], 1)[0]
    checkout = ('    steps:\n'
                '      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n'
                '        with:\n'
                '          fetch-depth: 1\n'
                '          ref: ${{ github.event.pull_request.head.sha || '
                'github.event.merge_group.head_sha || github.sha }}\n'
                '      - name: Fetch only the exact gate baseline\n'
                '        run: |\n')
    if checkout not in job:
        raise AssertionError('regression-gate must check out the candidate shallowly, then fetch the baseline')
    base = ('      CRAFTMAX_GATE_BASE: ${{ github.event.pull_request.base.sha || '
            "github.event.merge_group.base_sha || 'origin/main' }}\n")
    if base not in job:
        raise AssertionError('regression-gate must keep the exact PR and merge-group baselines')
    return textwrap.dedent(job.split(checkout, 1)[1].split('      - uses:', 1)[0])


def check_adapter_cache(demo, seed):
    """Fail unless the cache saved on main is the one adapter-unit restores, and its tests run."""
    def cache_inputs(job):
        steps = [step for step in re.split(r'(?m)^      - ', job) if step.startswith('uses: actions/cache@')]
        if len(steps) != 1:
            raise AssertionError('Expected exactly one adapter cache step')
        action = steps[0].split('\n', 1)[0]
        inputs = re.search(r'(?m)^        with:\n((?:          .*\n)+)', steps[0])
        if not inputs or any(f'          {name}:' not in inputs[1] for name in ('path', 'key', 'restore-keys')):
            raise AssertionError('Cannot read the adapter cache paths and keys')
        return action, inputs[1]

    def commands(job, name):
        step = re.search(rf'(?m)^      - name: "?{re.escape(name)}"?\n(?:        if: .+\n)?'
                         r'        run: \|\n((?:          .*\n)+)', job)
        if not step:
            raise AssertionError(f'Missing step: {name}')
        return step[1]

    unit = demo.split('\n  adapter-unit:\n', 1)[1].split('\n  demo:\n', 1)[0] + '\n'
    job = seed.split('\n  seed:\n', 1)[1]
    if cache_inputs(unit) != cache_inputs(job):
        raise AssertionError('adapter-cache.yml and adapter-unit must use the same cache paths and keys')
    test = 'Test: Adapter safety, codec and spec examples'
    # A restored Gradle build cache would otherwise report :test FROM-CACHE and run nothing.
    if './gradlew --no-daemon test --rerun ' not in commands(unit, test):
        raise AssertionError('The adapter-unit test step must pass --rerun to the test task')
    for name in ('Compile adapter and test classes', test):
        if commands(unit, name) != commands(job, name):
            raise AssertionError(f'adapter-cache.yml must run the same commands: {name}')


class WorkflowContract(unittest.TestCase):
    def test_adapter_cache_is_seeded_on_main(self):
        demo = (WORKFLOWS / 'demo.yml').read_text()
        seed = (WORKFLOWS / 'adapter-cache.yml').read_text()
        check_adapter_cache(demo, seed)
        triggers = seed.split('\non:\n', 1)[1].split('\npermissions:', 1)[0]
        self.assertIn('  push:\n    branches: [main]\n', triggers)
        self.assertIn('  schedule:\n', triggers)
        self.assertNotRegex(triggers, r'(?m)^  (pull_request|pull_request_target|merge_group):')
        for name, old, new in [
            ('path', '            ~/.gradle/wrapper\n', ''),
            ('key', 'key: craftmax-adapter-', 'key: craftmax-jdk-'),
            ('restore key', '            craftmax-adapter-${{ runner.os }}-\n', '            craftmax-adapter-\n'),
            ('command', "--tests '*CodecTest' ", ''),
        ]:
            with self.subTest(drift=name):
                self.assertIn(old, seed)
                with self.assertRaises(AssertionError):
                    check_adapter_cache(demo, seed.replace(old, new, 1))
        with self.subTest(drift='rerun'), self.assertRaises(AssertionError):
            check_adapter_cache(demo.replace(' test --rerun ', ' test '), seed.replace(' test --rerun ', ' test '))

    def test_workflow_contracts_run_automatically(self):
        text = (WORKFLOWS / 'repopt.yml').read_text()
        triggers = text.split('\npermissions:', 1)[0]
        for event in ('pull_request', 'merge_group'):
            self.assertIn(f'\n  {event}:\n', triggers)
        job = re.split(r'\n  [\w-]+:\n', text.split('\n  repopt-hygiene:\n', 1)[1], 1)[0]
        self.assertNotRegex(job, r'(?m)^    (if|continue-on-error):')
        self.assertIn('\n    timeout-minutes: 2\n', job)
        setup = job.index('uses: actions/setup-python@')
        command = 'python3 -m unittest discover -s scripts -p test_ci_workflow_contract.py'
        self.assertIn(command, job)
        invocation = job.index(command)
        self.assertLess(setup, invocation)
        # A standalone step with no condition or error suppression, bounded to 45s.
        self.assertRegex(job, r'(?m)^      - name: [^\n]+\n'
                             r'        run: timeout 45s python3 -m unittest discover '
                             r'-s scripts -p test_ci_workflow_contract\.py\n(?=      - |\Z)')

    # behavior: ci.companion-format-before-merge
    def test_companion_formatting_runs_on_prs_and_merge_groups(self):
        workflow = (WORKFLOWS / 'repopt.yml').read_text()

        def check(text):
            triggers = text.split('\npermissions:', 1)[0]
            for event in ('pull_request', 'merge_group'):
                self.assertIn(f'\n  {event}:\n', triggers)
            job = re.split(r'\n  [\w-]+:\n', text.split('\n  repopt-hygiene:\n', 1)[1], 1)[0]
            self.assertNotRegex(job, r'(?m)^    (if|continue-on-error|strategy):')
            self.assertIn('\n    timeout-minutes: 2\n', job)
            # Only rustfmt: no Wasm target, clippy, compilation or workspace-wide fmt.
            self.assertRegex(job, r'(?m)^      - uses: dtolnay/rust-toolchain@1\.100\.0\n'
                                 r'        with:\n          components: rustfmt\n'
                                 r'      - name: Check companion formatting\n'
                                 r'        run: timeout 45s cargo fmt --package '
                                 r'craftmax-coglet-companion -- --check\n(?=      - |\Z)')

        check(workflow)
        for old, new in (
            ('@1.100.0', '@stable'),
            ('components: rustfmt', 'components: rustfmt, clippy'),
            ('components: rustfmt', 'components: rustfmt\n          targets: wasm32-wasip1'),
            ('--package craftmax-coglet-companion', '--all'),
            ('-- --check', '-- --check || true'),
            ('        run: timeout 45s cargo fmt', '        if: false\n        run: timeout 45s cargo fmt'),
            ('        run: timeout 45s cargo fmt', '        continue-on-error: true\n        run: timeout 45s cargo fmt'),
            ('  merge_group:\n', ''),
        ):
            with self.subTest(drift=new):
                self.assertIn(old, workflow)
                with self.assertRaises(AssertionError):
                    check(workflow.replace(old, new, 1))

    def test_hygiene_fetches_only_the_exact_baseline(self):
        text = (WORKFLOWS / 'repopt.yml').read_text()
        self.assertIn('fetch-depth: 1\n', text)
        self.assertNotIn('fetch-depth: 0', text)
        script = textwrap.dedent(text.split(
            '      - name: Fetch only the exact gate baseline\n        run: |\n', 1
        )[1].split('      - uses:', 1)[0])
        with tempfile.TemporaryDirectory() as tmp:
            remote = Path(tmp) / 'remote'
            remote.mkdir()

            def git(cwd, *args):
                return subprocess.check_output(['git', '-C', str(cwd), *args], text=True).strip()

            git(remote, 'init', '-b', 'main')
            git(remote, 'config', 'user.name', 'Test')
            git(remote, 'config', 'user.email', 'test@example.invalid')
            (remote / 'baseline').write_text('exact baseline\n')
            git(remote, 'add', '.')
            git(remote, 'commit', '-m', 'base')
            base = git(remote, 'rev-parse', 'HEAD')
            git(remote, 'checkout', '-b', 'candidate')
            (remote / 'baseline').write_text('candidate\n')
            git(remote, 'commit', '-am', 'candidate')
            git(remote, 'branch', 'unrelated')
            # file:// honors depth and single-branch, unlike a local-path clone.
            for ref in (base, 'origin/main'):
                checkout = Path(tmp) / ref.replace('/', '-')
                subprocess.run(['git', 'clone', '--depth=1', '--single-branch',
                                '--branch', 'candidate', remote.as_uri(), str(checkout)],
                               check=True, capture_output=True)
                subprocess.run(['bash', '-euo', 'pipefail', '-c', script], cwd=checkout,
                               env={**os.environ, 'CRAFTMAX_GATE_BASE': ref},
                               check=True, capture_output=True)
                self.assertEqual(git(checkout, 'show', f'{ref}:baseline'), 'exact baseline')
                self.assertEqual(git(checkout, 'rev-parse', '--is-shallow-repository'), 'true')
                self.assertNotIn('origin/unrelated', git(checkout, 'branch', '-r'))

    def test_regression_gate_fetches_only_candidate_and_exact_baseline(self):
        workflow = (WORKFLOWS / 'demo.yml').read_text()
        script = regression_gate_fetch_script(workflow)
        restored = workflow.replace('fetch-depth: 1\n          ref:', 'fetch-depth: 0\n          ref:', 1)
        self.assertNotEqual(restored, workflow)
        with self.assertRaises(AssertionError):
            regression_gate_fetch_script(restored)

        with tempfile.TemporaryDirectory() as tmp:
            remote = Path(tmp) / 'remote'
            remote.mkdir()

            def git(cwd, *args):
                return subprocess.check_output(['git', '-C', str(cwd), *args], text=True,
                                               stderr=subprocess.PIPE).strip()

            def commit(message, path, content):
                (remote / path).parent.mkdir(exist_ok=True)
                (remote / path).write_text(content)
                git(remote, 'add', '.')
                git(remote, 'commit', '-m', message)
                return git(remote, 'rev-parse', 'HEAD')

            git(remote, 'init', '-b', 'main')
            git(remote, 'config', 'user.name', 'Test')
            git(remote, 'config', 'user.email', 'test@example.invalid')
            ratchet = 'scripts/file_size_ratchet.py'
            baselines = {'.repopt/file-size-allowlist.json': '{}', 'evals/baseline.json': '{"base": "pr"}'}
            (remote / 'scripts').mkdir()
            (remote / ratchet).write_text((ROOT / ratchet).read_text())
            for path, content in baselines.items():
                (remote / path).parent.mkdir(exist_ok=True)
                (remote / path).write_text(content)
            history = commit('history', 'history', 'old\n')
            pr_base = commit('PR base', 'marker', 'pr base\n')
            git(remote, 'checkout', '-b', 'queue')
            queue_base = commit('merge group base', 'evals/baseline.json', '{"base": "queue"}')
            git(remote, 'checkout', '-b', 'candidate')
            head = commit('candidate', 'evals/baseline.json', '{"base": "candidate"}')
            git(remote, 'checkout', '-b', 'unrelated', pr_base)
            unrelated = commit('unrelated', 'marker', 'unrelated\n')
            git(remote, 'tag', '-a', 'unrelated-tag', '-m', 'unrelated')
            git(remote, 'checkout', 'main')

            def checkout(name):
                path = Path(tmp) / name
                # file:// honors depth and single-branch, unlike a local-path clone.
                git(tmp, 'clone', '--depth=1', '--single-branch', '--no-tags',
                    '--branch', 'candidate', remote.as_uri(), str(path))
                return path

            def run(path, ref, command):
                return subprocess.run(command, cwd=path, env={**os.environ, 'CRAFTMAX_GATE_BASE': ref},
                                      capture_output=True, text=True)

            fetch = ['bash', '-e', '-c', script]
            size_ratchet = ['python3', ratchet]
            for name, ref, sha, baseline in [('pr', pr_base, pr_base, '{"base": "pr"}'),
                                             ('merge-group', queue_base, queue_base, '{"base": "queue"}'),
                                             ('dispatch', 'origin/main', pr_base, '{"base": "pr"}')]:
                with self.subTest(event=name):
                    path = checkout(name)
                    # Negative control: the candidate alone cannot satisfy the ratchet.
                    self.assertNotEqual(run(path, ref, size_ratchet).returncode, 0)
                    fetched = run(path, ref, fetch)
                    self.assertEqual(fetched.returncode, 0, fetched.stderr)
                    self.assertEqual(git(path, 'rev-parse', 'HEAD'), head)
                    self.assertEqual(git(path, 'rev-parse', f'{ref}^{{commit}}'), sha)
                    self.assertEqual(git(path, 'show', f'{ref}:marker'), 'pr base')
                    self.assertEqual(git(path, 'show', f'{ref}:evals/baseline.json'), baseline)
                    self.assertEqual(git(path, 'show', f'{ref}:.repopt/file-size-allowlist.json'), '{}')
                    ratcheted = run(path, ref, size_ratchet)
                    self.assertEqual(ratcheted.returncode, 0, ratcheted.stderr)
                    self.assertIn(f'base={sha}', ratcheted.stdout)
                    self.assertEqual(git(path, 'rev-parse', '--is-shallow-repository'), 'true')
                    self.assertEqual(git(path, 'tag'), '')
                    self.assertNotIn('origin/unrelated', git(path, 'branch', '-r'))
                    for absent in (history, unrelated):
                        self.assertNotEqual(run(path, ref, ['git', 'cat-file', '-e', absent]).returncode, 0)

            missing_sha = checkout('missing-sha')
            self.assertNotEqual(run(missing_sha, '0' * 40, fetch).returncode, 0)
            self.assertNotEqual(run(missing_sha, '0' * 40, size_ratchet).returncode, 0)
            missing_main = checkout('missing-main')
            git(remote, 'checkout', 'queue')
            git(remote, 'branch', '-D', 'main')
            self.assertNotEqual(run(missing_main, 'origin/main', fetch).returncode, 0)
            self.assertNotEqual(run(missing_main, 'origin/main', size_ratchet).returncode, 0)
            self.assertEqual(git(missing_main, 'rev-parse', 'HEAD'), head)

    def test_vulnerability_budget_runs_automatically_offline(self):
        text = (WORKFLOWS / 'repopt.yml').read_text()
        job = re.split(r'\n  [\w-]+:\n', text.split('\n  repopt-hygiene:\n', 1)[1], 1)[0]
        self.assertNotRegex(job, r'(?m)^    (if|continue-on-error|strategy):')
        command = ('timeout 45s python3 -m unittest discover -s scripts '
                   '-p test_qualification_vulnerability_budget.py')
        self.assertLess(job.index('uses: actions/setup-python@'), job.index(command))
        self.assertRegex(job, r'(?m)^      - name: [^\n]+\n'
                             r'        run: ' + re.escape(command) + r'\n(?=      - |\Z)')

    def test_release_jdk_matches_adapter_toolchain(self):
        workflow = (WORKFLOWS / 'release.yml').read_text()
        jdk_script = (ROOT / 'demo/jdk.sh').read_text()
        gradle = (ROOT / 'adapter/build.gradle').read_text()
        check_release_jdk(workflow, jdk_script, gradle)
        for name, drifted in [
            ('helper', (workflow, jdk_script.replace('MAJOR=25', 'MAJOR=21', 1), gradle)),
            ('toolchain', (workflow, jdk_script, gradle.replace('.of(25)', '.of(26)'))),
            ('release', (workflow, jdk_script, gradle.replace('release = 25', 'release = 26'))),
            ('other major', (workflow.replace('jdk.sh home', 'jdk.sh --major 21 home'), jdk_script, gradle)),
            ('runner JDK', (workflow.replace('export JAVA_HOME', 'true', 1), jdk_script, gradle)),
            ('setup-java', (workflow + '      - uses: actions/setup-java@v6\n', jdk_script, gradle)),
        ]:
            with self.subTest(drift=name):
                self.assertNotEqual(drifted, (workflow, jdk_script, gradle))
                with self.assertRaises(AssertionError):
                    check_release_jdk(*drifted)

    # behavior: ci.specialist-qualification-opt-in
    def test_specialist_qualification_is_opt_in(self):
        mac = (WORKFLOWS / 'macos-ptt.yml').read_text()
        triggers = mac.split('\non:\n', 1)[1].split('\npermissions:', 1)[0]
        self.assertEqual(triggers.strip(), 'workflow_dispatch:')
        self.assertIn('runs-on: blacksmith-12vcpu-macos-27', mac)
        for command in ('node --test examples/macos-ptt/test/*.test.mjs',
                        'bash examples/macos-ptt/launch.sh --check',
                        'bash examples/macos-app/build.sh',
                        'bash examples/macos-flightdeck/build.sh',
                        'bash examples/macos-app/probe/native-probe.sh'):
            self.assertIn(command, mac)

        smoke = (WORKFLOWS / 'smoke-coglet.yml').read_text()
        triggers = smoke.split('\non:\n', 1)[1].split('\npermissions:', 1)[0]
        self.assertEqual(triggers.strip(), 'workflow_dispatch:')
        boot, native = smoke.split('\n  boot-contract:\n', 1)[1].split('\n  smoke-deterministic:\n', 1)
        automatic = (WORKFLOWS / 'villager.yml').read_text()
        for command in re.findall(r'^        run: (.+)$', boot, re.M):
            self.assertIn(command, automatic)
        self.assertIn('runs-on: ubuntu-24.04', boot)
        self.assertIn('timeout-minutes: 1', boot)
        self.assertNotRegex(boot, r'(?i)playwright|chromium|npm .* ci|build\.sh')
        self.assertIn("\n    if: github.event_name == 'workflow_dispatch'\n", native)
        self.assertIn('node --test scripts/smoke-coglet/cockpit.test.mjs', native)
        self.assertIn('node scripts/smoke-coglet-demo.mjs', native)
        # Any future specialist job needs explicit classification here too.
        self.assertEqual(re.findall(r'^  ([\w-]+):$', smoke.split('\njobs:\n', 1)[1], re.M),
                         ['boot-contract', 'smoke-deterministic'])

    def test_event_table(self):
        core = [
            ('pull_request', 'refs/pull/706/merge', True),
            ('pull_request', 'refs/pull/725/merge', True),
            ('merge_group', 'refs/heads/gh-readonly-queue/main/pr-706-a', False),
            ('workflow_dispatch', 'refs/heads/main', False),
        ]
        companion = [
            ('push', 'refs/heads/main', True),
            ('workflow_dispatch', 'refs/heads/main', False),
        ]
        for workflow, events in [('demo.yml', core), ('repopt.yml', core), ('factory-companion.yml', companion)]:
            for event, ref, expected in events:
                with self.subTest(workflow=workflow, event=event, ref=ref):
                    group, cancel = concurrency(workflow, event, ref)
                    self.assertEqual(cancel, expected)
                    self.assertNotIn('${{', group)
            for a, b in itertools.combinations(events, 2):
                self.assertNotEqual(concurrency(workflow, *a[:2])[0], concurrency(workflow, *b[:2])[0])
            # GitHub also replaces pending runs when cancel-in-progress is false.
            # Distinct dispatch/schedule/queue runs must never share their group.
            for event, ref, expected in events:
                first = concurrency(workflow, event, ref, '100')
                second = concurrency(workflow, event, ref, '101')
                self.assertEqual(first[0] == second[0], expected)
                self.assertEqual(first[1], expected)

    def test_native_post_merge_coverage_and_summary(self):
        text = (WORKFLOWS / 'factory-companion.yml').read_text()
        triggers = text.split('\npermissions:')[0]
        self.assertIn('\n  push:\n    branches: [main]', triggers)
        self.assertIn('\n  workflow_dispatch:', triggers)
        self.assertNotRegex(triggers, r'(?m)^  (pull_request|pull_request_target|merge_group):')
        self.assertIn('needs: [build-companion, flightdeck-and-smoke, rust-tests]', text)
        # The gate must run when a shard fails or is skipped, and not when the run is
        # cancelled: always() there turned every superseded main run into a failure.
        gate = text.split('\n  factory-companion:\n')[1]
        self.assertIn('\n    if: ${{ !cancelled() }}\n', gate)
        self.assertNotRegex(gate, r'(?m)^    if:.*always\(\)')
        script = text.split('      - name: Verify every factory-companion shard succeeded\n', 1)[1].split('run: |\n', 1)[1]
        script = '\n'.join(line[10:] for line in script.splitlines())
        # PATH for `wc`: without it, not every bash finds it and the script fails whatever the results.
        env = {'PATH': os.environ['PATH']}
        for results in itertools.product(('success', 'failure', 'cancelled', 'skipped'), repeat=3):
            result = subprocess.run(['bash', '-e', '-c', script], env={**env, 'RESULTS': ' '.join(results)}, capture_output=True)
            self.assertEqual(result.returncode == 0, results == ('success',) * 3, results)
        for results in ('', 'success', 'success success', 'success success success success'):
            self.assertNotEqual(subprocess.run(['bash', '-e', '-c', script], env={**env, 'RESULTS': results}, capture_output=True).returncode, 0)

    def test_native_acceptance_commands_preserved(self):
        text = (WORKFLOWS / 'factory-companion.yml').read_text()
        for command in (
            'bash examples/coglet-companion/build.sh --release',
            'cargo fmt --package craftmax-coglet-companion -- --check',
            'cargo check --locked',
            'bash examples/flightdeck/test/run.sh examples/flightdeck/test/*.test.mjs',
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

    def test_native_reruns_and_test_cache(self):
        text = (WORKFLOWS / 'factory-companion.yml').read_text()
        # "Re-run failed jobs" must find the artifact an earlier attempt uploaded.
        self.assertNotIn('github.run_attempt', text)
        self.assertIn('overwrite: true', text)
        build = text.split('\n  build-companion:\n')[1].split('\n  flightdeck-and-smoke:\n')[0]
        tests = text.split('\n  rust-tests:\n')[1].split('\n  factory-companion:\n')[0]
        self.assertNotIn('CARGO_PROFILE_', build)
        keys = [re.search(r'^          key: (.+?)-\$', job, re.M).group(1) for job in (build, tests)]
        self.assertNotEqual(*keys)
        # An exact cache hit is never re-saved: a [profile] edit must change both keys.
        for job in (build, tests):
            key = re.search(r'^          key: (.+)$', job, re.M).group(1)
            for path in ('Cargo.toml', 'examples/coglet-companion/Cargo.toml', '.github/workflows/factory-companion.yml'):
                self.assertIn(f"'{path}'", key)

    def test_sdk_job_runs_selected_pr_and_queue_checks_within_one_minute(self):
        text = (WORKFLOWS / 'demo.yml').read_text()
        triggers = text.split('\npermissions:', 1)[0]
        for event in ('pull_request', 'merge_group'):
            self.assertIn(f'\n  {event}:\n', triggers)
        self.assertIn('      sdk: ${{ steps.filter.outputs.sdk }}', text)
        job = text.split('\n  connector-unit:\n', 1)[1].split('\n  connector-runtime-unit:\n', 1)[0]
        self.assertTrue(job.startswith('    needs: changes\n'))
        summary = text.split('\n  demo:\n', 1)[1]
        self.assertIn("CHECK_SDK: ${{ github.event_name != 'workflow_dispatch' && needs.changes.outputs.sdk != 'false' }}", summary)
        self.assertIn('[[ "$CHECK_SDK" == true && "${{ needs.connector-unit.result }}" != success ]]', summary)
        self.assertIn("CHECK_CONNECTOR: ${{ github.event_name != 'workflow_dispatch' }}", summary)
        self.assertNotIn('sdk-unit', text)
        self.assertIn("    if: github.event_name != 'workflow_dispatch' || inputs.suite == 'connector' || inputs.suite == 'driver'", job)
        self.assertIn('\n    timeout-minutes: 2\n', job)
        self.assertNotRegex(job, r'(?m)^    (continue-on-error|strategy):')
        install = 'npm --prefix sdk/js ci --no-audit --no-fund'
        checks = "timeout 45s bash -euo pipefail -c 'npm --prefix sdk/js test && npm --prefix sdk/js run typecheck'"
        self.assertLess(job.index(install), job.index(checks))
        sdk_steps = job.split('      - name: Install standalone SDK dependencies', 1)[1].split('      - name: Harbor', 1)[0]
        selection = "if: (github.event_name != 'workflow_dispatch' && needs.changes.outputs.sdk != 'false') || inputs.suite == 'driver'"
        self.assertEqual(sdk_steps.count(selection), 2)

    def test_consolidated_contracts_retain_every_entry_point(self):
        demo = (WORKFLOWS / 'demo.yml').read_text()
        shared = demo.split('\n  connector-unit:\n', 1)[1].split('\n  connector-runtime-unit:\n', 1)[0]
        villager = (WORKFLOWS / 'villager.yml').read_text()
        for workflow, target, commands in [
            ('connector-package.yml', shared, ['node scripts/test-pack-connector.mjs']),
            ('cogent-e2e.yml', shared, ['node --test skills/cogent/tests/*.test.mjs']),
            ('harbor-haul-filter.yml', shared, ['node --test evals/harbor/haul-filter/verify.test.mjs']),
            ('strategy-observations.yml', shared, ['node --test evals/strategy/observations.test.mjs minds/strategy/test/principles.test.js']),
            ('colympics-blueprint.yml', shared, ['node --test evals/colympics/blueprint-score.test.mjs']),
            ('pip-observer.yml', shared, ['node scripts/sync-coglet-ui-observer.mjs',
                                         'node --test scripts/pip-curriculum/test/observer.test.mjs',
                                         'bash examples/flightdeck/test/run.sh examples/flightdeck/test/daemon-flightdeck.test.mjs']),
            ('pip-curriculum.yml', villager, ['node --test scripts/pip-curriculum/test/*.test.mjs',
                                            'node scripts/pip-curriculum/run.mjs --dry-run --level L3']),
        ]:
            with self.subTest(workflow=workflow):
                original = (WORKFLOWS / workflow).read_text()
                self.assertNotIn('  pull_request:', original)
                for command in commands:
                    self.assertIn(command, original)
                    step = next(s for s in re.split(r'(?m)^      - ', target)
                                if 'run:' in s and command in s)
                    self.assertNotIn('continue-on-error:', step)
                    conditions = re.findall(r'^        if: (.+)$', step, re.M)
                    self.assertIn(conditions, [[], ["github.event_name != 'workflow_dispatch'"]])
        self.assertIn('node-version: 24', shared)
        self.assertIn('runs-on: ubuntu-24.04', shared)
        self.assertNotRegex(villager.split('jobs:', 1)[1], r'(?m)^    (if|continue-on-error):')
        squid = (WORKFLOWS / 'flying-squid.yml').read_text()
        for command in ('npm --prefix driver/flying-squid ci --ignore-scripts --no-audit --no-fund',
                        'npm --prefix driver/flying-squid test', 'npm --prefix driver/flying-squid run smoke'):
            self.assertIn(command, shared)
            self.assertIn(command, squid)
        self.assertIn('flying-squid-evidence/', shared)

    def test_squid_advisory_work_cannot_exhaust_required_job(self):
        text = (WORKFLOWS / 'demo.yml').read_text()
        job = text.split('\n  connector-unit:\n', 1)[1].split('\n  connector-runtime-unit:\n', 1)[0]
        self.assertIn('timeout-minutes: 2', job)
        self.assertIn('SQUID_DEADLINE=$(( $(date +%s) + 100 ))', job)
        self.assertLess(job.index('SQUID_DEADLINE='), job.index('uses: actions/checkout@'))
        steps = re.split(r'(?m)^      - ', job)
        install = next(s for s in steps if s.startswith('name: Install isolated Flying Squid'))
        smoke = next(s for s in steps if s.startswith('name: Test and smoke with bounded'))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            # Simulate a registry/client which ignores TERM; GNU timeout must
            # escalate against the whole process group, not just the shell.
            (root / 'npm').write_text('#!/bin/bash\necho invoked >> "$CALLS"\ntrap "" TERM\nwhile :; do sleep 1; done\n')
            (root / 'npm').chmod(0o755)
            (root / 'date').write_text('#!/bin/sh\necho 100\n')
            (root / 'date').chmod(0o755)
            # Timing output is orthogonal; minimal workers lack /usr/bin/time.
            (root / 'time').write_text('#!/bin/sh\nshift 5\nexec "$@"\n')
            (root / 'time').chmod(0o755)
            env = {**os.environ, 'PATH': f'{root}:' + os.environ['PATH'],
                   'CALLS': str(root / 'calls')}
            for step, cap in ((install, 10), (smoke, 40)):
                self.assertIn('continue-on-error: true', step)
                self.assertIn('(( remaining <= ' + str(cap) + ' ))', step)
                self.assertIn('timeout --signal=TERM --kill-after=2s "${remaining}s"', step)
                script = textwrap.dedent(step.split('        run: |\n', 1)[1])
                script = script.replace('/usr/bin/time ', str(root / 'time') + ' ')
                # Expired budget starts no npm, leaving required result intact.
                expired = subprocess.run(['bash', '-e', '-c', script], cwd=root,
                                         env={**env, 'SQUID_DEADLINE': '100'}, capture_output=True)
                self.assertEqual(expired.returncode, 124)
                self.assertFalse((root / 'calls').exists())
                # Only 3s left: 1s TERM deadline + 2s KILL grace, even though
                # the per-step ceiling is larger. No registry/network needed.
                hung = subprocess.run(['bash', '-e', '-c', script], cwd=root,
                                      env={**env, 'SQUID_DEADLINE': '103'},
                                      capture_output=True, timeout=6)
                self.assertIn(hung.returncode, (124, 137, -9), hung.stderr)
                self.assertTrue((root / 'calls').exists())
                (root / 'calls').unlink()

    def test_manual_driver_shards_preserve_ops_without_expanding_jobs(self):
        text = (WORKFLOWS / 'demo.yml').read_text()
        job = text.split('\n  driver-unit:\n', 1)[1].split('\n  connector-unit:\n', 1)[0]
        shards = re.search(r'^        shard: (.+)$', job, re.M).group(1)
        self.assertEqual(shards, "['1', '2', '3', '4', '5', '6']")
        script = textwrap.dedent(job.rsplit('        run: |\n', 1)[1])
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'driver/test').mkdir(parents=True)
            (root / 'driver/test/example.test.mjs').touch()
            (root / 'node').write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "$CALLS"\n')
            (root / 'node').chmod(0o755)
            for shard in range(1, 7):
                calls = root / f'calls-{shard}'
                env = {**os.environ, 'PATH': f'{root}:' + os.environ['PATH'], 'CALLS': str(calls)}
                subprocess.run(['bash', '-euo', 'pipefail', '-c',
                                script.replace('${{ matrix.shard }}', str(shard))],
                               cwd=root, env=env, check=True, capture_output=True)
                lines = calls.read_text().splitlines()
                self.assertEqual(len(lines), 3 if shard == 6 else 1)
                self.assertIn(f'--test-shard={shard}/6 test/example.test.mjs', lines[0])
                if shard == 6:
                    self.assertIn('client-adapter/test/*.test.mjs', lines[1])
                    for suite in ('ops/timeline/', 'ops/inspector/', 'ops/report/report.test.mjs',
                                  'ops/oncall/docs.test.mjs'):
                        self.assertIn(suite, lines[2])

    def test_compare_selects_both_rename_paths_and_runs_all_on_partial_data(self):
        text = (WORKFLOWS / 'demo.yml').read_text()
        script = textwrap.dedent(text.split("python3 - <<'PY'\n", 1)[1].split('\n          PY', 1)[0])
        env = dict(EVENT_NAME='merge_group', BASE_SHA='base', HEAD_SHA='head',
                   GITHUB_REPOSITORY='org/repo', GH_TOKEN='test')
        all_suites = {'connector', 'adapter', 'sdk', 'squid'}
        docs = {'filename': 'README.md'}
        rename = {'status': 'renamed', 'filename': 'docs/new', 'previous_filename': 'connector/old'}
        for event, (entry, expected) in itertools.product(('pull_request', 'merge_group'), [
            (rename, {'connector'}),
            ({**rename, 'filename': 'adapter/new', 'previous_filename': 'docs/old'}, {'adapter'}),
            (docs, set()),
            ({'filename': 'sdk/js/src/agent-session.mjs'}, {'sdk', 'connector'}),
            ({'filename': 'sdk/js/test/agent-session.test.mjs'}, {'sdk', 'connector'}),
            ({'filename': 'sdk/js/package-lock.json'}, {'sdk', 'connector'}),
            ({'filename': 'driver/bin/gen-types.mjs'}, {'sdk', 'connector'}),
            ({'filename': 'spec/v0.1/hello.schema.json'}, {'connector', 'adapter', 'sdk'}),
            ({'filename': '.github/workflows/demo.yml'}, all_suites),
            ({**rename, 'previous_filename': 'sdk/js/src/old.mjs'}, {'sdk', 'connector'}),
            ({**rename, 'filename': 'sdk/js/src/new.mjs', 'previous_filename': 'docs/old'}, {'sdk', 'connector'}),
            ({'filename': None}, all_suites),
            ({'filename': 'docs/../adapter/x'}, all_suites),
            ({'filename': 'docs/new', 'status': 'renamed'}, all_suites),
            ({**rename, 'previous_filename': ''}, all_suites),
            ({'filename': 'docs/new', 'previous_filename': 42}, all_suites),
        ]):
            response = io.BytesIO(json.dumps({'files': [docs, entry]}).encode())
            with self.subTest(entry=entry), tempfile.NamedTemporaryFile() as output, \
                    patch.dict(os.environ, env, EVENT_NAME=event, GITHUB_OUTPUT=output.name), \
                    patch('urllib.request.urlopen', return_value=response) as compare:
                exec(script, {})
                self.assertEqual(compare.call_args.args[0].full_url, 'https://api.github.com/repos/org/repo/compare/base...head')
                results = dict(line.split('=') for line in output.read().decode().splitlines())
                self.assertEqual({name for name, run in results.items() if run == 'true'}, expected)


if __name__ == '__main__':
    unittest.main()
