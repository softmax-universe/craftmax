"""Offline safety regressions; these are not physical conformance evidence."""
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import tarfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('fabric_fixture', Path(__file__).with_name('fabric-server.py'))
assert spec is not None and spec.loader is not None
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)


class InstallCacheTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.payloads = {'server.jar': b'vanilla', 'fabric-server-launch.jar': b'launcher',
                         'libraries/loader.jar': b'loader', 'libraries/asm.jar': b'asm'}
        self.pins = {rel: fixture.hashlib.sha256(data).hexdigest() for rel, data in self.payloads.items()}
        for name, value in [('CACHE', self.root / 'cache'), ('STATE', self.root),
                            ('SERVER', self.root / 'run/fabric'), ('FABRIC_FILES', self.pins)]:
            patcher = patch.object(fixture, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.cache = fixture.CACHE / 'fabric-downloads'
        self.cache.mkdir(parents=True)

    def seed(self):
        for rel, data in self.payloads.items():
            (self.cache / (self.pins[rel] + '.jar')).write_bytes(data)

    def test_cached_install_skips_all_network_and_installer_and_copies(self):
        self.seed()
        with patch.object(fixture.urllib.request, 'urlopen', side_effect=AssertionError('network')), \
             patch.object(fixture.subprocess, 'run', side_effect=AssertionError('installer')):
            fixture.install_fabric('/unused/java')
            for rel, data in self.payloads.items():
                self.assertEqual((fixture.SERVER / rel).read_bytes(), data)
            (fixture.SERVER / 'server.jar').write_bytes(b'fixture mutation')
            self.assertEqual((self.cache / (self.pins['server.jar'] + '.jar')).read_bytes(), b'vanilla')
            # A second fresh RUN is independent of the first fixture's state.
            with patch.object(fixture, 'SERVER', self.root / 'second/fabric'):
                fixture.install_fabric('/unused/java')
                self.assertEqual((fixture.SERVER / 'server.jar').read_bytes(), b'vanilla')

    def test_cached_up_never_downloads_or_runs_installer(self):
        self.seed()
        adapter = self.root / 'craftmax-fabric-adapter.jar'
        adapter.write_bytes(b'adapter')
        adapter.with_name('craftmax-fabric-protection-fixture.jar').write_bytes(b'protection')
        pins = {}
        for name in ('api', 'proxy'):
            data = name.encode()
            sha = fixture.hashlib.sha256(data).hexdigest()
            pins[name] = ('https://unused.invalid/' + name, sha)
            (self.cache / (sha + '.jar')).write_bytes(data)
        with patch.object(fixture, 'PINS', pins), \
             patch.object(fixture, 'PROXY', self.root / 'proxy'), \
             patch.dict(os.environ, {'ADAPTER_JAR': str(adapter), 'JAVA': '/unused/java', 'BIND': '127.0.0.1'}), \
             patch.object(fixture, 'process', return_value=None), \
             patch.object(fixture, 'listening', side_effect=[False]*4 + [True]*4), \
             patch.object(fixture.urllib.request, 'urlopen', side_effect=AssertionError('network')), \
             patch.object(fixture.subprocess, 'run', side_effect=AssertionError('installer')), \
             patch.object(fixture, 'launch') as launch, patch('sys.stdout', new_callable=io.StringIO):
            launch.return_value.poll.return_value = None
            fixture.up()
            self.assertEqual(launch.call_count, 2)
        self.assertEqual((fixture.SERVER / 'server.jar').read_bytes(), b'vanilla')

    def test_each_corrupt_cache_entry_fails_closed_before_network_or_seed(self):
        for rel in self.pins:
            with self.subTest(rel=rel):
                self.seed()
                (self.cache / (self.pins[rel] + '.jar')).write_bytes(b'corrupt')
                with patch.object(fixture, 'download') as download, \
                     patch.object(fixture.subprocess, 'run') as run:
                    with self.assertRaisesRegex(RuntimeError, 'checksum mismatch in cache'):
                        fixture.install_fabric('/unused/java')
                    download.assert_not_called()
                    run.assert_not_called()
                self.assertFalse(fixture.SERVER.exists())

    def install_output(self, *args, **kwargs):
        self.assertIn('-downloadMinecraft', args[0])
        stage = Path(kwargs['cwd'])
        self.assertNotEqual(stage, fixture.SERVER)
        for rel, data in self.payloads.items():
            target = stage / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)

    def test_cold_install_verifies_and_populates_cache_then_reuses_offline(self):
        with patch.object(fixture, 'download', return_value=self.root / 'installer.jar') as download, \
             patch.object(fixture, 'normalize_launcher'), \
             patch.object(fixture.subprocess, 'run', side_effect=self.install_output) as run:
            fixture.install_fabric('/java')
            download.assert_called_once_with('installer')
            run.assert_called_once()
        self.test_cached_install_skips_all_network_and_installer_and_copies()
        self.assertEqual(list(self.cache.glob('.fabric-install-*')), [])

    def test_partial_cache_seeds_staging_before_installer(self):
        self.seed()
        (self.cache / (self.pins['libraries/asm.jar'] + '.jar')).unlink()
        def install(*args, **kwargs):
            stage = Path(kwargs['cwd'])
            self.assertEqual((stage / 'server.jar').read_bytes(), b'vanilla')
            self.assertEqual((stage / 'libraries/loader.jar').read_bytes(), b'loader')
            self.install_output(*args, **kwargs)
        with patch.object(fixture, 'download', return_value=self.root / 'installer.jar'), \
             patch.object(fixture, 'normalize_launcher'), \
             patch.object(fixture.subprocess, 'run', side_effect=install):
            fixture.install_fabric('/java')
        self.assertEqual((fixture.SERVER / 'libraries/asm.jar').read_bytes(), b'asm')

    def test_installer_failure_leaves_no_published_cache_or_fixture(self):
        with patch.object(fixture, 'download', return_value=self.root / 'installer.jar'), \
             patch.object(fixture.subprocess, 'run', side_effect=subprocess.TimeoutExpired('installer', 180)):
            with self.assertRaises(subprocess.TimeoutExpired):
                fixture.install_fabric('/java')
        self.assertEqual(list(self.cache.glob('*.jar')), [])
        self.assertFalse(fixture.SERVER.exists())
        self.assertEqual(list(self.cache.glob('.fabric-install-*')), [])

    def test_bad_installer_output_is_not_published_or_seeded(self):
        def corrupt(*args, **kwargs):
            self.install_output(*args, **kwargs)
            (Path(kwargs['cwd']) / 'server.jar').write_bytes(b'bad download')
        with patch.object(fixture, 'download', return_value=self.root / 'installer.jar'), \
             patch.object(fixture, 'normalize_launcher'), \
             patch.object(fixture.subprocess, 'run', side_effect=corrupt):
            with self.assertRaisesRegex(RuntimeError, 'installed Fabric checksum mismatch'):
                fixture.install_fabric('/java')
        self.assertEqual(list(self.cache.glob('*.jar')), [])
        self.assertFalse(fixture.SERVER.exists())
        self.assertEqual(list(self.cache.glob('.fabric-install-*')), [])

    def test_launcher_normalization_is_timestamp_independent(self):
        import zipfile
        outputs = []
        for year in (2000, 2026):
            path = self.root / f'launcher-{year}.jar'
            with zipfile.ZipFile(path, 'w') as archive:
                for name in ('fabric-server-launch.properties', 'META-INF/MANIFEST.MF'):
                    archive.writestr(zipfile.ZipInfo(name, (year, 2, 1, 0, 0, 0)), b'content')
            fixture.normalize_launcher(path)
            outputs.append(path.read_bytes())
        self.assertEqual(*outputs)


