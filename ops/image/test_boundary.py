"""Qualify the operator document and prove every vocabulary fence detects drift."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).parent))
from boundary import FORBIDDEN, check


class BoundaryTests(unittest.TestCase):
    def test_actual_operator_document(self):
        check(Path(__file__).with_name('INSTALL.md'))

    def test_each_forbidden_term_is_rejected_case_insensitively(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'install.md'
            for word in FORBIDDEN:
                for spelling in (word, word.upper()):
                    with self.subTest(term=spelling):
                        path.write_text('Deployment details: ' + spelling)
                        with self.assertRaises(ValueError):
                            check(path)

    def test_missing_document_is_not_a_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(FileNotFoundError):
                check(Path(tmp)/'missing.md')


if __name__ == '__main__':
    unittest.main()
