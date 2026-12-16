"""Format/fault fixtures only; actual saved-image/Paper acceptance runs in CI."""
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import time
import unittest
from unittest.mock import patch

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location('qualifier', HERE / 'qualify_secrets.py')
assert spec and spec.loader
q = importlib.util.module_from_spec(spec)
spec.loader.exec_module(q)


def tar(entries):
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode='w') as archive:
        for name, data in entries.items():
            item = tarfile.TarInfo(name)
            item.size = len(data)
            archive.addfile(item, io.BytesIO(data))
    return out.getvalue()


class Qualification(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        self.old, self.new = self.dir / 'old', self.dir / 'new'
        self.values = [b'A' * 43, b'B' * 43]
        for path, value in zip((self.old, self.new), self.values):
            path.write_bytes(value + b'\n')
            path.chmod(0o600)
        self.archive = self.dir / 'image.tar'
        self.manifest = self.dir / 'image.json'
        self.capture = self.dir / 'capture'
        self.capture.mkdir()
        for name in q.CAPTURE_FILES:
            (self.capture / name).write_text('fixture\n')
        self.save_image()
        self.receipt = dict(schema=1, kind='owned-paper-mesh', status='passed',
            startedMs=(time.time()-60)*1000, finishedMs=time.time()*1000,
            canarySha256=[q.manifest.digest(v) for v in self.values],
            sourceSha256={name: q.sha(q.ROOT / name) for name in (
                'connector/index.mjs', 'connector/mesh.mjs', 'connector/credentials.mjs',
                'connector/paper/mesh.mjs', 'connector/paper/verify-mesh.mjs')})
        self.save_receipt()
        # Mock execution only in format tests; never call these physical proof.
        self.verifier = patch.object(q.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, b'{}', b''))
        self.verify_mock = self.verifier.start()
        self.addCleanup(self.verifier.stop)
        self.scanner = patch.object(q.generic, 'scan', return_value={'secrets': 0})
        self.scan_mock = self.scanner.start()
        self.addCleanup(self.scanner.stop)

    def save_image(self, config_leak=b'', lower_leak=b''):
        version = json.loads((HERE / 'version.json').read_text())
        config = dict(config=dict(User='10001:10001', Labels={
            'org.opencontainers.image.version': version['version'],
            'io.craftmax.interface.version': version['interfaceVersion'],
            'io.craftmax.scope': version['scope']}), history=[config_leak.decode()])
        raw = json.dumps(config).encode()
        name = q.manifest.digest(raw)[7:] + '.json'
        self.archive.write_bytes(tar({name: raw,
            'manifest.json': json.dumps([dict(Config=name, Layers=['one/layer.tar', 'two/layer.tar'])]).encode(),
            'one/layer.tar': tar({'removed': b'x'*65530 + lower_leak}),
            'two/layer.tar': tar({'.wh.removed': b'', 'clean': b'clean'})}))
        self.manifest.unlink(missing_ok=True)
        self.pin = q.manifest.create(self.archive, self.manifest, HERE / 'version.json')
        self.image_id = q.manifest.verify(self.archive, self.manifest, self.pin)

    def save_receipt(self):
        self.receipt['files'] = {name: q.sha(self.capture / name) for name in q.CAPTURE_FILES}
        raw = json.dumps(self.receipt).encode()
        (self.capture / 'qualification.json').write_bytes(raw)
        self.capture_pin = q.manifest.digest(raw)

    def run_qualify(self):
        return q.qualify(self.archive, self.manifest, self.pin, self.image_id,
                         self.capture, self.capture_pin, self.old, self.new)

    def test_clean_metadata_only_and_read_only(self):
        before = {p: p.read_bytes() for p in self.dir.rglob('*') if p.is_file()}
        result = self.run_qualify()
        self.assertEqual(result['status'], 'passed')
        self.assertEqual(result['image'], dict(layers=2, files=3, configs=1, leaks=0))
        self.assertEqual(self.scan_mock.call_count, 4)
        self.assertEqual(before, {p: p.read_bytes() for p in before})
        text = json.dumps(result)
        self.assertNotIn(str(self.dir), text)
        for value in self.values:
            self.assertNotIn(value.decode(), text)

    def test_config_and_deleted_layer_each_canary(self):
        for value in self.values:
            for field in ('config_leak', 'lower_leak'):
                with self.subTest(field=field), self.assertRaises(ValueError):
                    self.save_image(**{field: value})
                    self.run_qualify()

    def test_each_log_each_canary(self):
        for name in q.LOGS:
            for value in self.values:
                with self.subTest(name=name, value=value[:1]), self.assertRaises(ValueError):
                    path = self.capture / name
                    path.write_bytes(b'x'*65530 + value)
                    self.save_receipt()
                    self.run_qualify()
                path.write_text('fixture\n')

    def test_wrong_image_manifest_capture_canary_source_and_stale_identity(self):
        changes = [('pin', 'sha256:'+'0'*64), ('image_id', 'sha256:'+'0'*64),
                   ('capture_pin', 'sha256:'+'0'*64)]
        for attr, value in changes:
            original = getattr(self, attr)
            setattr(self, attr, value)
            with self.subTest(attr=attr), self.assertRaises(ValueError):
                self.run_qualify()
            setattr(self, attr, original)
        for key, value in [('canarySha256', []), ('sourceSha256', {}),
                           ('finishedMs', (time.time()-7200)*1000), ('status', 'failed'),
                           ('kind', 'synthetic-endpoint')]:
            original = self.receipt[key]
            self.receipt[key] = value
            self.save_receipt()
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.run_qualify()
            self.receipt[key] = original

    def test_missing_changed_empty_logs_and_failed_verifier(self):
        for name in q.CAPTURE_FILES:
            path = self.capture / name
            original = path.read_bytes()
            for raw in (None, b'', b'changed'):
                if raw is None:
                    path.unlink()
                else:
                    path.write_bytes(raw)
                with self.subTest(name=name, raw=raw), self.assertRaises((ValueError, OSError)):
                    self.run_qualify()
                path.write_bytes(original)
        self.verify_mock.return_value.returncode = 1
        with self.assertRaises(ValueError):
            self.run_qualify()

    def test_invalid_canary_permissions_symlink_duplicate_and_repository_path(self):
        self.old.chmod(0o644)
        with self.assertRaises(ValueError):
            self.run_qualify()
        self.old.chmod(0o600)
        original = self.old.read_bytes()
        self.old.write_bytes(self.new.read_bytes())
        with self.assertRaises(ValueError):
            self.run_qualify()
        self.old.unlink()
        self.old.symlink_to(self.new)
        with self.assertRaises(ValueError):
            self.run_qualify()
        self.old.unlink()
        self.old.write_bytes(original)
        with patch.object(q, 'ROOT', self.dir), self.assertRaises(ValueError):
            q.canary(self.new)

    def test_scanner_failure_and_input_mutation_fail_closed(self):
        self.scan_mock.side_effect = RuntimeError('sensitive diagnostic')
        with self.assertRaises(RuntimeError):
            self.run_qualify()
        def mutate(*args, **kwargs):
            (self.capture / 'paper.log').write_text('changed')
            return {'secrets': 0}
        self.scan_mock.side_effect = mutate
        with self.assertRaises(ValueError):
            self.run_qualify()

    def test_cli_suppresses_paths_values_and_argument_errors(self):
        self.verifier.stop()
        result = subprocess.run([sys.executable, str(HERE / 'qualify_secrets.py'),
                                 '--archive', str(self.old), '--bad', self.values[0].decode()],
                                capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn(str(self.dir), result.stdout + result.stderr)
        self.assertNotIn(self.values[0].decode(), result.stdout + result.stderr)


class GenericScanner(unittest.TestCase):
    def test_failure_malformed_output_and_findings(self):
        for code, raw in [(1, b'private'), (0, b'bad'), (0, b'{}'),
                          (0, b'{"SchemaVersion":2,"Results":[{"Secrets":[{}]}]}')]:
            with patch.object(q.generic.subprocess, 'run', return_value=subprocess.CompletedProcess([], code, raw, b'')):
                with self.subTest(raw=raw), self.assertRaises((ValueError, json.JSONDecodeError)):
                    q.generic.scan('image', image=True, secrets_only=True)


if __name__ == '__main__':
    unittest.main()
