"""Cross-language exact-number and collision tests, not Paper/job acceptance."""
import json
import math
from pathlib import Path
import random
import struct
import subprocess
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from event_numbers import MARKER, pack_event
from aide_shim import snapshot

HERE = Path(__file__).resolve().parent


class EventNumberTests(unittest.TestCase):
    def unpack_node(self, value):
        module = (HERE / 'event-numbers.mjs').as_uri()
        result = subprocess.run(['node', '--input-type=module', '-e',
            f"import {{unpackEvent}} from {json.dumps(module)}; let raw=''; "
            "for await (const c of process.stdin) raw+=c; "
            "console.log(JSON.stringify(unpackEvent(JSON.parse(raw))));"],
            input=json.dumps(snapshot(pack_event(value))), text=True, capture_output=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_shortest_decimal_roundtrips_binary64_through_json_safe_profile(self):
        values = [19.5, 19.333333333333332, 0.1, 20, 20.0, 5e-324,
                  -5e-324, 2.2250738585072014e-308, -0.1, 1e-7, 0.9999999999999999]
        rng = random.Random(46)
        while len(values) < 2011:
            number = struct.unpack('>d', rng.getrandbits(64).to_bytes(8, 'big'))[0]
            if math.isfinite(number) and not number.is_integer():
                values.append(number)
        restored = self.unpack_node(values)
        self.assertEqual(len(values), len(restored))
        for before, after in zip(values, restored):
            self.assertEqual(struct.pack('>d', before), struct.pack('>d', after), (before, after))

    def test_nested_literal_marker_and_prototype_keys_are_not_interpreted(self):
        literal = {MARKER: {'mantissa': [0, 0, 195], 'exp': -1},
                   '__proto__': {'hp': 0.1}, 'nested': [{MARKER: 19.5}],
                   'bool': True, 'integer': 20, 'null': None}
        self.assertEqual(self.unpack_node(literal), literal)

    def test_integers_and_plain_shapes_pass_unchanged(self):
        value = {'hp': 20, 'items': [True, None, 'text', {'count': 64}]}
        self.assertEqual(pack_event(value), value)
        self.assertIsNot(pack_event(value), value)
        self.assertEqual(pack_event(20.0), 20)
        self.assertEqual(self.unpack_node(value), value)

    def test_nonfinite_nonjson_and_depth_fail_closed(self):
        for value in (math.inf, -math.inf, math.nan, object(), {1: 'bad'}):
            with self.subTest(type=type(value)):
                with self.assertRaises(ValueError):
                    pack_event(value)
        nested = 0.1
        for _ in range(65):
            nested = [nested]
        with self.assertRaises(ValueError):
            pack_event(nested)
        # Existing shim safe-integer policy is not relaxed by this carriage.
        with self.assertRaises(ValueError):
            snapshot(pack_event({'hp': 2**53}))


if __name__ == '__main__':
    unittest.main()
