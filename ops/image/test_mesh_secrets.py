"""Real-process offline/error tests. Fake engines NEVER count as image proof."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
spec = importlib.util.spec_from_file_location('mesh_secrets', HERE / 'mesh-secrets.py')
assert spec is not None and spec.loader is not None
proof = importlib.util.module_from_spec(spec)
spec.loader.exec_module(proof)


class MeshProof(unittest.TestCase):
    def cli(self, *args, env=None):
        result = subprocess.run([sys.executable, str(HERE / 'mesh-secrets.py'), *args],
                                cwd=ROOT, env=env, capture_output=True, timeout=45)
        self.assertEqual(result.stderr, b'')
        report = json.loads(result.stdout)
        # Canaries cannot be reconstructed from these reports: only SHA256 digests.
        self.assertEqual(len(report['canarySha256']), 2)
        self.assertTrue(all(len(h) == 64 for h in report['canarySha256']))
        for row in report['commands']:
            if row['argv'][0] == 'node':
                self.assertFalse(Path(row['argv'][-1]).exists(), 'scratch survived subprocess exit')
        return result.returncode, report

    def test_offline_real_authenticated_rotation_and_controls(self):
        code, report = self.cli('--offline')
        self.assertEqual(code, 2)
        self.assertEqual(report['status'], 'offline-only')
        self.assertIsNone(report['imageId'])
        self.assertEqual(report['controls'], {'seededLayerDetections': 2, 'seededLogDetections': 2})
        self.assertEqual(report['rotation']['authenticatedOld'], 1)
        self.assertEqual(report['rotation']['authenticatedNew'], 1)
        self.assertEqual(len(report['logs']), 2)
        self.assertTrue(all(row['leaks'] == 0 and row['bytes'] > 0 for row in report['logs']))

    def test_missing_engine_is_unavailable_not_pass(self):
        code, report = self.cli('--engine', '/nonexistent/mesh-proof-engine')
        self.assertEqual(code, 2)
        self.assertEqual(report['status'], 'unavailable')
        self.assertIsNone(report['imageId'])
        self.assertNotIn('layers', report)

    def test_engine_permission_failure_is_unavailable(self):
        code, report = self.cli('--engine', '/bin/false')
        self.assertEqual(code, 2)
        self.assertEqual(report['commands'][-1]['exit'], 1)
        self.assertEqual(report['status'], 'unavailable')

    def test_fixture_subprocess_failure_removes_secrets_and_suppresses_output(self):
        with tempfile.TemporaryDirectory() as temp:
            node = Path(temp) / 'node'
            node.write_text('#!/bin/sh\ncat "$2/old" >&2\nexit 7\n')
            node.chmod(0o700)
            env = dict(os.environ, PATH=temp + os.pathsep + os.environ['PATH'])
            code, report = self.cli('--offline', env=env)
            self.assertEqual(code, 1)
            self.assertEqual(report['status'], 'failed')
            self.assertEqual(report['commands'][-1]['exit'], 7)
            self.assertNotIn('rotation', report)

    def test_failed_build_and_inspect_cleanup_owned_tag(self):
        for fail_at in ['build', 'image inspect']:
            with self.subTest(fail_at=fail_at), tempfile.TemporaryDirectory() as temp:
                engine = Path(temp) / 'engine'
                engine.write_text('#!/usr/bin/env python3\nimport sys\na=" ".join(sys.argv[1:3])\n'
                                  'if sys.argv[1]=="build": sys.stdin.buffer.read()\n'
                                  f'if a.startswith({fail_at!r}): sys.exit(7)\n')
                engine.chmod(0o700)
                code, report = self.cli('--engine', str(engine))
                self.assertEqual(code, 1)
                self.assertEqual(report['status'], 'failed')
                self.assertEqual(report['commands'][-1]['argv'][1:4], ['image', 'rm', '-f'])
                self.assertTrue(report['cleanup']['engineResourcesRemoved'])

    def test_export_failure_removes_container_and_tag(self):
        # Real subprocess wrapper with an explicit synthetic clean scanner archive.
        with tempfile.TemporaryDirectory() as temp:
            archive = Path(temp) / 'test-image.tar'
            archive.write_bytes(proof.tar_bytes({
                'layer.tar': proof.tar_bytes({'clean': b'clean'}), 'config.json': b'{}',
                'manifest.json': b'[{"Config":"config.json","Layers":["layer.tar"]}]'}))
            engine = Path(temp) / 'engine'
            engine.write_text('#!/usr/bin/env python3\nimport sys\nfrom pathlib import Path\n'
                'a=sys.argv[1:]\n'
                'if a[0]=="build": sys.stdin.buffer.read()\n'
                'if a[:2]==["image","inspect"]: print("sha256:"+"a"*64)\n'
                f'if a[0]=="save": sys.stdout.buffer.write(Path({str(archive)!r}).read_bytes())\n'
                'if a[0]=="export": sys.exit(8)\n')
            engine.chmod(0o700)
            code, report = self.cli('--engine', str(engine))
            self.assertEqual(code, 1)
            self.assertEqual(report['status'], 'failed')
            self.assertEqual(report['commands'][-2]['argv'][1:3], ['rm', '-f'])
            self.assertEqual(report['commands'][-1]['argv'][1:4], ['image', 'rm', '-f'])
            self.assertTrue(report['cleanup']['engineResourcesRemoved'])

    def test_controls_fail_closed_when_scanner_misses_seed(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(proof, 'scan_image', return_value={}):
            with self.assertRaisesRegex(RuntimeError, 'layer control missed'):
                proof.controls(Path(temp), [b'disposable-test-only'])

    def test_log_control_fail_closed_when_stream_scanner_misses_seed(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(proof, 'scan_stream', return_value=None):
            with self.assertRaisesRegex(RuntimeError, 'log control missed'):
                proof.controls(Path(temp), [b'disposable-test-only'])


if __name__ == '__main__':
    unittest.main()
