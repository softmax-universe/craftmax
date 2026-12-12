"""Real-Git negative controls for the source-size probe (stdlib only)."""
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("ratchet", Path(__file__).with_name("file_size_ratchet.py"))
assert spec is not None and spec.loader is not None
ratchet = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ratchet)


class RatchetTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "user.name", "Test")
        self.put("README.md", "fixture\n")
        self.commit()

    def git(self, *args):
        return ratchet.git(self.root, *args).decode().strip()

    def put(self, name, data):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data)

    def source(self, name, count):
        self.put(name, "// fixture\n" * count)

    def allow(self, entries):
        self.put(ratchet.ALLOWLIST, json.dumps(entries, sort_keys=True) + "\n")

    def commit(self):
        self.git("add", ".")
        self.git("commit", "-qm", "fixture")
        self.base = self.git("rev-parse", "HEAD")

    def errors(self, base=None):
        return ratchet.check(self.root, base or self.base)[2]

    def grandfather(self):
        self.source("large.js", 1002)
        self.commit()
        self.allow({"large.js": 1002})
        self.assertEqual(self.errors(), [])  # first adoption
        self.commit()

    def test_repo_bootstrap_has_no_exemptions(self):
        self.allow({})
        self.assertEqual(self.errors(), [])

    def test_boundaries_and_unterminated_line(self):
        self.allow({})
        self.source("normal.js", 1000)
        self.source("minds/core/skill.js", 500)
        self.assertEqual(self.errors(), [])
        self.put("normal.js", "\n" * 1000 + "last")
        self.source("minds/core/skill.js", 501)
        errors = self.errors()
        self.assertEqual(len(errors), 2)
        self.assertTrue(any("1001 LOC > 1000" in e for e in errors))
        self.assertTrue(any("501 LOC > 500" in e for e in errors))

    def test_staged_and_committed_new_files(self):
        self.allow({})
        self.commit()
        base = self.base
        self.source("new.py", 1001)
        self.git("add", "new.py")
        self.assertTrue(any("new.py" in e for e in self.errors(base)))
        self.commit()
        self.assertTrue(any("new.py" in e for e in self.errors(base)))

    def test_existing_unlisted_file_cannot_cross_threshold(self):
        self.source("small.js", 999)
        self.allow({})
        self.commit()
        self.source("small.js", 1001)
        self.assertTrue(any("1001 LOC" in e for e in self.errors()))
        self.allow({"small.js": 1001})
        self.assertTrue(any("new allowlist exemption" in e for e in self.errors()))

    def test_bootstrap_cannot_grandfather_new_or_previously_small_file(self):
        self.source("small.js", 999)
        self.commit()
        self.source("small.js", 1001)
        self.source("new.js", 1001)
        self.allow({"small.js": 1001, "new.js": 1001})
        errors = self.errors()
        self.assertTrue(any("grows base ceiling" in e for e in errors))
        self.assertTrue(any("new allowlist exemption" in e for e in errors))

    def test_allowance_cannot_grow_even_with_source(self):
        self.grandfather()
        self.source("large.js", 1003)
        self.assertTrue(any("1003 LOC > 1002" in e for e in self.errors()))
        self.allow({"large.js": 1003})
        self.assertTrue(any("grows base ceiling" in e for e in self.errors()))

    def test_shrink_requires_lowering_and_then_forbids_regrowth(self):
        self.grandfather()
        self.source("large.js", 1001)
        self.assertTrue(any("lower allowance" in e for e in self.errors()))
        self.allow({"large.js": 1001})
        self.assertEqual(self.errors(), [])
        self.commit()
        self.source("large.js", 1002)
        self.allow({"large.js": 1002})
        self.assertTrue(any("grows base ceiling" in e for e in self.errors()))

    def test_remove_allowance_at_threshold_and_on_deletion(self):
        self.grandfather()
        self.source("large.js", 1000)
        self.assertTrue(any("remove obsolete" in e for e in self.errors()))
        self.allow({})
        self.assertEqual(self.errors(), [])
        self.allow({"large.js": 1002})
        (self.root / "large.js").unlink()
        self.assertTrue(any("remove obsolete" in e for e in self.errors()))
        self.allow({})
        self.assertEqual(self.errors(), [])

    def test_no_readding_removed_exemption(self):
        self.grandfather()
        self.allow({})
        self.source("large.js", 1000)
        self.commit()
        self.allow({"large.js": 1001})
        self.source("large.js", 1001)
        self.assertTrue(any("new allowlist exemption" in e for e in self.errors()))

    def test_exclusions_and_gitignore(self):
        self.allow({})
        for name in ["fixture.json", "recording.jsonl", "Cargo.lock", "package-lock.json",
                     "generated/code.js", "connector/runtime/vendor/code.py",
                     "code.generated.ts", "build/code.java", "dist/code.js", "target/code.rs"]:
            self.source(name, 1001)
        self.put(".gitignore", "ignored.py\n")
        self.source("ignored.py", 1001)
        self.assertEqual(self.errors(), [])
        # A self-declared marker is not a free exemption.
        self.put("handwritten.py", "# @generated\n" + "\n" * 1000)
        self.assertTrue(any("handwritten.py" in e for e in self.errors()))

    def test_ignored_native_source_clone_is_not_scanned(self):
        self.allow({})
        self.put("examples/coglet-companion/.gitignore", ".source/\n")
        self.source("examples/coglet-companion/.source/coglet/huge.rs", 1001)
        self.source("examples/coglet-companion/.source/coglet/huge.js", 1001)
        self.assertEqual(ratchet.check(self.root, self.base)[1:], (0, []))

    def test_untracked_native_rust_is_covered(self):
        self.allow({})
        name = "examples/coglet-companion/src/new.rs"
        self.source(name, 1000)
        self.assertEqual(ratchet.check(self.root, self.base)[1:], (1, []))
        self.source(name, 1001)
        self.assertEqual(self.errors(), [f"{name}: 1001 LOC > 1000; decompose by responsibility"])

    def test_force_tracked_ignored_native_source_is_still_covered(self):
        self.allow({})
        self.put("examples/coglet-companion/.gitignore", ".source/\n")
        name = "examples/coglet-companion/.source/owned.rs"
        self.source(name, 1001)
        self.assertEqual(self.errors(), [])
        self.git("add", "-f", name)
        self.assertEqual(self.errors(), [f"{name}: 1001 LOC > 1000; decompose by responsibility"])
        self.commit()
        self.assertEqual(self.errors(), [f"{name}: 1001 LOC > 1000; decompose by responsibility"])

    def test_production_web_container_and_bin_sources_are_covered(self):
        self.allow({})
        for name in ["web/view.html", "web/theme.css", "web/theme.scss",
                     "Dockerfile", "ops/image/Dockerfile", "demo/kit.Dockerfile",
                     "driver/bin/new-command"]:
            with self.subTest(name=name):
                self.source(name, 1000)
                self.assertEqual(self.errors(), [])
                self.source(name, 1001)
                self.assertTrue(any(f"{name}: 1001 LOC > 1000" in e for e in self.errors()))
                (self.root / name).unlink()

    def test_allowlist_requires_sorted_paths(self):
        self.assertEqual(ratchet.parse_allowlist('{"a.js":1001,"z.js":1002}'),
                         {"a.js": 1001, "z.js": 1002})
        with self.assertRaisesRegex(ValueError, "sorted"):
            ratchet.parse_allowlist('{"z.js":1002,"a.js":1001}')

    def test_snapshot_and_vendored_sources_are_excluded(self):
        self.allow({})
        for name in ["vendored/code.py", "__snapshots__/view.js", "view.snap.js"]:
            self.source(name, 1001)
        self.assertEqual(self.errors(), [])
        self.source("snapshot/OwnerSnapshot.java", 1001)
        self.assertTrue(any("OwnerSnapshot.java" in e for e in self.errors()))

    def test_missing_base_and_missing_allowlist_fail_closed(self):
        self.allow({})
        with self.assertRaises(subprocess.CalledProcessError):
            self.errors("nonexistent-base")
        (self.root / ratchet.ALLOWLIST).unlink()
        with self.assertRaises(OSError):
            self.errors()

    def test_invalid_allowlist_rejected(self):
        for data in ["[]", '{"large.js":true}', '{"large.js":1000}',
                     '{"../large.js":1001}', '{"/large.js":1001}',
                     '{"fixture.json":1001}', '{"large.js":1001,"large.js":1002}']:
            with self.subTest(data=data), self.assertRaises(ValueError):
                ratchet.parse_allowlist(data)

    def test_source_symlink_rejected(self):
        self.allow({})
        (self.root / "alias.js").symlink_to("README.md")
        self.assertTrue(any("symlinks" in e for e in self.errors()))

    def test_line_count_definition(self):
        self.assertEqual([ratchet.loc(x) for x in [b"", b"a", b"a\n", b"a\r\nb"]], [0, 1, 1, 2])


if __name__ == "__main__":
    unittest.main()
