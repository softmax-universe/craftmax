"""Static packaging/boundary regressions; not physical product acceptance."""
from pathlib import Path
import re
import sys
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import context


class ProductPackagingTests(unittest.TestCase):
    def test_published_schema_pins_match_exact_source(self):
        import hashlib
        root = HERE.parents[1]
        published = (root/'docs/ideas/runtime-image.md').read_text()
        for name in ['config-v2.schema.json', 'job-v1.schema.json']:
            schema = root/'connector/runtime/product'/name
            digest = hashlib.sha256(schema.read_bytes()).hexdigest()
            self.assertRegex(published, r'`connector/runtime/product/' + re.escape(name)
                             + r'`:\s*SHA-256\s*`' + digest + r'`')

    def test_product_context_excludes_tests_and_accepts_only_runtime_contract_code(self):
        for name in ['supervisor.py','surface.py','policy.mjs','authority.mjs','backend.mjs','config-v2.schema.json','job-v1.schema.json']:
            self.assertTrue(context.allowed('connector/runtime/product/'+name))
        for name in ['test_contract.py','test_supervisor.py','nested/code.py','secret.txt']:
            self.assertFalse(context.allowed('connector/runtime/product/'+name))

    def test_shipped_runtime_has_no_historical_shim_modules(self):
        docker = (HERE/'Dockerfile').read_text()
        root = HERE.parents[1]
        for name in ['aide_shim.py', 'aide_session.py', 'test_aide_shim.py',
                     'test_aide_session.py', 'aide_fixture.mjs', 'paper_host.py',
                     'paper_echo.mjs', 'kill_host.py', 'kill_echo.mjs', 'kill.test.mjs']:
            self.assertNotIn(name, docker)  # Includes the verification stage.
            self.assertFalse((root/'connector/runtime'/name).exists(), name)
        self.assertTrue((root/'connector/runtime/guest_host.py').is_file())
        self.assertTrue((root/'connector/runtime/paper.test.mjs').is_file())
        self.assertTrue((root/'connector/runtime/test_adapter_kill.py').is_file())
        supervisor = (HERE.parents[1]/'connector/runtime/product/supervisor.py').read_text()
        self.assertIn('from session import Session', supervisor)
        self.assertNotIn('from aide_shim', supervisor)
        self.assertNotIn('from aide_session', supervisor)
        self.assertIn('node:24.12.0-bookworm@sha256:', docker)
        self.assertIn('cd /opt/aide/controller && npm ci', docker)

    def test_product_inherits_runtime_not_synthetic_verification(self):
        docker = (HERE/'Dockerfile').read_text().split('FROM runtime AS product',1)[1]
        self.assertIn('COPY product-backend/ /opt/aide/', docker)
        self.assertIn('COPY connector/runtime/product/', docker)
        self.assertNotIn('fixture.mjs', docker)
        self.assertNotIn('test_service', docker)
        self.assertIn('USER 10001:10001', docker)
        self.assertIn('bubblewrap git', docker)

    def test_operator_product_mounts_equal_actual_process_test_mounts(self):
        install = (HERE/'INSTALL.md').read_text().split('docker run --name helper-product',1)[1].split('"$IMAGE" product',1)[0]
        test = (HERE/'product-paper.test.mjs').read_text()
        required = ['/tmp:rw,noexec,nosuid,mode=1777','/run/helper:rw,noexec,nosuid,uid=10001,gid=10001,mode=0700',
                    'no-new-privileges']
        for value in required:
            self.assertIn(value, install)
            self.assertIn(value, test)
        self.assertIn('--read-only', install)
        self.assertIn('--cap-drop ALL', install)
        self.assertIn('/config/service.json:ro', install)
        self.assertIn('/secrets:ro', install)
        self.assertIn(':/state', install)

    def test_actual_smoke_is_not_foundation_alias_and_verifies_before_loading(self):
        script = (HERE/'test.sh').read_text()
        self.assertNotIn('check.sh', script)
        self.assertIn('demo/server.sh up', script)
        self.assertIn('product-paper.test.mjs', script)
        self.assertLess(script.index('manifest.py verify'), script.index('"$engine" load'))
        self.assertIn('pipefail', script)
        self.assertIn('smoke-summary.json', script)

    def test_no_observed_recovery_or_configurable_code_loader_in_product_policy(self):
        policy = (HERE.parents[1]/'connector/runtime/product/policy.mjs').read_text()
        self.assertIn("minds/core/index.js", policy)
        self.assertNotIn('memory/recovery', policy)
        self.assertNotIn('modelPortFromConfig', policy)
        self.assertIn('save(); // memory + mapping + full ORIGINAL envelope before dispatch', policy)


if __name__ == '__main__':
    unittest.main()
