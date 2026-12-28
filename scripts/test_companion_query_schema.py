"""Keep the standalone Factory query schema aligned with the wire contract."""
import copy
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class CompanionQuerySchemaTests(unittest.TestCase):
    def test_inline_query_matches_resolved_wire_args(self):
        target = json.loads((ROOT / "examples/coglet-companion/minecraft-target.json").read_text())
        wire = json.loads((ROOT / "spec/v0.1/ops/mc.query.json").read_text())
        definitions = json.loads((ROOT / "spec/v0.1/defs.json").read_text())
        expected = copy.deepcopy(wire["properties"]["args"])
        for key in ("seed", "from", "to", "min", "max", "near"):
            field = expected["properties"][key]
            self.assertEqual(field.pop("$ref"), "../defs.json#/$defs/pos")
            resolved = copy.deepcopy(definitions["$defs"]["pos"])
            resolved.update(field)
            expected["properties"][key] = resolved
        self.assertEqual(target["primitives"]["mc.query"]["args_schema"], expected)


if __name__ == "__main__":
    unittest.main()
