"""Offline contract for the main-only Fabric build (stdlib only)."""
# behavior: ci.fabric-main-regressions
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class FabricWorkflowTest(unittest.TestCase):
    def setUp(self):
        self.text = (ROOT / '.github/workflows/fabric-check.yml').read_text()

    def test_triggers_cover_build_inputs_without_pr_runs(self):
        triggers = self.text.split('\non:\n', 1)[1].split('\npermissions:', 1)[0]
        self.assertEqual(re.findall(r'^  (\w+):', triggers, re.MULTILINE),
                         ['push', 'workflow_dispatch'])
        self.assertIn('    branches: [main]\n', triggers)
        paths = set(re.findall(r"^      - '([^']+)'$", triggers, re.MULTILINE))
        self.assertEqual(paths, {
            'adapter/fabric/**', 'adapter/core-lib/**',
            'adapter/src/main/java/com/softmax/craftmax/adapter/core/**',
            'adapter/src/main/java/com/softmax/craftmax/adapter/wire/**',
            'adapter/src/test/java/com/softmax/craftmax/adapter/core/**',
            'adapter/gradle.properties', 'spec/v0.1/**', 'LICENSE',
            'demo/jdk.sh', 'scripts/test_fabric_ci_workflow.py',
            '.github/workflows/fabric-check.yml',
        })

    def test_bounded_ubuntu_job_with_read_only_permissions(self):
        self.assertIn('\npermissions:\n  contents: read\n', self.text)
        jobs = self.text.split('\njobs:\n', 1)[1]
        self.assertEqual(re.findall(r'^  ([\w-]+):', jobs, re.MULTILINE), ['fabric-check'])
        self.assertIn('    runs-on: ubuntu-24.04\n', jobs)
        timeout = re.search(r'^    timeout-minutes: (\d+)$', jobs, re.MULTILINE)
        self.assertIsNotNone(timeout)
        self.assertTrue(1 <= int(timeout[1]) <= 15)

    def test_real_gradle_checks_and_cache(self):
        self.assertRegex(self.text, r'uses: actions/cache@\S+')
        for path in ('~/.cache/craftmax/jdk', '~/.gradle/caches', '~/.gradle/wrapper'):
            self.assertIn(path, self.text)
        self.assertIn('restore-keys: craftmax-fabric-${{ runner.os }}-', self.text)
        for config in ('demo/jdk.sh', 'adapter/fabric/*.gradle',
                       'adapter/fabric/gradle.properties',
                       'adapter/fabric/gradle/wrapper/gradle-wrapper.properties',
                       'adapter/core-lib/*.gradle', 'adapter/gradle.properties'):
            self.assertIn("'" + config + "'", self.text.split('hashFiles(', 1)[1])
        self.assertIn('run: python3 scripts/test_fabric_ci_workflow.py', self.text)
        self.assertIn('export JAVA_HOME="$(demo/jdk.sh home)"\n'
                      '          cd adapter/fabric\n'
                      '          ./gradlew --no-daemon check test jar\n', self.text)
        self.assertNotIn('continue-on-error', self.text)
        self.assertNotIn('-x test', self.text)


if __name__ == '__main__':
    unittest.main()
