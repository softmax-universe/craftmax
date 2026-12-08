"""Offline safety regressions; these are not physical conformance evidence."""
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('fabric_fixture', Path(__file__).with_name('fabric-server.py'))
assert spec is not None and spec.loader is not None
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)


class FixtureTests(unittest.TestCase):
    def test_default_ports_are_distinct(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(len(set(fixture.ports().values())), 4)

    def test_duplicate_ports_refused(self):
        with patch.dict(os.environ, {'MC_PORT': '25866', 'FABRIC_MC_PORT': '25866'}):
            with self.assertRaisesRegex(RuntimeError, 'distinct'):
                fixture.ports()

    def test_non_loopback_refused_before_download(self):
        with patch.dict(os.environ, {'BIND': '0.0.0.0'}), patch.object(fixture, 'download') as download:
            with self.assertRaisesRegex(RuntimeError, 'loopback-only'):
                fixture.up()
            download.assert_not_called()

    def test_cached_checksum_is_rechecked(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(fixture, 'CACHE', Path(tmp)):
            target = Path(tmp) / 'fabric-downloads' / (fixture.PINS['api'][1] + '.jar')
            target.parent.mkdir()
            target.write_bytes(b'corrupt')
            with self.assertRaisesRegex(RuntimeError, 'checksum mismatch in cache'):
                fixture.download('api')

    def test_recycled_pid_refuses_signalling(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(fixture, 'STATE', Path(tmp)):
            (Path(tmp) / 'fabric.pid').write_text(json.dumps({'pid': os.getpid(), 'identity': 'wrong process'}))
            with self.assertRaisesRegex(RuntimeError, 'custody lost'):
                fixture.process('fabric')

    def test_concurrent_cache_writers_own_separate_temporary_files(self):
        payload = b'verified fixture artifact'
        expected = fixture.hashlib.sha256(payload).hexdigest()
        pins = {'api': ('https://fixture.invalid/api.jar', expected)}
        with tempfile.TemporaryDirectory() as tmp, patch.object(fixture, 'CACHE', Path(tmp)), patch.object(fixture, 'PINS', pins):
            seen = []
            def response(*args, **kwargs):
                partials = set((Path(tmp) / 'fabric-downloads').glob('*.part'))
                seen.append(partials)
                if len(seen) == 1:
                    fixture.download('api')
                return io.BytesIO(payload)
            with patch.object(fixture.urllib.request, 'urlopen', side_effect=response):
                target = fixture.download('api')
            self.assertEqual(target.read_bytes(), payload)
            self.assertEqual(len(seen[0]), 1)
            self.assertEqual(len(seen[1]), 2)
            self.assertTrue(seen[0] < seen[1])
            self.assertEqual(list(target.parent.glob('*.part')), [])

    def test_stopped_process_record_is_ignored(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(fixture, 'STATE', Path(tmp)):
            (Path(tmp) / 'fabric.pid').write_text(json.dumps({'pid': 123, 'identity': 'old'}))
            with patch.object(fixture, 'alive', return_value=False):
                self.assertIsNone(fixture.process('fabric'))


if __name__ == '__main__':
    unittest.main()
