"""Seeded gate tests; these are not real image scan evidence."""
import copy
import datetime as dt
import importlib.util
import io
import json
import os
import subprocess
import sys
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest import mock

spec = importlib.util.spec_from_file_location('budget', Path(__file__).with_name('qualification-budget.py'))
assert spec is not None and spec.loader is not None
budget = importlib.util.module_from_spec(spec)
spec.loader.exec_module(budget)
NOW = dt.datetime(2026, 12, 14, 12, tzinfo=dt.timezone.utc)


def fixture():
    database = {'Version': 2, 'UpdatedAt': '2026-12-14T08:00:00Z',
                'DownloadedAt': '2026-12-14T09:00:00Z', 'NextUpdate': '2026-12-15T08:00:00Z'}
    evidence = {'schema': 1, 'secrets': 0, 'findings': [], 'provenance': {
        'base_digest': budget.BASE, 'archive_sha256': 'sha256:' + 'a' * 64,
        'report_sha256': 'sha256:' + 'b' * 64, 'image_id': 'sha256:' + 'c' * 64,
        'scanned_at': '2026-12-14T10:00:00Z', 'scanner': {'Version': '0.77.0',
        'VulnerabilityDB': copy.deepcopy(database), 'JavaDB': copy.deepcopy(database)}}}
    policy = {'schema': 1, 'base_digest': budget.BASE, 'scanner_version': '0.77.0',
        'exceptions': [], 'budgets': {d + ':' + s: 0 for d in budget.DISPOSITIONS for s in budget.SEVERITIES}}
    return evidence, policy


def finding():
    return dict(zip(budget.IDENTITY, ('debian', 'os-pkgs', 'debian', 'CVE-TEST-1', 'libtest', '1.0', 'HIGH')),
                status='affected', fixed_version='')


def report_fixture():
    return {'SchemaVersion': 2, 'ArtifactType': 'container_image',
            'Metadata': {'ImageID': 'sha256:' + 'a' * 64},
            'Results': [{'Target': 'debian', 'Class': 'os-pkgs', 'Type': 'debian',
                'Vulnerabilities': [{'VulnerabilityID': 'CVE-TEST-1', 'PkgName': 'libtest',
                    'InstalledVersion': '1.0', 'Severity': 'HIGH', 'Status': 'fixed',
                    'FixedVersion': '1.1', 'Description': 'not retained'}]}]}


