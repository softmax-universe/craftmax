"""Exercise build.sh's real Git bootstrap without compiling native guests."""
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest


class BuildSourceTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.remote = self.root / 'remote'
        self.remote.mkdir()
        self.git(self.remote, 'init', '-q')
        self.git(self.remote, 'config', 'user.email', 'test@example.invalid')
        self.git(self.remote, 'config', 'user.name', 'Test')
        (self.remote / 'tracked').write_text('old\n')
        self.git(self.remote, 'add', '.')
        self.git(self.remote, 'commit', '-qm', 'old')
        self.old = self.git(self.remote, 'rev-parse', 'HEAD').stdout.strip()
        self.work = self.root / 'companion'
        self.work.mkdir()
        self.source = self.work / '.source' / 'coglet'
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        cargo = self.bin / 'cargo'
        cargo.write_text('#!/bin/sh\necho "cargo reached" >&2\nexit 87\n')
        cargo.chmod(0o755)
        self.env = dict(os.environ, COGLET_SOURCE=str(self.remote),
                        PATH=str(self.bin) + os.pathsep + os.environ['PATH'])
        self.script = Path(__file__).with_name('build.sh').read_text()

    def git(self, cwd, *args):
        return subprocess.run(['git', '-C', str(cwd), *args], text=True,
                              capture_output=True, check=True)

    def cache_old(self):
        self.source.parent.mkdir()
        self.git(self.root, 'clone', '-q', str(self.remote), str(self.source))

    def advance_remote(self):
        (self.remote / 'tracked').write_text('new\n')
        self.git(self.remote, 'commit', '-qam', 'new')
        return self.git(self.remote, 'rev-parse', 'HEAD').stdout.strip()

    def run_build(self, revision):
        script = re.sub(r'^revision=.*$', 'revision=' + revision,
                        self.script, count=1, flags=re.MULTILINE)
        (self.work / 'build.sh').write_text(script)
        return subprocess.run(['bash', 'build.sh'], cwd=self.work, env=self.env,
                              text=True, capture_output=True, timeout=15)

    def assert_compiling(self, result, revision):
        self.assertEqual(result.returncode, 87, result.stderr)
        self.assertIn('cargo reached', result.stderr)
        self.assertEqual(self.git(self.source, 'rev-parse', 'HEAD').stdout.strip(), revision)
        self.assertEqual(self.git(self.source, 'status', '--porcelain').stdout, '')

    def test_fresh_clone_checks_out_pin(self):
        self.advance_remote()
        self.assert_compiling(self.run_build(self.old), self.old)

    def test_cached_clone_fetches_new_pin(self):
        self.cache_old()
        new = self.advance_remote()
        self.assert_compiling(self.run_build(new), new)

    def test_cached_local_pin_needs_no_network(self):
        self.cache_old()
        new = self.advance_remote()
        self.git(self.source, 'fetch', 'origin', new)
        self.git(self.source, 'remote', 'set-url', 'origin', str(self.root / 'missing'))
        self.assert_compiling(self.run_build(new), new)
        self.assert_compiling(self.run_build(new), new)

    def test_dirty_cache_is_not_changed(self):
        self.cache_old()
        new = self.advance_remote()
        for filename in ('tracked', 'untracked'):
            with self.subTest(filename=filename):
                path = self.source / filename
                path.write_text('local edit\n')
                result = self.run_build(new)
                self.assertNotEqual(result.returncode, 87, result.stderr)
                self.assertIn('dirty Coglet source refused', result.stderr)
                self.assertNotIn('cargo reached', result.stderr)
                self.assertEqual(path.read_text(), 'local edit\n')
                self.assertEqual(self.git(self.source, 'rev-parse', 'HEAD').stdout.strip(), self.old)
                if filename == 'tracked':
                    self.git(self.source, 'checkout', '--', filename)
                else:
                    path.unlink()

    def test_product_uses_execution_optimization_only_for_its_build(self):
        # Execute the real script with recorded Cargo calls and disposable
        # artifacts, so environment leakage and later build overrides are visible.
        cargo = self.bin / 'cargo'
        cargo.write_text('''#!/bin/sh
printf '%s|%s|%s\\n' "$*" "${CARGO_PROFILE_RELEASE_OPT_LEVEL-unset}" "${CARGO_PROFILE_RELEASE_LTO-unset}" >> "$BUILD_CALLS"
out="${CARGO_TARGET_DIR}/wasm32-wasip1/release"
mkdir -p "$out"
for name in coglet_factory coglet_fast_loop_reference coglet_fast_loop_work coglet_face coglet_memory_guest craftmax_minecraft_product; do
  touch "$out/$name.wasm"
done
''')
        self.env['BUILD_CALLS'] = str(self.root / 'calls')
        (self.work / 'source_tree.py').write_text('print("test-source")\n')
        result = self.run_build(self.old)
        self.assertEqual(result.returncode, 0, result.stderr)
        calls = [line.split('|') for line in
                 (self.root / 'calls').read_text().splitlines()]
        product = [call for call in calls if 'minecraft-product/Cargo.toml' in call[0]]
        self.assertEqual(len(product), 1)
        self.assertEqual(product[0][1:], ['2', 'true'])
        reference = [call for call in calls if '/coglets/fast-loop/Cargo.toml' in call[0]]
        self.assertEqual(reference[0][1:], ['z', 'true'])
        self.assertEqual(calls[-1][1:], ['unset', 'unset'])

    def test_missing_pin_does_not_compile_fallback(self):
        self.cache_old()
        result = self.run_build('f' * 40)
        self.assertNotEqual(result.returncode, 87, result.stderr)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn('cargo reached', result.stderr)
        self.assertEqual(self.git(self.source, 'rev-parse', 'HEAD').stdout.strip(), self.old)


if __name__ == '__main__':
    unittest.main()
