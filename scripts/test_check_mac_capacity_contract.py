"""Positive and negative controls for the Mac capacity contract guard."""
from pathlib import Path
import tempfile
import unittest

import check_mac_capacity_contract as guard


class MacCapacityGuardTest(unittest.TestCase):
    def tree(self, files):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        for name, text in files.items():
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            (root / name).write_text(text, encoding="utf-8")
        return root

    def test_real_repository_passes(self):
        self.assertEqual(guard.check(), [])

    def test_missing_invariant_fails(self):
        self.assertTrue(guard.check(self.tree({"OPTIMIZE.md": "# nothing\n"})))

    def test_hardcoded_target_fails(self):
        root = self.tree({
            "OPTIMIZE.md": guard.INVARIANT,
            "docs/specs/active/x.md": "Run native acceptance on daveey-mini-0.\n",
        })
        errs = guard.check(root)
        self.assertEqual(len(errs), 1)
        self.assertIn("x.md:1", errs[0])

    def test_exclusion_statement_passes(self):
        root = self.tree({
            "OPTIMIZE.md": guard.INVARIANT + "\ndaveey-mini-0 is a discoverable candidate after restore.\n",
            "docs/runbooks/r.md": "mini-0 retired or restored; discover capacity.\n",
        })
        self.assertEqual(guard.check(root), [])

    def test_workflow_hardcode_fails(self):
        root = self.tree({"OPTIMIZE.md": guard.INVARIANT, ".github/workflows/w.yml": "runs-on: [daveey-mini-0]\n"})
        self.assertEqual(len(guard.check(root)), 1)


if __name__ == "__main__":
    unittest.main()
