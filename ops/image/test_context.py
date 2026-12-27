"""Build-input policy: exercise the real git index, not an ignored-file mock."""
import importlib.util
import io
import json
import os
import posixpath
import re
from pathlib import Path
import subprocess
import tarfile
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location('image_context', HERE/'context.py')
context = importlib.util.module_from_spec(spec)
spec.loader.exec_module(context)


class ContextTests(unittest.TestCase):
    def test_endpoint_authority_dependency_and_persistent_owner_root_are_packaged(self):
        self.assertIn('driver/src/text-authority.mjs', context.EXACT)
        dockerfile = (HERE/'Dockerfile').read_text()
        self.assertIn('COPY driver/src/schema.mjs driver/src/text-authority.mjs /app/driver/src/', dockerfile)
        self.assertIn('HOME=/state', dockerfile)
        self.assertIn('assert.equal(ownerTextRoot(),"/state/.craftmax-text-safety")', (HERE/'check.sh').read_text())

    def test_sdk_runtime_and_exports_are_packaged_without_development_payload(self):
        for name in ['package.json', 'src/client.mjs', 'src/schema.mjs', 'src/index.mjs']:
            self.assertIn('sdk/js/' + name, context.EXACT)
        self.assertFalse(context.allowed('sdk/js/test/client.test.mjs'))
        self.assertFalse(context.allowed('sdk/js/node_modules/ws/index.js'))
        self.assertFalse(context.allowed('sdk/js/src/secret.key'))
        dockerfile = (HERE/'Dockerfile').read_text()
        self.assertIn('COPY sdk/js/src/ /app/node_modules/@softmax/craftmax-client/src/', dockerfile)
        self.assertIn('COPY spec/ /app/node_modules/@softmax/craftmax-client/spec/', dockerfile)

    def test_documented_tmpfs_matches_authenticated_service_check(self):
        # The first check.sh run actually performs authenticated startup/actions.
        # Keep its writable mounts identical to the operator deployment example:
        # The service keeps adapter errors in an anonymous tempfile under /tmp,
        # independently of the service snapshot under /run/helper. A read-only root needs both.
        install = (HERE/'INSTALL.md').read_text()
        check = (HERE/'check.sh').read_text()
        deployment = install.split('    docker run ', 1)[1].split('provision --config', 1)[0]
        exercised = check.split('"$engine" run ', 1)[1].split('"$image-check"', 1)[0]
        mounts = lambda text: set(re.findall(r'--tmpfs\s+(\S+)', text))
        self.assertEqual(mounts(deployment), mounts(exercised))
        self.assertEqual(mounts(deployment), {
            '/tmp:rw,noexec,nosuid,mode=1777',
            '/run/helper:rw,noexec,nosuid,uid=10001,gid=10001,mode=0700',
        })

    def test_adapter_sources_are_packaged_without_other_crates_or_fixtures(self):
        for name in ['Cargo.toml', 'Cargo.lock',
                     'connector/runtime/minecraft-body.catalog.v1.sha256',
                     'connector/runtime/minecraft-body-surface/src/bin/craftmax-surface-peer.rs']:
            self.assertTrue(context.allowed(name), name)
        for name in ['connector/runtime/minecraft-body-surface/tests/conformance.rs',
                     'connector/runtime/minecraft-body-surface/src/secret.key',
                     'connector/runtime/guest-fixture/src/main.rs',
                     'connector/runtime/minecraft-native/Cargo.toml',
                     'examples/coglet-companion/Cargo.toml']:
            self.assertFalse(context.allowed(name), name)
        dockerfile = (HERE/'Dockerfile').read_text()
        runtime, verification = dockerfile.split('FROM runtime AS verification')
        self.assertNotIn('craftmax-surface-peer', runtime)
        self.assertIn('craftmax-surface-peer', verification)

    def test_village_policy_is_packaged_without_demo_host_or_model(self):
        self.assertIn('minds/village-director/dialogue.js', context.EXACT)
        for name in ['minds/village-director/index.js',
                     'minds/village-director/recordings/reply.json',
                     'examples/demo-village.mjs', 'examples/village-model.mjs']:
            self.assertFalse(context.allowed(name), name)

    def test_cogent_runtime_dependency_closure_is_in_real_archive(self):
        output = io.BytesIO()
        with patch.dict(os.environ, {'AIDE_SOURCE': ''}), patch.object(
                context.sys, 'stdout', SimpleNamespace(buffer=output)):
            context.main()
        with tarfile.open(fileobj=io.BytesIO(output.getvalue()), mode='r:gz') as archive:
            names = set(archive.getnames())
            # Assert actual entrypoints independently of the policy being tested.
            for name in ['package.json', 'gap-classifier.mjs', 'synthesizer.mjs',
                         'live-trial.mjs', 'library.mjs', 'adapter.mjs',
                         'sort-chests.js', 'homestead.js',
                         'mark-worksite.js', 'return-route.js', 'worksites.mjs',
                         'skill-index.mjs', 'verification.mjs',
                         'runner.mjs', 'schema.mjs', 'skill-sandbox.mjs',
                         'verification.mjs', 'skill-index.mjs',
                         'vendor/acorn.mjs', 'vendor/LICENSE', 'THIRD_PARTY_NOTICES.md']:
                with self.subTest(name=name):
                    self.assertIn('skills/cogent/' + name, context.EXACT)
                    self.assertIn('skills/cogent/' + name, names)
            cogent = {name for name in names if name.startswith('skills/cogent/')}
            self.assertEqual(cogent, {name for name in context.EXACT
                                      if name.startswith('skills/cogent/')})
            # Check transitive relative imports against the emitted payload, not
            # the checkout (which previously hid the missing Docker sources).
            for name in cogent:
                if not name.endswith(('.js', '.mjs')):
                    continue
                payload = archive.extractfile(name)
                assert payload is not None
                source = payload.read().decode()
                for dependency in re.findall(
                        r"^import\s+.*?\bfrom\s+['\"](\.[^'\"]+)['\"]", source, re.MULTILINE):
                    target = posixpath.normpath(posixpath.join(posixpath.dirname(name), dependency))
                    self.assertTrue(target in names, (name, dependency))
            # schema.mjs reads these contracts at runtime; package.json gives
            # the built-in .js policies their ESM semantics.
            self.assertIn('spec/v0.1/defs.json', names)
            self.assertIn('spec/v0.1/events/mc.state.json', names)
            package = archive.extractfile('skills/cogent/package.json')
            assert package is not None
            self.assertIn('"type": "module"', package.read().decode())

    def test_minecraft_catalog_dependency_closure_is_in_real_archive(self):
        output = io.BytesIO()
        with patch.object(context.sys, 'stdout', SimpleNamespace(buffer=output)):
            context.main()
        with tarfile.open(fileobj=io.BytesIO(output.getvalue()), mode='r:gz') as archive:
            names = set(archive.getnames())
            for name in ['driver/src/creative-build-job.mjs',
                         'connector/data/recipes-1.21.8.json', 'minds/crafting/plan.js',
                         'minds/design/index.js', 'minds/design/geometry.js']:
                self.assertIn(name, names)
                self.assertIn(name, context.EXACT)
            # Walk the actual entrypoint's static relative imports/re-exports,
            # including JSON imports, using only emitted bytes, never checkout.
            pending = ['connector/capability-catalog.mjs']
            visited = set()
            while pending:
                name = pending.pop()
                if name in visited or not name.endswith(('.js', '.mjs')):
                    continue
                visited.add(name)
                payload = archive.extractfile(name)
                assert payload is not None, name
                source = payload.read().decode()
                for dependency in re.findall(
                        r"^(?:import|export)\s+[^;]*?\bfrom\s*['\"](\.[^'\"]+)['\"]"
                        r"|^import\s*['\"](\.[^'\"]+)['\"]", source, re.MULTILINE):
                    relative = next(value for value in dependency if value)
                    target = posixpath.normpath(posixpath.join(posixpath.dirname(name), relative))
                    self.assertIn(target, names, (name, relative))
                    pending.append(target)
            self.assertIn('driver/src/creative-build-job.mjs', visited)
            self.assertIn('minds/crafting/plan.js', visited)

    def test_only_allowlisted_indexed_regular_sources_enter_tar(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            subprocess.run(['git', 'init', '-q', tmp], check=True)
            excluded = {'driver/src/secret.mjs', 'driver/src/creative-build-job.test.mjs',
                        'connector/data/secret.json', 'connector/data/recipes-private.json',
                        'minds/crafting/secret.js', 'minds/crafting/plan.test.js',
                        'minds/design/secret.js', 'minds/design/index.test.js',
                        'minds/core/untracked.json', 'adapter/private.json', '.env',
                        'minds/core/secret.txt', 'skills/cogent/tests/fixture.mjs',
                        'skills/cogent/test.js', 'skills/cogent/config.json',
                        'skills/cogent/config.example.json', 'skills/cogent/.env',
                        'skills/cogent/secret.mjs', 'skills/cogent/current.json',
                        'skills/cogent/state/task.js', 'skills/cogent/synthesized/custom.mjs',
                        'skills/cogent/node_modules/private/index.js',
                        'skills/cogent/vendor/extra.mjs', 'skills/cogent/vendor/secret.json'}
            tracked = list(context.EXACT) + ['minds/core/index.js', 'spec/v0.1/defs.json'] + sorted(
                excluded - {'minds/core/untracked.json'})
            for name in tracked + ['minds/core/untracked.json']:
                path = root/name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text('synthetic-context-canary' if name not in context.EXACT else 'source')
            subprocess.run(['git', '-C', tmp, 'add', '--', *tracked], check=True)
            output = io.BytesIO()
            with patch.object(context, 'ROOT', root), patch.object(context.sys, 'stdout', SimpleNamespace(buffer=output)):
                context.main()
            with tarfile.open(fileobj=io.BytesIO(output.getvalue()), mode='r:gz') as archive:
                names = set(archive.getnames())
                self.assertTrue(context.EXACT <= names)
                self.assertIn('minds/core/index.js', names)
                self.assertIn('spec/v0.1/defs.json', names)
                self.assertFalse(names & excluded)
            (root/'ops/image/service.py').unlink()
            (root/'ops/image/service.py').symlink_to(root/'minds/core/untracked.json')
            with patch.object(context, 'ROOT', root), patch.object(context.sys, 'stdout', SimpleNamespace(buffer=io.BytesIO())):
                with self.assertRaisesRegex(RuntimeError, 'non-symlink'):
                    context.main()

    def test_recipe_data_dependency_is_pinned_in_runtime_lock(self):
        package = json.loads((HERE/'package.json').read_text())
        lock = json.loads((HERE/'package-lock.json').read_text())
        version = package['dependencies']['minecraft-data']
        self.assertRegex(version, r'^\d+\.\d+\.\d+$')
        self.assertEqual(lock['packages']['']['dependencies']['minecraft-data'], version)
        data = lock['packages']['node_modules/minecraft-data']
        self.assertEqual(data['version'], version)
        self.assertTrue(data['integrity'].startswith('sha512-'))

    def test_final_runtime_check_imports_catalog_without_checkout_mount(self):
        check = (HERE/'check.sh').read_text()
        command = check.split('--entrypoint node "$image"', 1)[1].split('\nimage_id=', 1)[0]
        self.assertIn('await import("./connector/capability-catalog.mjs")', command)
        self.assertIn('assert.equal(typeof catalog.toolName,"function")', command)
        invocation = check.split('--entrypoint node "$image"', 1)[0].rsplit('"$engine" run', 1)[1]
        for option in ['--network none', '--read-only', '--cap-drop ALL']:
            self.assertIn(option, invocation)
        self.assertNotIn('--volume', invocation)
        self.assertNotRegex(invocation, r'\s-v\s')
        self.assertNotIn('--mount', invocation)

    def test_missing_required_input_fails_before_archive(self):
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run(['git', 'init', '-q', tmp], check=True)
            with patch.object(context, 'ROOT', Path(tmp)):
                with self.assertRaisesRegex(RuntimeError, 'stage'):
                    context.main()


if __name__ == '__main__':
    unittest.main()