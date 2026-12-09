"""Exercise the actual publication verifier with a local gh download fixture."""
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


def verifier():
    workflow = (ROOT / '.github/workflows/release.yml').read_text()
    step = workflow.split('      - name: Verify published release bytes\n', 1)[1]
    script = step.split('        run: |\n', 1)[1]
    return '\n'.join(line[10:] for line in script.splitlines()) + '\n'


class PublishedReleaseTest(unittest.TestCase):
    def run_verifier(self, fault=None):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            remote = root / 'remote'
            remote.mkdir()
            name = 'craftmax-connector-0.2.0.tgz'
            (remote / name).write_bytes(b'connector fixture bytes')
            line = hashlib.sha256((remote / name).read_bytes()).hexdigest() + '  ' + name + '\n'
            (remote / (name + '.sha256')).write_text(line)
            (remote / 'SHA256SUMS.txt').write_text(line)
            local = root / 'release-assets'
            local.mkdir()
            (local / 'SHA256SUMS.txt').write_text(line)
            if fault == 'missing_manifest_entry':
                (remote / 'SHA256SUMS.txt').write_text('')
            elif fault == 'corrupt_tarball':
                (remote / name).write_bytes(b'corrupt')
            elif fault == 'bad_sidecar':
                (remote / (name + '.sha256')).write_text('0' * 64 + '  ' + name + '\n')
            elif fault == 'replaced_release':
                (local / 'SHA256SUMS.txt').write_text('different pre-publication bytes\n')
            # Mock only the network boundary; execute the exact production shell.
            download = 'gh() { cp "$FIXTURE_REMOTE/"* "$RUNNER_TEMP/published-release/"; }\n'
            return subprocess.run(['bash', '-c', download + verifier()],
                                  env={**os.environ, 'RUNNER_TEMP': str(root),
                                       'FIXTURE_REMOTE': str(remote), 'RELEASE_TAG': 'v0.2.0'},
                                  capture_output=True, text=True)

    def test_verified_download(self):
        result = self.run_verifier()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_rejects_missing_manifest_entry(self):
        self.assertNotEqual(self.run_verifier('missing_manifest_entry').returncode, 0)

    def test_rejects_corrupt_tarball(self):
        self.assertNotEqual(self.run_verifier('corrupt_tarball').returncode, 0)

    def test_rejects_bad_sidecar(self):
        self.assertNotEqual(self.run_verifier('bad_sidecar').returncode, 0)

    def test_rejects_replaced_release(self):
        self.assertNotEqual(self.run_verifier('replaced_release').returncode, 0)


if __name__ == '__main__':
    unittest.main()
