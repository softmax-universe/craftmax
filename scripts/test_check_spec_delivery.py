"""Behavior controls for spec delivery hygiene; no product acceptance inference."""
from pathlib import Path
import tempfile
import unittest

import check_spec_delivery as guard


def spec(status):
    return f"---\nstatus: {status}\n---\n# Spec\n"


class SpecDeliveryTest(unittest.TestCase):
    def tree(self, files):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        for name, text in files.items():
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
        return root

    def test_real_repository(self):
        self.assertEqual(guard.check(), [])

    def test_valid_active_proposed_and_shipped(self):
        root = self.tree({
            "docs/specs/active/a.md": spec("in-progress"),
            "docs/specs/proposed/b.md": spec("rejected"),
            "docs/specs/implemented/c.md": spec("'shipped' # delivered"),
            "docs/ideas/i.md": "[done](../specs/implemented/c.md#evidence)\n",
            "README.md": "[active](docs/specs/active/a.md)\n",
        })
        self.assertEqual(guard.check(root), [])

    def test_legacy_active_without_status_is_not_migrated(self):
        root = self.tree({"docs/specs/active/legacy.md": "# Historical active spec\n"})
        self.assertEqual(guard.check(root), [])

    def test_wrong_status_or_folder(self):
        for folder, status in [("active", "shipped"), ("proposed", "shipped"),
                               ("implemented", "active"), ("implemented", "in-progress")]:
            with self.subTest(folder=folder, status=status):
                root = self.tree({f"docs/specs/{folder}/x.md": spec(status)})
                self.assertEqual(len(guard.check(root)), 1)

    def test_body_status_does_not_count_as_frontmatter(self):
        for text in ["# Spec\nstatus: shipped\n", "---\nproposal_id: x\n---\nstatus: shipped\n",
                     "---\nstatus: active\nstatus: shipped\n---\n"]:
            root = self.tree({"docs/specs/implemented/x.md": text})
            self.assertIn("expected one frontmatter status", guard.check(root)[0])

    def test_duplicate_active_copy_fails(self):
        root = self.tree({"docs/specs/active/x.md": spec("active"),
                          "docs/specs/implemented/x.md": spec("shipped")})
        self.assertIn("duplicate spec locations", guard.check(root)[0])

    def test_stale_inline_reference_and_root_links_fail(self):
        for link in ["[spec](../specs/active/x.md)",
                     "[spec]: ../specs/active/x.md#acceptance",
                     "[spec](</docs/specs/active/x.md>)"]:
            root = self.tree({"docs/specs/implemented/x.md": spec("shipped"),
                              "docs/ideas/i.md": link + "\n"})
            errors = guard.check(root)
            self.assertEqual(len(errors), 1)
            self.assertIn("missing spec link", errors[0])

    def test_external_links_and_plain_historical_paths_ignored(self):
        root = self.tree({"docs/ideas/i.md":
            "[external](https://example.org/docs/specs/active/x.md)\n"
            "Historical `docs/specs/active/x.md`; status: shipped is prose.\n"
            "[other](../unrelated-missing.md)\n"})
        self.assertEqual(guard.check(root), [])

    def test_readme_is_not_a_spec_and_links_can_have_titles(self):
        root = self.tree({"docs/specs/implemented/README.md": "# Index\n",
                          "docs/specs/implemented/x.md": spec("shipped"),
                          ".repopt/SPEC_GUIDE.md":
                              '[spec](../docs/specs/implemented/x.md "Spec")\n'})
        self.assertEqual(guard.check(root), [])


if __name__ == "__main__":
    unittest.main()
