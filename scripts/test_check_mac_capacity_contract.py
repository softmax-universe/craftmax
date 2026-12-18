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
        canonical = ["OPTIMIZE.md", "docs/specs/active/2026-12-14-mac-capacity-discovery.md",
                     "docs/runbooks/craftmax-app-mini-one.md"]
        for name in canonical:
            files.setdefault(name, (guard.ROOT / name).read_text(encoding="utf-8"))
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
            "OPTIMIZE.md": (guard.ROOT / "OPTIMIZE.md").read_text(),
            "docs/specs/active/x.md": "Run native acceptance on daveey-mini-0.\n",
        })
        errs = guard.check(root)
        self.assertEqual(len(errs), 1)
        self.assertIn("x.md:1", errs[0])

    def test_exclusion_statement_passes(self):
        root = self.tree({
            "OPTIMIZE.md": (guard.ROOT / "OPTIMIZE.md").read_text(),
            "docs/runbooks/r.md": "mini-0 unavailable; discover capacity.\n",
        })
        self.assertEqual(guard.check(root), [])

    def test_each_contract_surface_requires_authorized_host_and_owner(self):
        for rel in ("OPTIMIZE.md", "docs/specs/active/2026-12-14-mac-capacity-discovery.md",
                    "docs/runbooks/craftmax-app-mini-one.md"):
            for term in ("daveey-mini-1", "host-choice reconfirmation", "t_651a0891f3504052",
                         "PR #509", "TCC", "Linux"):
                with self.subTest(path=rel, term=term):
                    text = (guard.ROOT / rel).read_text().replace(term, "REMOVED")
                    errors = guard.check(self.tree({rel: text}))
                    self.assertTrue(any(rel in e and term in e for e in errors))

    def test_workflow_hardcode_fails(self):
        root = self.tree({"OPTIMIZE.md": (guard.ROOT / "OPTIMIZE.md").read_text(), ".github/workflows/w.yml": "runs-on: [daveey-mini-0]\n"})
        self.assertEqual(len(guard.check(root)), 1)


if __name__ == "__main__":
    unittest.main()