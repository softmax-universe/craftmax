"""SDK witnesses participate in the same fail-closed contract check as other tests."""
import contextlib
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest


class SdkWitnessTests(unittest.TestCase):
    def test_sdk_witness_is_required_and_discovered(self):
        spec = importlib.util.spec_from_file_location(
            "behavior_checker", Path(__file__).with_name("check_behavior_contracts.py")
        )
        checker = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(checker)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            contracts = root / "docs/behavior"
            contracts.mkdir(parents=True)
            (contracts / "sdk.md").write_text(
                "- **sdk.fixture** Required behavior. Witness: `sdk/js/test/fixture.test.mjs`.\n"
            )
            checker.REPO_ROOT = root
            checker.CONTRACT_DIR = contracts
            with contextlib.redirect_stderr(io.StringIO()) as errors:
                self.assertEqual(checker.main(), 1)
            self.assertIn("missing witnesses: sdk.fixture", errors.getvalue())
            tests = root / "sdk/js/test"
            tests.mkdir(parents=True)
            witness = tests / "fixture.test.mjs"
            witness.write_text("// behavior: sdk.fixture\n")
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(checker.main(), 0)
            witness.write_text("// behavior: sdk.undeclared\n")
            with contextlib.redirect_stderr(io.StringIO()) as errors:
                self.assertEqual(checker.main(), 1)
            self.assertIn("missing witnesses: sdk.fixture", errors.getvalue())
            self.assertIn("orphan witness markers: sdk.undeclared", errors.getvalue())


if __name__ == "__main__":
    unittest.main()
