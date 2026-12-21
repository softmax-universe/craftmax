"""Exercise the real CLI with an offline fake Trivy executable."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCAN = Path(__file__).with_name('scan.py')
CANARY = 'synthetic-private-scanner-diagnostic'
ERROR = 'security scanner failed (diagnostics suppressed to avoid credential reflection)\n'


class ScannerCLI(unittest.TestCase):
    def run_scan(self, raw, code=0, image=False):
        with tempfile.TemporaryDirectory() as directory:
            fake = Path(directory) / 'trivy'
            fake.write_text('#!' + sys.executable + '\nimport sys\n'
                            + 'sys.stdout.buffer.write(' + repr(raw) + ')\n'
                            + 'sys.stderr.write(' + repr(CANARY) + ')\n'
                            + 'sys.exit(' + str(code) + ')\n')
            fake.chmod(0o700)
            return subprocess.run([sys.executable, str(SCAN)]
                                  + (['--image', 'unused.tar'] if image else []),
                                  env={**os.environ, 'TRIVY': str(fake)},
                                  capture_output=True, text=True, timeout=10)

    def assert_invalid(self, raw):
        for image in (False, True):
            with self.subTest(image=image):
                run = self.run_scan(raw, image=image)
                self.assertNotEqual(run.returncode, 0)
                self.assertEqual(run.stdout, '')
                self.assertEqual(run.stderr, ERROR)

    def test_missing_and_malformed_report(self):
        for report in ({}, [], None, {'Results': []},
                       {'SchemaVersion': True, 'Results': []},
                       {'SchemaVersion': 1, 'Results': []},
                       {'SchemaVersion': 2, 'Results': {}},
                       {'SchemaVersion': 2, 'Results': [None]}):
            with self.subTest(report=report):
                self.assert_invalid(json.dumps(report).encode())
        for raw in (b'', b'{', b'\xff' + CANARY.encode(),
                    '{"SchemaVersion": 2}'.encode('utf-16'),
                    '{"SchemaVersion": 2}'.encode('utf-32'),
                    ('{"' + CANARY + '":').encode()):
            with self.subTest(raw=raw):
                self.assert_invalid(raw)

    def test_malformed_finding_containers_and_entries(self):
        for field in ('Secrets', 'Vulnerabilities'):
            for value in ({}, '', False, 1, [None], ['bad'], [{}]):
                with self.subTest(field=field, value=value):
                    self.assert_invalid(json.dumps({'SchemaVersion': 2,
                        'Results': [{field: value}]}).encode())
        for value in (None, '', ' ', False, 1, [], {}):
            self.assert_invalid(json.dumps({'SchemaVersion': 2, 'Results': [
                {'Vulnerabilities': [{'VulnerabilityID': value}]}]}).encode())

    def test_clean_empty_reports(self):
        # Trivy uses omitempty for Results and finding arrays.
        for report in ({'SchemaVersion': 2}, {'SchemaVersion': 2, 'Results': []},
                       {'SchemaVersion': 2, 'Results': [{}]},
                       {'SchemaVersion': 2, 'Results': [{'Secrets': None,
                                                       'Vulnerabilities': None}]}):
            for image in (False, True):
                with self.subTest(report=report, image=image):
                    run = self.run_scan(json.dumps(report).encode(), image=image)
                    self.assertEqual(run.returncode, 0, run.stderr)
                    self.assertEqual(run.stderr, '')
                    self.assertEqual(json.loads(run.stdout), dict(
                        target='image' if image else 'connector', secrets=0,
                        vulnerabilities=0, ids=[]))

    def test_vulnerability_inventory_is_not_a_budget_gate(self):
        run = self.run_scan(json.dumps({'SchemaVersion': 2, 'Results': [
            {'Vulnerabilities': [{'VulnerabilityID': 'CVE-TEST-2'},
                                 {'VulnerabilityID': 'CVE-TEST-1'},
                                 {'VulnerabilityID': 'CVE-TEST-2'}]}]}).encode())
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(json.loads(run.stdout)['vulnerabilities'], 3)
        self.assertEqual(json.loads(run.stdout)['ids'], ['CVE-TEST-1', 'CVE-TEST-2'])

    def test_secret_finding_blocks_without_reflection(self):
        run = self.run_scan(json.dumps({'SchemaVersion': 2, 'Results': [
            {'Secrets': [{'RuleID': 'test-rule', 'Match': CANARY}]}]}).encode())
        self.assertNotEqual(run.returncode, 0)
        self.assertNotIn(CANARY, run.stdout + run.stderr)
        self.assertEqual(run.stdout, '')
        self.assertEqual(run.stderr, ERROR)

    def test_failed_subprocess_suppresses_both_streams(self):
        run = self.run_scan(CANARY.encode(), code=1)
        self.assertEqual(run.stdout, '')
        self.assertEqual(run.stderr, ERROR)


if __name__ == '__main__':
    unittest.main()
