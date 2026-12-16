#!/usr/bin/env python3
"""Fast actual-note headroom regression plus strict/cron diagnostic controls."""
import contextlib
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import check_notes_cap as notes


class NotesCapTests(unittest.TestCase):
    def test_actual_notes_have_headroom(self):
        self.assertEqual(notes.check_notes(notes.ROOT, cap=3000), [])

    def test_estimator_matches_repository_character_budget(self):
        for text, expected in (("", 0), ("a", 1), ("abcd", 1), ("abcde", 2), ("界" * 5, 2)):
            with self.subTest(text=text):
                self.assertEqual(notes.estimate_tokens(text), expected)

    def test_real_files_strict_and_warn_only(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            note_dir = root / ".repopt/notes"
            note_dir.mkdir(parents=True)
            (root / ".repopt/repo-loop.yaml").write_text("notes:\n  max_tokens_per_file: 4\n")
            for name in notes.NOTE_NAMES:
                (note_dir / f"{name}.md").write_text("x" * 16)
            self.assertEqual(notes.check_notes(root), [])
            # One character past the boundary must fail, including the session lens.
            for name in notes.NOTE_NAMES:
                with self.subTest(name=name):
                    path = note_dir / f"{name}.md"
                    path.write_text("x" * 17)
                    self.assertEqual(len(notes.check_notes(root)), 1)
                    for arguments, expected, label in (([], 1, "ERROR"), (["--warn-only"], 0, "WARNING")):
                        with patch.object(notes, "ROOT", root), contextlib.redirect_stderr(io.StringIO()) as stderr:
                            self.assertEqual(notes.main(arguments), expected)
                        self.assertIn(f"{label}: .repopt/notes/{name}.md: 5 est. tokens exceeds cap 4", stderr.getvalue())
                    path.write_text("x" * 16)

    def test_duplicate_subjects_remain_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / ".repopt/notes").mkdir(parents=True)
            for name in notes.NOTE_NAMES:
                (root / f".repopt/notes/{name}.md").write_text("")
            (root / ".repopt/notes/worker.md").write_text("- **Keep:** one\n- ** keep ** two\n")
            errors = notes.check_notes(root, cap=3000)
            self.assertEqual(len(errors), 1)
            self.assertIn("duplicate note subject", errors[0])


if __name__ == "__main__":
    unittest.main()
