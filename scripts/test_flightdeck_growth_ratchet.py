"""Real-Git positive and negative controls for the Flightdeck count ratchet."""
from pathlib import Path
import subprocess
import tempfile
import unittest

import flightdeck_growth_ratchet as ratchet


class FlightdeckGrowthTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "user.name", "Test")
        self.put("old.mjs")
        self.put("other.mjs")
        self.commit()

    def git(self, *args):
        return ratchet.git(self.root, *args).decode().strip()

    def put(self, name):
        path = self.root / ratchet.DECK / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("// fixture\n")

    def commit(self):
        self.git("add", ".")
        self.git("commit", "-qm", "fixture")
        self.base = self.git("rev-parse", "HEAD")

    def check(self, base=None):
        return ratchet.check(self.root, base or self.base)

    def test_unchanged_and_count_neutral_rename(self):
        self.assertEqual(self.check()[1:], (2, 2, []))
        (self.root / ratchet.DECK / "old.mjs").rename(self.root / ratchet.DECK / "new.mjs")
        self.assertEqual(self.check()[1:], (2, 2, []))

    def test_untracked_staged_and_committed_growth(self):
        base = self.base
        self.put("parallel-engine.mjs")
        for stage in ("untracked", "staged", "committed"):
            if stage == "staged":
                self.git("add", ".")
            elif stage == "committed":
                self.commit()
            with self.subTest(stage=stage):
                result = self.check(base)
                self.assertEqual(result[1:3], (2, 3))
                self.assertIn("count grew 2 -> 3", result[3][0])
                self.assertIn("parallel-engine.mjs", result[3][0])

    def test_ignored_top_level_module_still_counts(self):
        (self.root / ".gitignore").write_text("ignored.mjs\n")
        self.put("ignored.mjs")
        self.assertTrue(self.check()[3])

    def test_deletion_lowers_next_base_ceiling(self):
        (self.root / ratchet.DECK / "old.mjs").unlink()
        self.assertEqual(self.check()[1:], (2, 1, []))
        self.commit()
        self.put("old.mjs")
        self.assertIn("count grew 1 -> 2", self.check()[3][0])

    def test_nested_tests_vendor_and_non_mjs_are_out_of_scope(self):
        for name in ("test/new.test.mjs", "vendor/new.mjs", "minecraft-kb/new.mjs", "notes.md"):
            self.put(name)
        self.assertEqual(self.check()[1:], (2, 2, []))

    def test_missing_history_fails_closed(self):
        with self.assertRaises(subprocess.CalledProcessError):
            self.check("nonexistent-base")

    def test_missing_deck_fails_closed(self):
        for p in (self.root / ratchet.DECK).iterdir():
            p.unlink()
        (self.root / ratchet.DECK).rmdir()
        with self.assertRaises(ValueError):
            self.check()

    def test_symlink_and_directory_cannot_replace_module(self):
        path = self.root / ratchet.DECK / "old.mjs"
        path.unlink()
        path.symlink_to("other.mjs")
        self.assertIn("regular file", self.check()[3][0])
        path.unlink()
        path.mkdir()
        self.assertIn("regular file", self.check()[3][0])


if __name__ == "__main__":
    unittest.main()