class BudgetTests(unittest.TestCase):
    def check(self, evidence, policy):
        return budget.evaluate(evidence, policy, NOW)

    def test_projection_retains_fix_metadata_only(self):
        _, rows, secrets = budget.classify(report_fixture())
        self.assertEqual(secrets, 0)
        self.assertEqual(rows[0]['status'], 'fixed')
        self.assertEqual(rows[0]['fixed_version'], '1.1')
        self.assertEqual(set(rows[0]), budget.FINDING_FIELDS)
        self.assertNotIn('not retained', repr(rows))

    def test_projection_missing_fix_metadata_is_unknown(self):
        report = report_fixture()
        vuln = report['Results'][0]['Vulnerabilities'][0]
        del vuln['Status']
        del vuln['FixedVersion']
        _, rows, _ = budget.classify(report)
        self.assertEqual((rows[0]['status'], rows[0]['fixed_version']), ('unknown', ''))

    def test_fix_unavailable_requires_scanner_support(self):
        evidence, policy = self.excepted()
        policy['exceptions'][0]['disposition'] = 'fix-unavailable'
        policy['budgets']['not-reachable:HIGH'] = 0
        policy['budgets']['fix-unavailable:HIGH'] = 1
        self.assertTrue(self.check(evidence, policy)['qualified'])
        for status, fixed in [('fixed', ''), ('unknown', ''), ('affected', '1.1')]:
            evidence['findings'][0].update(status=status, fixed_version=fixed)
            with self.subTest(status=status, fixed=fixed), self.assertRaisesRegex(ValueError, 'fix-unavailable'):
                self.check(evidence, policy)

    def test_os_target_normalizes_only_archive_prefix(self):
        report = report_fixture()
        report['Metadata']['OS'] = {'Family': 'debian', 'Name': '12.15'}
        for path in ('/private/one.tar', '/other/two.tar'):
            report['Results'][0]['Target'] = path + ' (debian 12.15)'
            self.assertEqual(budget.classify(report)[1][0]['target'], 'debian 12.15')
        report['Results'][0]['Target'] = '/private/one.tar (debian 13)'
        self.assertEqual(budget.classify(report)[1][0]['target'], '/private/one.tar (debian 13)')

    def test_upstream_bundled_is_jar_only_and_metadata_exact(self):
        evidence, policy = self.excepted()
        row = evidence['findings'][0]
        row.update(target='Java', **{'class': 'lang-pkgs', 'type': 'jar'},
                   status='fixed', fixed_version='1.1')
        policy['exceptions'] = [dict(row, disposition='upstream-bundled', owner='ops',
            reason='seeded upstream approval', expires='2026-12-20T00:00:00Z')]
        policy['budgets']['not-reachable:HIGH'] = 0
        policy['budgets']['upstream-bundled:HIGH'] = 1
        self.assertTrue(self.check(evidence, policy)['qualified'])
        row['fixed_version'] = '1.2'
        with self.assertRaisesRegex(ValueError, 'metadata changed'):
            self.check(evidence, policy)
        row['fixed_version'] = '1.1'
        row['class'] = policy['exceptions'][0]['class'] = 'os-pkgs'
        with self.assertRaisesRegex(ValueError, 'jar finding'):
            self.check(evidence, policy)

    def test_checked_in_policy_constraints(self):
        policy = budget.reviewed_policy()
        self.assertEqual(policy['scanner_version'], '0.77.0')
        self.assertEqual(len(policy['exceptions']), 507)
        self.assertEqual(sum(policy['budgets'].values()), 511)
        for entry in policy['exceptions']:
            self.assertIn('David approval 2026-12-19', entry['reason'])
            self.assertEqual(entry['expires'], '2027-01-02T00:00:00Z')
            self.assertTrue(entry['owner'])
            self.assertFalse(any('*' in entry[k] for k in budget.IDENTITY))
            if entry['disposition'] == 'fix-unavailable':
                self.assertEqual(entry['fixed_version'], '')

    def test_empty_seed(self):
        self.assertTrue(self.check(*fixture())['qualified'])

    def test_new_blocking_finding(self):
        evidence, policy = fixture()
        evidence['findings'].append(finding())
        with self.assertRaisesRegex(ValueError, 'blocking'):
            self.check(evidence, policy)

    def excepted(self):
        evidence, policy = fixture()
        evidence['findings'] = [finding()]
        policy['exceptions'] = [dict(finding(), disposition='not-reachable', owner='ops',
            reason='seeded reachability analysis only', expires='2026-12-20T00:00:00Z')]
        policy['budgets']['not-reachable:HIGH'] = 1
        return evidence, policy

    def test_scoped_exception(self):
        self.assertEqual(self.check(*self.excepted())['counts'], {'not-reachable:HIGH': 1})

    def test_occurrence_budget(self):
        evidence, policy = self.excepted()
        evidence['findings'] *= 2
        with self.assertRaisesRegex(ValueError, 'exceeded'):
            self.check(evidence, policy)

    def test_exception_identity_is_exact(self):
        for key in budget.IDENTITY:
            with self.subTest(key=key):
                evidence, policy = self.excepted()
                evidence['findings'][0][key] = 'CRITICAL' if key == 'severity' else 'new-value'
                with self.assertRaises(ValueError):
                    self.check(evidence, policy)

    def test_exception_constraints(self):
        for key, value in [('owner', ''), ('reason', ''), ('expires', '2026-12-13T00:00:00Z'),
                           ('expires', '2027-12-20T00:00:00Z'), ('package', '*'),
                           ('disposition', 'ignore-all')]:
            with self.subTest(key=key, value=value):
                evidence, policy = self.excepted()
                policy['exceptions'][0][key] = value
                with self.assertRaises(ValueError):
                    self.check(evidence, policy)

    def test_duplicate_and_stale_exceptions(self):
        for duplicate in (False, True):
            evidence, policy = self.excepted()
            if duplicate:
                policy['exceptions'] *= 2
            else:
                evidence['findings'] = []
            with self.assertRaises(ValueError):
                self.check(evidence, policy)

    def test_secrets_always_block(self):
        evidence, policy = self.excepted()
        evidence['secrets'] = 1
        with self.assertRaisesRegex(ValueError, 'secret'):
            self.check(evidence, policy)

    def test_missing_and_stale_provenance(self):
        for field in ('base_digest', 'image_id', 'archive_sha256', 'report_sha256', 'scanner', 'scanned_at'):
            evidence, policy = fixture()
            del evidence['provenance'][field]
            with self.subTest(field=field), self.assertRaises((ValueError, KeyError)):
                self.check(evidence, policy)
        for value in ('2026-12-10T00:00:00Z', '2026-12-15T00:00:00Z', '2026-12-14T10:00:00'):
            evidence, policy = fixture()
            evidence['provenance']['scanned_at'] = value
            with self.assertRaises(ValueError):
                self.check(evidence, policy)

    def test_databases_required_fresh_and_versioned(self):
        for name in ('VulnerabilityDB', 'JavaDB'):
            for field, value in [('Version', 0), ('UpdatedAt', '2026-12-01T00:00:00Z'),
                                 ('DownloadedAt', '2026-12-15T00:00:00Z'),
                                 ('NextUpdate', '2026-12-13T00:00:00Z')]:
                evidence, policy = fixture()
                evidence['provenance']['scanner'][name][field] = value
                with self.subTest(name=name, field=field), self.assertRaises(ValueError):
                    self.check(evidence, policy)

    def test_budget_complete_nonnegative_integer(self):
        for value in (-1, True, 0.5):
            evidence, policy = fixture()
            policy['budgets']['not-reachable:HIGH'] = value
            with self.assertRaises(ValueError):
                self.check(evidence, policy)
        evidence, policy = fixture()
        policy['budgets'].pop('not-reachable:HIGH')
        with self.assertRaises(ValueError):
            self.check(evidence, policy)

    def test_secret_projection_has_no_match(self):
        report = {'SchemaVersion': 2, 'ArtifactType': 'container_image',
            'Metadata': {'ImageID': 'sha256:' + 'a' * 64},
            'Results': [{'Target': 'x', 'Secrets': [{'Match': 'NEVER-PRINT'}]}]}
        image, rows, secrets = budget.classify(report)
        self.assertEqual((rows, secrets), ([], 1))
        self.assertNotIn('NEVER-PRINT', repr((image, rows, secrets)))

    def test_archive_and_scan_identity(self):
        with tempfile.TemporaryDirectory() as directory:
            image = Path(directory) / 'image.tar'
            config = json.dumps({'config': {'Labels': {'org.craftmax.qualification.base': budget.BASE}}}).encode()
            with tarfile.open(image, 'w') as archive:
                for name, data in [('manifest.json', b'[{"Config":"config.json"}]'), ('config.json', config)]:
                    info = tarfile.TarInfo(name)
                    info.size = len(data)
                    archive.addfile(info, io.BytesIO(data))
            identity = budget.archive_identity(image)
            report = {'SchemaVersion': 2, 'ArtifactType': 'container_image',
                      'Metadata': {'ImageID': identity}, 'Results': [{'Target': 'seed'}]}
            with mock.patch.object(budget, 'run_json', side_effect=[{}, report, {}]):
                evidence = budget.scan(image, 'seed-scanner', Path(directory))
                self.assertEqual(evidence['provenance']['image_id'], identity)
                self.assertEqual(evidence['provenance']['archive_sha256'], budget.digest(image))
            report['Metadata']['ImageID'] = 'sha256:' + '0' * 64
            with mock.patch.object(budget, 'run_json', side_effect=[{}, report, {}]):
                with self.assertRaisesRegex(ValueError, 'mismatch'):
                    budget.scan(image, 'seed-scanner', Path(directory))

    def test_ambient_trivy_suppression_removed(self):
        with mock.patch.dict(os.environ, {'TRIVY_SEVERITY': 'LOW', 'TRIVY_IGNORE_UNFIXED': 'true'}):
            with mock.patch.object(budget.subprocess, 'run', return_value=mock.Mock(returncode=0, stdout=b'{}')) as run:
                budget.run_json(['seed-scanner'])
                self.assertFalse(any(k.startswith('TRIVY_') for k in run.call_args.kwargs['env']))

    def test_scanner_failure_does_not_reflect_diagnostics(self):
        with mock.patch.object(budget.subprocess, 'run',
                               return_value=mock.Mock(returncode=1, stdout=b'', stderr=b'SECRET')):
            with self.assertRaises(ValueError) as error:
                budget.run_json(['seed-scanner'])
            self.assertNotIn('SECRET', str(error.exception))

    def test_zero_policy_rejects_new_finding_and_secrets(self):
        evidence, _ = fixture()
        self.assertTrue(self.check(evidence, budget.zero_policy())['qualified'])
        evidence['findings'] = [finding()]
        with self.assertRaisesRegex(ValueError, 'blocking'):
            self.check(evidence, budget.zero_policy())
        evidence['findings'] = []
        evidence['secrets'] = 1
        with self.assertRaisesRegex(ValueError, 'secret'):
            self.check(evidence, budget.zero_policy())

    def test_scan_entrypoint_enforces_budget_and_retains_private_evidence(self):
        # Executable seeded scanner only: NOT actual image/Trivy qualification.
        root = Path(__file__).resolve().parents[1]
        for mode in ('clean', 'vulnerability', 'secret', 'scanner-failure'):
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as directory:
                work = Path(directory)
                image = work / 'image.tar'
                config = json.dumps({'config': {'Labels': {
                    'org.craftmax.qualification.base': budget.BASE}}}).encode()
                with tarfile.open(image, 'w') as archive:
                    for name, data in [('manifest.json', b'[{"Config":"config.json"}]'),
                                       ('config.json', config)]:
                        info = tarfile.TarInfo(name)
                        info.size = len(data)
                        archive.addfile(info, io.BytesIO(data))
                report = report_fixture()
                report['Metadata']['ImageID'] = budget.archive_identity(image)
                if mode != 'vulnerability':
                    report['Results'][0]['Vulnerabilities'] = []
                if mode == 'secret':
                    report['Results'][0]['Secrets'] = [{'Match': 'DO-NOT-REFLECT'}]
                (work / 'report.json').write_text(json.dumps(report))
                scanner = work / 'trivy-seeded'
                scanner.write_text('#!' + sys.executable + '\n' + '''import datetime as dt
import json
from pathlib import Path
import sys
if MODE == 'scanner-failure':
    print('DO-NOT-REFLECT', file=sys.stderr)
    sys.exit(7)
if '--version' in sys.argv:
    now = dt.datetime.now(dt.timezone.utc)
    db = {'Version': 2, 'UpdatedAt': (now-dt.timedelta(hours=1)).isoformat(),
          'DownloadedAt': (now-dt.timedelta(minutes=30)).isoformat(),
          'NextUpdate': (now+dt.timedelta(hours=12)).isoformat()}
    print(json.dumps({'Version': '0.77.0', 'VulnerabilityDB': db, 'JavaDB': db}))
else:
    print(Path(__file__).with_name('report.json').read_text())
'''.replace("MODE", repr(mode)))
                scanner.chmod(0o700)
                output = work / 'evidence.json'
                env = dict(os.environ, TRIVY=str(scanner), TRIVY_SEVERITY='LOW',
                           TRIVY_IGNORE_UNFIXED='true')
                result = subprocess.run([sys.executable, str(root / 'connector/security/scan.py'),
                    '--image', str(image), '--qualification-out', str(output),
                    '--cache-dir', str(work / 'cache')], env=env, capture_output=True)
                # The production baseline rejects an empty synthetic report:
                # all checked-in exceptions would be stale. Test the empty
                # zero-policy success separately through the explicit CLI.
                self.assertEqual(result.returncode, 1, result.stderr)
                if mode == 'clean':
                    zero = work / 'zero-policy.json'
                    zero.write_text(json.dumps(budget.zero_policy()))
                    direct = subprocess.run([sys.executable, str(root / 'scripts/qualification-budget.py'),
                        '--image', str(image), '--policy', str(zero), '--trivy', str(scanner),
                        '--cache-dir', str(work / 'cache'), '--out', str(work / 'zero-evidence.json')],
                        env=env, capture_output=True)
                    self.assertEqual(direct.returncode, 0, direct.stderr)
                self.assertNotIn(b'DO-NOT-REFLECT', result.stdout + result.stderr)
                if mode != 'scanner-failure':
                    evidence = json.loads(output.read_text())
                    self.assertEqual(evidence['provenance']['archive_sha256'], budget.digest(image))
                    self.assertEqual(output.stat().st_mode & 0o777, 0o600)
                    self.assertNotIn('DO-NOT-REFLECT', output.read_text())
                    # Evidence must not be replaced by a subsequent run.
                    again = subprocess.run([sys.executable, str(root / 'connector/security/scan.py'),
                        '--image', str(image), '--qualification-out', str(output),
                        '--cache-dir', str(work / 'cache')], env=env, capture_output=True)
                    self.assertEqual(again.returncode, 1)
                    self.assertEqual(json.loads(output.read_text()), evidence)

    def test_malformed_scan_is_unqualified(self):
        for report in ({}, {'SchemaVersion': 2, 'ArtifactType': 'filesystem'}):
            with self.assertRaises(ValueError):
                budget.classify(report)


if __name__ == '__main__':
    unittest.main()
