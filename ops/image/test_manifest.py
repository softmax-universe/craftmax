"""Archive-format fault tests; real docker-save roundtrip is in check.sh."""
import copy
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location('image_manifest', HERE/'manifest.py')
assert spec is not None and spec.loader is not None
manifest = importlib.util.module_from_spec(spec)
spec.loader.exec_module(manifest)
VERSION = json.loads((HERE/'version.json').read_text())


class ManifestTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.archive = self.root/'image.tar'
        self.output = self.root/'image.json'
        self.config: dict = dict(config=dict(User='10001:10001', Labels={
            'org.opencontainers.image.version': VERSION['version'],
            'io.craftmax.interface.version': VERSION['interfaceVersion'],
            'io.craftmax.scope': VERSION['scope'],
        }))
        self.save()

    def save(self, *, oci=False, duplicate=False, images=1, link=False, bad_path=False, bad_oci=False):
        raw = json.dumps(self.config).encode()
        name = ('blobs/sha256/' + manifest.digest(raw)[7:] if oci else manifest.digest(raw)[7:] + '.json')
        if bad_path:
            name = '../outside.json'
        entry = dict(Config=name, RepoTags=['mutable:tag'], Layers=[])
        files = [('manifest.json', json.dumps([entry] * images).encode()), (name, raw)]
        self.expected_id = manifest.digest(raw)
        if oci:
            image_raw = json.dumps(dict(schemaVersion=2, config=dict(
                digest='sha256:' + '0' * 64 if bad_oci else manifest.digest(raw), size=len(raw)))).encode()
            self.expected_id = manifest.digest(image_raw)
            files += [('blobs/sha256/' + self.expected_id[7:], image_raw),
                      ('index.json', json.dumps(dict(schemaVersion=2, manifests=[dict(
                          digest=self.expected_id, size=len(image_raw))])).encode())]
        with tarfile.open(self.archive, 'w') as archive:
            for path, data in files:
                info = tarfile.TarInfo(path)
                info.size = len(data)
                if link and path == name:
                    info.type = tarfile.SYMTYPE
                    info.linkname = '/etc/passwd'
                    info.size = 0
                archive.addfile(info, io.BytesIO(data))
                if duplicate and path == 'manifest.json':
                    archive.addfile(info, io.BytesIO(data))

    def create(self):
        return manifest.create(self.archive, self.output, HERE/'version.json')

    def test_classic_and_oci_config_paths_roundtrip(self):
        for oci in (False, True):
            with self.subTest(oci=oci):
                self.save(oci=oci)
                pin = self.create()
                image_id = manifest.verify(self.archive, self.output, pin)
                self.assertEqual(image_id, self.expected_id)
                value = json.loads(self.output.read_bytes())
                self.assertEqual(value['configSha256'], manifest.digest(json.dumps(self.config).encode()))
                self.output.unlink()

    def nested_index(self, *, bad_size=False, wrong_config=False, duplicate=False,
                     referrer=False, bad_subject=False, bad_referrer=False, extra_root=False):
        self.save(oci=True, bad_oci=wrong_config)
        files = {}
        with tarfile.open(self.archive) as archive:
            for member in archive:
                stream = archive.extractfile(member)
                assert stream is not None
                with stream:
                    files[member.name] = stream.read()
        child = json.loads(files['index.json'])['manifests'][0]
        child['mediaType'] = 'application/vnd.oci.image.manifest.v1+json'
        attestation = dict(schemaVersion=2, config=dict(digest='sha256:' + '0' * 64, size=0))
        attestation_raw = json.dumps(attestation).encode()
        attestation_id = manifest.digest(attestation_raw)
        files['blobs/sha256/' + attestation_id[7:]] = attestation_raw
        nested: dict = dict(schemaVersion=2, manifests=[child, dict(
            mediaType='application/vnd.oci.image.manifest.v1+json',
            digest=attestation_id, size=len(attestation_raw),
            platform=dict(os='unknown', architecture='unknown'))])
        if duplicate:
            nested['manifests'].append(child)
        raw = json.dumps(nested).encode()
        self.expected_id = manifest.digest(raw)
        files['blobs/sha256/' + self.expected_id[7:]] = raw
        index: dict = dict(schemaVersion=2, manifests=[dict(
            mediaType='application/vnd.oci.image.index.v1+json', digest=self.expected_id,
            size=len(raw) + int(bad_size))])
        if referrer:
            index['manifests'].append(dict(digest=attestation_id,
                size=len(attestation_raw) + int(bad_referrer),
                annotations={'io.containerd.manifest.subject':
                    'sha256:' + '0' * 64 if bad_subject else child['digest']}))
        if extra_root:
            index['manifests'].append(child)
        files['index.json'] = json.dumps(index).encode()
        with tarfile.open(self.archive, 'w') as archive:
            for name, data in files.items():
                info = tarfile.TarInfo(name)
                info.size = len(data)
                archive.addfile(info, io.BytesIO(data))

    def test_buildkit_attested_index_roundtrip(self):
        for referrer in (False, True):
            with self.subTest(referrer=referrer):
                self.nested_index(referrer=referrer)
                pin = self.create()
                self.assertEqual(manifest.verify(self.archive, self.output, pin), self.expected_id)
                self.output.unlink()

    def test_referrer_linkage_and_unique_root(self):
        for kwargs in (dict(referrer=True, bad_subject=True),
                       dict(referrer=True, bad_referrer=True), dict(extra_root=True)):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                self.nested_index(**kwargs)
                self.create()

    def test_nested_index_rejects_bad_chain_or_ambiguous_image(self):
        for kwargs in (dict(bad_size=True), dict(wrong_config=True), dict(duplicate=True)):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                self.nested_index(**kwargs)
                self.create()

    def test_refuses_manifest_overwrite(self):
        self.create()
        with self.assertRaises(FileExistsError):
            self.create()

    def test_oci_index_must_bind_exact_config(self):
        self.save(oci=True, bad_oci=True)
        with self.assertRaisesRegex(ValueError, 'inconsistent OCI'):
            self.create()

    def test_changed_archive_bytes_fail_even_with_same_config(self):
        pin = self.create()
        with self.archive.open('ab') as stream:
            stream.write(b'changed-layer-or-padding')
        with self.assertRaisesRegex(ValueError, 'archive differs'):
            manifest.verify(self.archive, self.output, pin)

    def test_changed_manifest_requires_separate_approval(self):
        pin = self.create()
        self.output.write_bytes(self.output.read_bytes() + b'\n')
        with self.assertRaisesRegex(ValueError, 'approved pin'):
            manifest.verify(self.archive, self.output, pin)

    def test_missing_or_malformed_pin(self):
        self.create()
        for pin in ('', 'mutable:tag', 'sha256:' + 'A' * 64):
            with self.subTest(pin=pin), self.assertRaises(ValueError):
                manifest.verify(self.archive, self.output, pin)

    def test_bad_metadata_archive_layouts(self):
        for save in (lambda: self.save(duplicate=True), lambda: self.save(images=2),
                     lambda: self.save(link=True), lambda: self.save(bad_path=True)):
            with self.subTest(save=save):
                save()
                with self.assertRaises(ValueError):
                    self.create()

    def test_wrong_version_or_user_fails(self):
        original = copy.deepcopy(self.config)
        for field, value in [('org.opencontainers.image.version', '999'),
                             ('io.craftmax.interface.version', '999'),
                             ('io.craftmax.scope', 'unreviewed')]:
            with self.subTest(field=field):
                self.config = copy.deepcopy(original)
                self.config['config']['Labels'][field] = value
                self.save()
                with self.assertRaises(ValueError):
                    self.create()
        self.config = copy.deepcopy(original)
        self.config['config']['User'] = '0'
        self.save()
        with self.assertRaises(ValueError):
            self.create()

    def test_oversized_metadata_fails(self):
        self.output.write_bytes(b' ' * (manifest.LIMIT + 1))
        with self.assertRaisesRegex(ValueError, 'too large'):
            manifest.verify(self.archive, self.output, 'sha256:' + '0' * 64)

    def test_unknown_or_boolean_format_version_fails(self):
        self.create()
        value = json.loads(self.output.read_bytes())
        for update in (dict(formatVersion=True), dict(extra='unsupported')):
            changed = dict(value, **update)
            raw = json.dumps(changed).encode()
            self.output.write_bytes(raw)
            with self.assertRaisesRegex(ValueError, 'unsupported'):
                manifest.verify(self.archive, self.output, manifest.digest(raw))

    def test_duplicate_json_keys_fail(self):
        raw = b'{"formatVersion":1,"formatVersion":1}'
        self.output.write_bytes(raw)
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            manifest.verify(self.archive, self.output, manifest.digest(raw))

    def test_cli_create_and_verify_and_redacted_failure(self):
        args = [sys.executable, str(HERE/'manifest.py')]
        common = ['--archive', str(self.archive), '--manifest', str(self.output)]
        result = subprocess.run(args + ['create'] + common, capture_output=True, text=True, check=True)
        pin = result.stdout.strip()
        verified = subprocess.run(args + ['verify'] + common + ['--pin', pin],
                                  capture_output=True, text=True, check=True)
        self.assertRegex(verified.stdout.strip(), r'^sha256:[0-9a-f]{64}$')
        failed = subprocess.run(args + ['verify'] + common + ['--pin', 'private-canary'],
                                capture_output=True, text=True)
        self.assertEqual(failed.returncode, 1)
        self.assertNotIn('private-canary', failed.stdout + failed.stderr)
        self.assertEqual(failed.stderr, 'local image manifest validation failed\n')


if __name__ == '__main__':
    unittest.main()
