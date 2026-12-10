"""Offline reporter controls; these are not native custody qualification."""
import ast
import importlib.util
from pathlib import Path
import unittest

PATH = Path(__file__).with_name("probe_events.py")
SPEC = importlib.util.spec_from_file_location("probe_events", PATH)
assert SPEC is not None and SPEC.loader is not None
PROBE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(PROBE)


def observations():
    # Independent fixture contract: 25 field coordinates in two modes + 2 readers.
    coordinates = {
        0: "contents siblings style visualOrderText decomposedWith",
        1: "key fallback args decomposedWith decomposedParts",
        3: "elementData size modCount",
        5: "color shadowColor bold italic underlined strikethrough obfuscated clickEvent hoverEvent insertion font",
        6: "array",
    }
    lines = [f"native-item-name={node}-{field}-{mode} state=LOST oldValid=false productionQualified=false"
             for node, fields in coordinates.items() for field in fields.split()
             for mode in ("external", "helper")]
    lines += [f"native-item-name={case} state=HELD oldValid=true productionQualified=false"
              for case in ("cold-readers-held", "original-name-closure-retained")]
    return lines


class ItemNameCensusTest(unittest.TestCase):
    def test_complete_census(self):
        lines = observations()
        self.assertEqual(52, len(lines))
        PROBE.verify_item_name(lines + ["unrelated=observation"])

    def test_each_missing_observation_refuses(self):
        lines = observations()
        for i in range(len(lines)):
            with self.subTest(missing=i), self.assertRaises(AssertionError):
                PROBE.verify_item_name(lines[:i] + lines[i + 1:])

    def test_each_wrong_state_refuses(self):
        for i, line in enumerate(observations()):
            lines = observations()
            lines[i] = line.replace("state=LOST oldValid=false", "state=HELD oldValid=true") if "state=LOST" in line else line.replace("state=HELD oldValid=true", "state=LOST oldValid=false")
            with self.subTest(wrong=i), self.assertRaises(AssertionError):
                PROBE.verify_item_name(lines)

    def test_duplicates_unknown_and_malformed_refuse(self):
        lines = observations()
        for extra in (lines[0], "native-item-name=unknown state=LOST oldValid=false ", "native-item-name=malformed"):
            with self.subTest(extra=extra), self.assertRaises(AssertionError):
                PROBE.verify_item_name(lines + [extra])

    def test_native_reporter_invokes_census(self):
        tree = ast.parse(PATH.read_text())
        main = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "main")
        calls = [node for node in ast.walk(main) if isinstance(node, ast.Call)
                 and isinstance(node.func, ast.Name) and node.func.id == "verify_item_name"]
        self.assertEqual(1, len(calls), "success reporter must enforce the item-name census")


class OrdinaryDiagnosticTest(unittest.TestCase):
    def setUp(self):
        import tempfile
        import hashlib
        import os
        self.temp = tempfile.TemporaryDirectory(dir=os.environ["TMPDIR"])
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        server = self.root / "paper/versions/1.21.8/paper-1.21.8.jar"
        server.parent.mkdir(parents=True)
        server.write_bytes(b"offline-test-input-not-Paper")
        from unittest.mock import patch
        self.patch = patch.object(PROBE, "SERVER_SHA", hashlib.sha256(server.read_bytes()).hexdigest())
        self.patch.start()
        self.addCleanup(self.patch.stop)

    def run_line(self, line):
        (self.root / "paper.log").write_text(line)
        return PROBE.ordinary_result(self.root, 1)

    def test_refusal_is_never_qualification(self):
        result = self.run_line("CUSTODY_ORDINARY_ITEM_PROBE ordinary-item=REFUSED:unknown component key or null value: LORE entityBacklink=false bukkitBacklink=false retainedOriginal=true productionQualified=false components=LORE:ItemLore\n")
        self.assertFalse(result["productionGrants"])
        self.assertEqual("ordinary-item-diagnostic-not-qualification", result["result"])

    def test_projection_is_not_a_grant(self):
        result = self.run_line("CUSTODY_ORDINARY_ITEM_PROBE ordinary-item=PROJECTED_NOT_QUALIFIED entityBacklink=false bukkitBacklink=false retainedOriginal=true productionQualified=false components=LORE:ItemLore\n")
        self.assertFalse(result["productionGrants"])

    def test_malformed_duplicate_or_not_retained_refuses(self):
        good = "CUSTODY_ORDINARY_ITEM_PROBE ordinary-item=REFUSED:unsupported retainedOriginal=true productionQualified=false components=LORE:ItemLore\n"
        for text in (good + good, good.replace("retainedOriginal=true", "retainedOriginal=false"),
                     good.replace("productionQualified=false", "productionQualified=true"),
                     good.replace("ordinary-item=REFUSED:", "ordinary-item=QUALIFIED:")):
            with self.subTest(text=text), self.assertRaises(AssertionError):
                self.run_line(text)

    def test_fixture_failure_is_not_a_refusal(self):
        with self.assertRaises(RuntimeError):
            self.run_line("CUSTODY_EVENT_PROBE FAIL\n")

    def test_wrong_server_hash_refuses(self):
        server = self.root / "paper/versions/1.21.8/paper-1.21.8.jar"
        server.write_bytes(b"changed")
        with self.assertRaises(AssertionError):
            self.run_line("CUSTODY_ORDINARY_ITEM_PROBE ordinary-item=REFUSED:unsupported retainedOriginal=true productionQualified=false components=LORE:ItemLore\n")


if __name__ == "__main__":
    unittest.main()