class WorldTests(unittest.TestCase):
    def test_presets_and_seed(self):
        for preset in [None, 'flat', 'populated']:
            with self.subTest(preset=preset), patch.dict(os.environ, {} if preset is None else {'CRAFTMAX_WORLD_PRESET': preset}, clear=True):
                props = fixture.world_properties()
                populated = preset == 'populated'
                self.assertEqual(props['level-type'], 'minecraft\\:normal' if populated else 'minecraft\\:flat')
                self.assertEqual(props['generate-structures'], str(populated).lower())
                self.assertEqual('generator-settings' in props, not populated)
                self.assertEqual(str(props['level-seed']), fixture.POPULATED_SEED if populated else '1')
        with patch.dict(os.environ, {'CRAFTMAX_WORLD_PRESET': 'populated', 'CRAFTMAX_WORLD_SEED': '-42'}, clear=True):
            self.assertEqual(fixture.world_properties()['level-seed'], '-42')
        for env in [{'CRAFTMAX_WORLD_PRESET': 'typo'}, {'CRAFTMAX_WORLD_PRESET': 'populated', 'CRAFTMAX_WORLD_SEED': '1\nfoo=true'}]:
            with patch.dict(os.environ, env, clear=True), self.assertRaises(RuntimeError):
                fixture.world_properties()

    def test_snapshot_overrides_flat_and_does_not_override_seed(self):
        with patch.dict(os.environ, {'CRAFTMAX_WORLD_PRESET': 'flat', 'CRAFTMAX_WORLD_SNAPSHOT': '/backup/world', 'CRAFTMAX_WORLD_SEED': '123'}, clear=True):
            self.assertEqual(fixture.world_properties(), {'level-type': 'minecraft\\:normal', 'generate-structures': 'true'})

    def world(self, root):
        root.mkdir()
        (root / 'level.dat').write_bytes(b'original spawn and seed')
        (root / 'region').mkdir()
        (root / 'region/r.0.0.mca').write_bytes(b'buildings')
        (root / 'session.lock').write_bytes(b'stale')
        (root / 'region/session.lock').touch()
        return root

    def assert_import(self, source, dest):
        fixture.import_world(source, dest)
        self.assertEqual((dest / 'level.dat').read_bytes(), b'original spawn and seed')
        self.assertEqual((dest / 'region/r.0.0.mca').read_bytes(), b'buildings')
        self.assertEqual(list(dest.rglob('session.lock')), [])
        with self.assertRaisesRegex(RuntimeError, 'fresh world'):
            fixture.import_world(source, dest)

    def test_directory_copy_preserves_source_and_strips_locks(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = self.world(Path(tmp) / 'source')
            self.assert_import(source, Path(tmp) / 'server/world')
            self.assertEqual((source / 'session.lock').read_bytes(), b'stale')
            self.assertEqual((source / 'level.dat').read_bytes(), b'original spawn and seed')
            (Path(tmp) / 'server/world/level.dat').write_bytes(b'changed copy')
            self.assertEqual((source / 'level.dat').read_bytes(), b'original spawn and seed')

    def test_tar_import_root_and_wrapped_world(self):
        for extension in ['.tar', '.tar.gz']:
            for prefix in ['.', 'world', 'backup/server/world']:
                with self.subTest(extension=extension, prefix=prefix), tempfile.TemporaryDirectory() as tmp:
                    source = self.world(Path(tmp) / 'source')
                    archive = Path(tmp) / ('backup' + extension)
                    with tarfile.open(archive, 'w:gz' if extension == '.tar.gz' else 'w') as tar:
                        tar.add(source, arcname=prefix)
                    before = archive.read_bytes()
                    self.assert_import(archive, Path(tmp) / 'server/world')
                    self.assertEqual(archive.read_bytes(), before)

    def test_tar_rejects_traversal_links_and_devices_before_publish(self):
        for name, kind in [('../escape', tarfile.REGTYPE), ('/absolute', tarfile.REGTYPE),
                           ('world/../../escape', tarfile.REGTYPE), ('world/link', tarfile.SYMTYPE),
                           ('world/hard', tarfile.LNKTYPE), ('world/device', tarfile.CHRTYPE)]:
            with self.subTest(name=name), tempfile.TemporaryDirectory() as tmp:
                archive = Path(tmp) / 'bad.tar'
                with tarfile.open(archive, 'w') as tar:
                    member = tarfile.TarInfo(name)
                    member.type = kind
                    member.linkname = '../../escape'
                    tar.addfile(member)
                dest = Path(tmp) / 'server/world'
                with self.assertRaisesRegex(RuntimeError, 'unsafe'):
                    fixture.import_world(archive, dest)
                self.assertFalse(dest.exists())
                self.assertFalse((Path(tmp) / 'escape').exists())
                self.assertEqual(list(dest.parent.iterdir()), [])

    def test_directory_rejects_links_and_missing_level(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = self.world(Path(tmp) / 'source')
            (source / 'link').symlink_to(source / 'level.dat')
            with self.assertRaisesRegex(RuntimeError, 'unsafe'):
                fixture.import_world(source, Path(tmp) / 'server/world')
            (source / 'link').unlink()
            (source / 'level.dat').unlink()
            with self.assertRaisesRegex(RuntimeError, 'level.dat'):
                fixture.import_world(source, Path(tmp) / 'server/world')


class AreaCapTests(unittest.TestCase):
    """#821: creative L7 clears of 50x50 must not be sliced into 96-cell receipts."""

    def test_creative_defaults_to_625_cells_and_conformance_keeps_96(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop('CRAFTMAX_AREA_MAX_CELLS', None)
            self.assertEqual(fixture.area_max_cells_setting(True), '625')
            self.assertEqual(fixture.area_max_cells_setting(False), '96')

    def test_explicit_env_wins_and_is_validated(self):
        with patch.dict(os.environ, {'CRAFTMAX_AREA_MAX_CELLS': '2000'}):
            self.assertEqual(fixture.area_max_cells_setting(True), '2000')
            self.assertEqual(fixture.area_max_cells_setting(False), '2000')
        for bad in ('0', '2001', 'x', '-1'):
            with patch.dict(os.environ, {'CRAFTMAX_AREA_MAX_CELLS': bad}):
                with self.assertRaises(RuntimeError):
                    fixture.area_max_cells_setting(True)

    def test_env_command_exports_adapter_cap_for_companion(self):
        with tempfile.TemporaryDirectory() as tmp:
            state, server = Path(tmp), Path(tmp) / 'server'
            (server / 'config/craftmax').mkdir(parents=True)
            (server / 'config/craftmax/adapter.properties').write_text('port=1\narea-max-cells=625\n')
            (state / '.fabric-fixture').write_text('marker')
            (state / 'rcon.secret').write_text('s')
            (state / 'adapter.token').write_text('t')
            (state / 'ports.json').write_text('{"ADAPTER_PORT": 1}')
            out = io.StringIO()
            with patch.object(fixture, 'STATE', state), patch.object(fixture, 'SERVER', server), \
                 patch.object(fixture.sys, 'argv', ['fabric-server.py', 'env']), patch('sys.stdout', out):
                fixture.run_command()
            self.assertIn('CRAFTMAX_AREA_MAX_CELLS=625', out.getvalue())


class FixtureTests(unittest.TestCase):
    def test_darwin_preflight_does_not_require_linux_pidfds(self):
        with patch.object(fixture.sys, 'platform', 'darwin'):
            fixture.require_pidfds()

    def test_darwin_owned_child_stops_before_record_removal(self):
        # Exercises the portable path on a real child, even on Linux CI.
        with tempfile.TemporaryDirectory() as tmp, patch.object(fixture, 'STATE', Path(tmp)), \
             patch.object(fixture.sys, 'platform', 'darwin'):
            child = fixture.launch('fabric', [sys.executable, '-c', 'import time; time.sleep(60)'], tmp)
            try:
                fixture.stop()
                child.wait(timeout=5)
                self.assertEqual(child.returncode, -fixture.signal.SIGTERM)
                self.assertFalse((Path(tmp) / 'fabric.pid').exists())
            finally:
                if child.poll() is None:
                    child.kill()
                child.wait(timeout=5)

    def test_darwin_refuses_replaced_identity_before_signal(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(fixture, 'STATE', Path(tmp)):
            record = Path(tmp) / 'fabric.pid'
            record.write_text(json.dumps({'pid': 1234, 'identity': 'owned'}))
            with patch.object(fixture, 'alive', return_value=True), \
                 patch.object(fixture, 'identity', return_value='replacement'), \
                 patch.object(fixture.os, 'kill') as kill:
                with self.assertRaisesRegex(RuntimeError, 'custody lost'):
                    fixture.stop_darwin('fabric', 1234)
                kill.assert_not_called()
            self.assertTrue(record.exists())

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

    def test_up_installs_separate_protection_jar_and_disposable_claim_policy(self):
        for profile, override, expected in [('conformance', None, 'false'),
                                             ('creative-sandbox', None, 'true'),
                                             ('creative-sandbox', 'off', 'false')]:
            env = dict(os.environ)
            env['CRAFTMAX_FABRIC_PROFILE'] = profile
            env.pop('CRAFTMAX_AWAY_WORK', None)
            if override is not None:
                env['CRAFTMAX_AWAY_WORK'] = override
            with self.subTest(profile=profile, override=override), patch.dict(os.environ, env, clear=True):
                self.check_up_configuration(profile, expected)

    def check_up_configuration(self, profile, away_default):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            adapter = state / 'craftmax-fabric-adapter.jar'
            protection = state / 'craftmax-fabric-protection-fixture.jar'
            api = state / 'api.jar'
            adapter.write_bytes(b'adapter')
            protection.write_bytes(b'fixture')
            api.write_bytes(b'api')
            with patch.object(fixture, 'STATE', state), patch.object(fixture, 'SERVER', state / 'fabric'), \
                 patch.object(fixture, 'PROXY', state / 'proxy'), \
                 patch.dict(os.environ, {'ADAPTER_JAR': str(adapter), 'JAVA': '/fixture/java', 'BIND': '127.0.0.1'}), \
                 patch.object(fixture, 'process', return_value=None), \
                 patch.object(fixture, 'listening', side_effect=[False]*4 + [True]*4), \
                 patch.object(fixture, 'download', return_value=api), \
                 patch.object(fixture, 'install_fabric'), \
                 patch.object(fixture.subprocess, 'run'), patch.object(fixture, 'launch') as launch, \
                 patch('sys.stdout', new_callable=io.StringIO) as output:
                launch.return_value.poll.return_value = None
                fixture.up()
            mods = state / 'fabric/mods'
            self.assertEqual((mods / adapter.name).read_bytes(), b'adapter')
            self.assertEqual((mods / protection.name).read_bytes(), b'fixture')
            self.assertEqual((mods / 'fabric-api.jar').read_bytes(), b'api')
            self.assertIn('max-tick-time=-1\n', (state / 'fabric/server.properties').read_text())
            properties = (state / 'fabric/config/craftmax/adapter.properties').read_text()
            claims = 'false' if profile == 'creative-sandbox' else 'true'
            self.assertIn(f'enforce-claims={claims}\n', properties)
            self.assertIn(f'demo-overlapping-claims={claims}\n', properties)
            self.assertIn(f'away-work-default={away_default}\n', properties)
            self.assertIn('bind=127.0.0.1\n', properties)
            proxy_command = launch.call_args_list[1].args[1]
            self.assertEqual(proxy_command[proxy_command.index('--backend-version') + 1], '"26.4"',
                             'ViaProxy parses CLI values as YAML; preserve the version as a string')
            self.assertIn('--backend-address', proxy_command)
            self.assertEqual(proxy_command[proxy_command.index('--frontend-online-mode') + 1], 'false')
            self.assertNotIn('--target-version', proxy_command)
            self.assertNotIn('--target-address', proxy_command)
            self.assertNotIn('--proxy-online-mode', proxy_command)
            self.assertIn('--compression-threshold=-1', proxy_command,
                          'ViaProxy requires equals syntax for negative values; avoid compression/login auto-read race')
            for name in ['adapter.token', 'rcon.secret']:
                self.assertEqual((state / name).stat().st_mode & 0o777, 0o600)
                self.assertNotIn((state / name).read_text(), output.getvalue())

    def _up_properties(self, env):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            for name, data in [('craftmax-fabric-adapter.jar', b'a'), ('craftmax-fabric-protection-fixture.jar', b'f'), ('api.jar', b'p')]:
                (state / name).write_bytes(data)
            base = {'ADAPTER_JAR': str(state / 'craftmax-fabric-adapter.jar'), 'JAVA': '/fixture/java', 'BIND': '127.0.0.1'}
            with patch.object(fixture, 'STATE', state), patch.object(fixture, 'SERVER', state / 'fabric'), \
                 patch.object(fixture, 'PROXY', state / 'proxy'), \
                 patch.dict(os.environ, {**base, **env}), \
                 patch.object(fixture, 'process', return_value=None), \
                 patch.object(fixture, 'listening', side_effect=[False]*4 + [True]*4), \
                 patch.object(fixture, 'download', return_value=state / 'api.jar'), \
                 patch.object(fixture, 'install_fabric'), \
                 patch.object(fixture.subprocess, 'run'), patch.object(fixture, 'launch') as launch, \
                 patch('sys.stdout', new_callable=io.StringIO):
                launch.return_value.poll.return_value = None
                fixture.up()
            return (state / 'fabric/config/craftmax/adapter.properties').read_text()

    def test_helper_cap_defaults_to_one_for_conformance_and_eight_for_creative_demo(self):
        self.assertIn('max-helpers-per-owner=1\n', self._up_properties({}))
        self.assertIn('max-helpers-per-owner=8\n', self._up_properties({'CRAFTMAX_FABRIC_PROFILE': 'creative-sandbox'}))

    def test_creative_claim_radius_is_configurable_but_conformance_is_fixed(self):
        self.assertIn('claim-radius=64\n', self._up_properties({'CRAFTMAX_FABRIC_PROFILE': 'creative-sandbox'}))
        self.assertIn('claim-radius=128\n', self._up_properties(
            {'CRAFTMAX_FABRIC_PROFILE': 'creative-sandbox', 'CRAFTMAX_CLAIM_RADIUS': '128'}))
        self.assertIn('claim-radius=8\n', self._up_properties({'CRAFTMAX_CLAIM_RADIUS': '128'}))
        self.assertIn('profile=creative-sandbox\n', self._up_properties({'CRAFTMAX_FABRIC_PROFILE': 'creative-sandbox'}))
        for invalid in ('0', '7', '4097', 'bad', '-1', '1.5'):
            with self.subTest(radius=invalid), self.assertRaisesRegex(RuntimeError, 'CRAFTMAX_CLAIM_RADIUS'):
                self._up_properties({'CRAFTMAX_FABRIC_PROFILE': 'creative-sandbox', 'CRAFTMAX_CLAIM_RADIUS': invalid})

    def test_explicit_helper_cap_wins_and_invalid_cap_fails_closed(self):
        self.assertIn('max-helpers-per-owner=1\n', self._up_properties(
            {'CRAFTMAX_FABRIC_PROFILE': 'creative-sandbox', 'CRAFTMAX_MAX_HELPERS_PER_OWNER': '1'}))
        self.assertIn('max-helpers-per-owner=2\n', self._up_properties({'CRAFTMAX_MAX_HELPERS_PER_OWNER': '2'}))
        with self.assertRaisesRegex(RuntimeError, 'positive integer'):
            self._up_properties({'CRAFTMAX_MAX_HELPERS_PER_OWNER': '0'})

    def test_flightdeck_spawn_requires_exact_opt_in(self):
        self.assertIn('flightdeck-spawn=false\n', self._up_properties({'CRAFTMAX_DECK_SPAWN': 'true'}))
        self.assertIn('flightdeck-spawn=true\n', self._up_properties({'CRAFTMAX_DECK_SPAWN': '1'}))

    def test_unmarked_server_is_never_adopted_or_wiped(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            server = state / 'fabric'
            server.mkdir()
            sentinel = server / 'existing-world'
            sentinel.write_bytes(b'preserve')
            with patch.object(fixture, 'STATE', state), patch.object(fixture, 'SERVER', server), \
                 patch.object(fixture, 'PROXY', state / 'proxy'), patch.object(sys, 'argv', ['fixture', 'wipe']):
                with self.assertRaisesRegex(RuntimeError, 'unmarked'):
                    fixture.main()
            self.assertEqual(sentinel.read_bytes(), b'preserve')

    def test_stopped_process_record_is_ignored(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(fixture, 'STATE', Path(tmp)):
            (Path(tmp) / 'fabric.pid').write_text(json.dumps({'pid': 123, 'identity': 'old'}))
            with patch.object(fixture, 'alive', return_value=False):
                self.assertIsNone(fixture.process('fabric'))

    def test_owned_child_is_stopped_before_record_removal(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(fixture, 'STATE', Path(tmp)):
            child = fixture.launch('fabric', [sys.executable, '-c', 'import time; time.sleep(60)'], tmp)
            send_signal = fixture.signal.pidfd_send_signal
            unlink = Path.unlink
            signals = []

            def signalled(fd, sig):
                self.assertTrue((Path(tmp) / 'fabric.pid').exists(), 'custody must survive until exit')
                signals.append(sig)
                return send_signal(fd, sig)

            def removed(path, *args, **kwargs):
                if path.name == 'fabric.pid':
                    self.assertFalse(fixture.alive(child.pid), 'record removal must follow confirmed exit')
                return unlink(path, *args, **kwargs)

            try:
                self.assertEqual(fixture.process('fabric'), child.pid)
                with patch.object(fixture.signal, 'pidfd_send_signal', side_effect=signalled), patch.object(Path, 'unlink', removed):
                    fixture.stop()
                self.assertEqual(signals, [fixture.signal.SIGTERM])
                child.wait(timeout=5)
                self.assertFalse(fixture.alive(child.pid))
                self.assertFalse((Path(tmp) / 'fabric.pid').exists())
            finally:
                if child.poll() is None:
                    child.kill()
                child.wait(timeout=5)

    def test_supervisor_allows_both_resistant_fixtures_to_escalate(self):
        import time
        root = Path(__file__).resolve().parent.parent
        with tempfile.TemporaryDirectory() as tmp, patch.object(fixture, 'STATE', Path(tmp)):
            children = []
            other = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(180)'])
            try:
                for name in ['proxy', 'fabric']:
                    ready = Path(tmp) / (name + '.ready')
                    source = ('import signal,time; from pathlib import Path; '
                              'signal.signal(signal.SIGTERM, signal.SIG_IGN); '
                              f'Path({str(ready)!r}).touch(); time.sleep(180)')
                    children.append(fixture.launch(name, [sys.executable, '-c', source], tmp))
                    deadline = time.monotonic() + 5
                    while not ready.exists() and time.monotonic() < deadline:
                        time.sleep(.01)
                    self.assertTrue(ready.exists())
                shutdown = ('import importlib.util; from pathlib import Path; '
                            f's=importlib.util.spec_from_file_location("fixture", {str(root / "demo/fabric-server.py")!r}); '
                            'm=importlib.util.module_from_spec(s); s.loader.exec_module(m); '
                            f'm.STATE=Path({tmp!r}); m.stop()')
                config = {'worker': {'file': 'node', 'args': ['-e', 'process.exit(0)']},
                          'shutdown': {'file': sys.executable, 'args': ['-c', shutdown]}, 'grace': 10}
                program = (f'import {{supervise}} from {json.dumps((root / "demo/verify-supervisor.mjs").as_uri())}; '
                           f'await supervise({json.dumps(config)});')
                result = subprocess.run(['node', '--input-type=module', '-e', program],
                                        capture_output=True, text=True, timeout=125)
                self.assertEqual(result.returncode, 0, result.stderr)
                for child in children:
                    child.wait(timeout=5)
                    self.assertEqual(child.returncode, -fixture.signal.SIGKILL)
                self.assertIsNone(other.poll(), 'unrelated fixture must survive')
                self.assertFalse(list(Path(tmp).glob('*.pid')))
            finally:
                for child in children + [other]:
                    if child.poll() is None:
                        child.kill()
                    child.wait(timeout=5)

    def test_pid_reuse_after_term_never_signals_replacement(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(fixture, 'STATE', Path(tmp)):
            record = Path(tmp) / 'fabric.pid'
            record.write_text(json.dumps({'pid': 1234, 'identity': 'owned'}))
            with patch.object(fixture, 'process', side_effect=[None, 1234]), \
                 patch.object(fixture.os, 'pidfd_open', return_value=99), \
                 patch.object(fixture, 'identity', return_value='owned') as identity, \
                 patch.object(fixture, 'alive', return_value=True), \
                 patch.object(fixture.os, 'kill') as numeric_signal, \
                 patch.object(fixture.os, 'close') as close, \
                 patch.object(fixture.select, 'select', side_effect=[([], [], []), ([99], [], [])]), \
                 patch.object(fixture.signal, 'pidfd_send_signal') as send:
                # The stable owned handle exits after TERM; numeric PID now refers
                # to a different, live process. Escalation must not use that PID.
                def terminated(fd, sig):
                    self.assertTrue(record.exists())
                    identity.return_value = 'replacement'
                send.side_effect = terminated
                fixture.stop()
                send.assert_called_once_with(99, fixture.signal.SIGTERM)
                numeric_signal.assert_not_called()
                close.assert_called_once_with(99)
            self.assertFalse(record.exists())

    def test_reuse_before_handle_validation_retains_custody_and_refuses_signal(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(fixture, 'STATE', Path(tmp)):
            record = Path(tmp) / 'fabric.pid'
            record.write_text(json.dumps({'pid': 1234, 'identity': 'owned'}))
            with patch.object(fixture, 'process', side_effect=[None, 1234]), \
                 patch.object(fixture.os, 'pidfd_open', return_value=99), \
                 patch.object(fixture, 'identity', return_value='replacement'), \
                 patch.object(fixture.os, 'close') as close, \
                 patch.object(fixture.select, 'select', return_value=([], [], [])), \
                 patch.object(fixture.signal, 'pidfd_send_signal') as send:
                with self.assertRaisesRegex(RuntimeError, 'custody lost'):
                    fixture.stop()
                send.assert_not_called()
                close.assert_called_once_with(99)
            self.assertTrue(record.exists())

    def test_pid_record_failure_reaps_new_child(self):
        children = []
        popen = subprocess.Popen

        def started(*args, **kwargs):
            child = popen(*args, **kwargs)
            if args[0][0] == sys.executable:
                children.append(child)
            return child

        with tempfile.TemporaryDirectory() as tmp, patch.object(fixture, 'STATE', Path(tmp)):
            try:
                with patch.object(fixture.subprocess, 'Popen', side_effect=started), patch.object(Path, 'write_text', side_effect=OSError('record unavailable')):
                    with self.assertRaisesRegex(OSError, 'record unavailable'):
                        fixture.launch('fabric', [sys.executable, '-c', 'import time; time.sleep(60)'], tmp)
                self.assertEqual(len(children), 1)
                self.assertIsNotNone(children[0].returncode, 'launch must reap the orphan before raising')
                self.assertFalse((Path(tmp) / 'fabric.pid').exists())
            finally:
                for child in children:
                    if child.poll() is None:
                        child.kill()
                    child.wait(timeout=5)


if __name__ == '__main__':
    unittest.main()
