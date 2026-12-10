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


if __name__ == "__main__":
    unittest.main()
