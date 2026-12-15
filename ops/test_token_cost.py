"""Invented offline arithmetic fixtures; not provider prices or physical evidence."""
from copy import deepcopy
from decimal import Decimal as D
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import capacity

SCRIPT = Path(__file__).with_name("token-cost.py")
SPEC = importlib.util.spec_from_file_location("token_cost", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
token_cost = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(token_cost)
P = {"kind": "measured", "environment": "offline", "source": "invented test fixture"}


def row(name, inputs=0, outputs=0, reads=0, writes=0, hit=False):
    return dict(id=name, input_tokens=inputs, output_tokens=outputs,
                cache_read_tokens=reads, cache_write_tokens=writes, response_cache_hit=hit)


def fixture():
    return {"provenance": deepcopy(P), "requests": [
        row("a", 1000, 500, 200, 100), row("b", 3000, 100, 1000, 500),
        row("cached-a", hit=True), row("cached-b", hit=True)],
        "tariff": {"effective_date": "2026-01-01", "provenance": {
            **P, "kind": "quote", "source": "invented dated test tariff"},
            "input_usd_per_million": D("2"), "output_usd_per_million": D("8"),
            "cache_read_usd_per_million": D("0.5"),
            "cache_write_usd_per_million": D("3"), "response_cache_hit_usd": D("0.001")}}


def measurement(value, unit):
    return {"value": D(str(value)), "unit": unit, "provenance": deepcopy(P)}


class TokenCostTests(unittest.TestCase):
    def test_variable_size_cache_golden(self):
        data = fixture()
        result = token_cost.convert(data)
        self.assertEqual(result["sample"]["request_price"]["total_usd"], D("0.0116"))
        self.assertEqual(result["prices"]["request_price"]["value"], D("0.0058"))
        self.assertEqual(result["prices"]["cache_hit_price"]["value"], D("0.001"))
        self.assertEqual(result["cache_hit_rate"]["value"], D("0.5"))
        self.assertEqual(result["missing_inputs"], {})
        self.assertEqual(result["inputs"], data)
        self.assertIn("2026-01-01", result["prices"]["request_price"]["provenance"]["source"])
        self.assertEqual(data, fixture())  # conversion does not mutate input

    def test_project_totals_and_qualification(self):
        for synthetic in (False, True):
            for tariff_synthetic in (False, True):
                data = fixture()
                if synthetic:
                    data["provenance"]["kind"] = "synthetic"
                if tariff_synthetic:
                    data["tariff"]["provenance"]["kind"] = "synthetic"
                result = token_cost.convert(data)
                scenario = {"prices": result["prices"], "activities": [{
                    "name": "sample workload", "share": measurement(1, "fraction"),
                    "requests": measurement(4, "requests/helper-hour"),
                    "cache_hit_rate": result["cache_hit_rate"]}]}
                projection = capacity.project(scenario)
                self.assertEqual(projection["qualification"], "synthetic-scenario"
                                 if synthetic or tariff_synthetic else "input-based-projection")
                for item in projection["projections"]:
                    self.assertEqual(D(item["model_usd_per_hour"]["value"]),
                                     D(item["helpers"]) * D("0.0136"))
                    self.assertIsNone(item["physical_instances"]["value"])
                self.assertIn("unqualified", projection["physical_acceptance"])

    def test_zero_tokens_need_no_tariff_but_hit_is_not_free(self):
        data = {"requests": [row("zero"), row("hit", hit=True)], "provenance": P}
        result = token_cost.convert(data)
        self.assertEqual(result["prices"]["request_price"]["value"], 0)
        self.assertNotIn("cache_hit_price", result["prices"])
        self.assertEqual(result["missing_inputs"]["cache_hit_price"], ["tariff.response_cache_hit_usd"])
        data["tariff"] = {"effective_date": "2026-01-01", "provenance": P,
                          "response_cache_hit_usd": 0}
        self.assertEqual(token_cost.convert(data)["prices"]["cache_hit_price"]["value"], 0)

    def test_missing_tariffs_and_counts_are_unknown_not_zero(self):
        for field in token_cost.RATES:
            data = fixture()
            del data["tariff"][field]
            result = token_cost.convert(data)
            key = "cache_hit_price" if field == "response_cache_hit_usd" else "request_price"
            self.assertNotIn(key, result["prices"])
            self.assertIn("tariff." + field, result["missing_inputs"][key])
        for field in token_cost.COUNTS:
            data = fixture()
            del data["requests"][0][field]
            result = token_cost.convert(data)
            self.assertNotIn("request_price", result["prices"])
            self.assertIn("requests[0]." + field, result["missing_inputs"]["request_price"])

    def test_empty_and_single_groups(self):
        data = fixture()
        data["requests"] = []
        result = token_cost.convert(data)
        self.assertEqual(result["prices"], {})
        self.assertNotIn("cache_hit_rate", result)
        for hit in (True, False):
            data["requests"] = [row("one", hit=hit)]
            result = token_cost.convert(data)
            self.assertEqual(result["cache_hit_rate"]["value"], int(hit))
            self.assertEqual(set(result["prices"]), {"cache_hit_price" if hit else "request_price"})

    def test_reject_bad_numeric_inputs(self):
        for field in (*token_cost.COUNTS, *token_cost.RATES):
            values = [True, -1, float("inf"), float("nan"), D("-Infinity"), "1", None]
            if field in token_cost.COUNTS:
                values.append(D("0.1"))
            for value in values:
                with self.subTest(field=field, value=value):
                    data = fixture()
                    target = data["requests"][0] if field in token_cost.COUNTS else data["tariff"]
                    target[field] = value
                    with self.assertRaises(ValueError):
                        token_cost.convert(data)

    def test_inconsistent_accounting(self):
        for change in ({"cache_read_tokens": 1001}, {"cache_write_tokens": 801},
                       {"response_cache_hit": True}, {"response_cache_hit": 1}):
            data = fixture()
            data["requests"][0].update(change)
            with self.assertRaises(ValueError):
                token_cost.convert(data)
        data = fixture()
        data["requests"][1]["id"] = "a"
        with self.assertRaises(ValueError):
            token_cost.convert(data)

    def test_contract_errors(self):
        for where, key, value in [("tariff", "effective_date", "2026-02-30"),
                                  ("tariff", "effective_date", "20260101"),
                                  ("tariff", "provenance", {}),
                                  ("tariff", "unknown", 1),
                                  ("input", "provenance", {}),
                                  ("input", "requests", None),
                                  ("input", "unknown", 1)]:
            data = fixture()
            (data if where == "input" else data[where])[key] = value
            with self.assertRaises(ValueError):
                token_cost.convert(data)

    def test_importlib_from_root_without_pythonpath(self):
        env = dict(os.environ)
        env.pop("PYTHONPATH", None)
        code = (
            "import importlib.util, sys; before = list(sys.path); "
            "spec = importlib.util.spec_from_file_location('token_cost', 'ops/token-cost.py'); "
            "module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module); "
            "assert sys.path == before; "
            "result = module.convert({'requests': [], 'provenance': "
            "{'kind': 'measured', 'environment': 'offline', 'source': 'test'}}); "
            "assert result['prices'] == {}"
        )
        run = subprocess.run([sys.executable, "-c", code], env=env,
                             cwd=SCRIPT.resolve().parent.parent,
                             capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr)

    def test_cli_decimal_roundtrip_and_error(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "usage.json"
            path.write_text(token_cost.dumps_decimal(fixture()))
            run = subprocess.run([sys.executable, str(SCRIPT), str(path)],
                                 capture_output=True, text=True)
            self.assertEqual(run.returncode, 0, run.stderr)
            result = json.loads(run.stdout, parse_float=D)
            self.assertIsInstance(result["prices"]["request_price"]["value"], D)
            capacity.project({"prices": result["prices"], "activities": [{
                "name": "sample", "share": measurement(1, "fraction"),
                "requests": measurement(4, "requests/helper-hour"),
                "cache_hit_rate": result["cache_hit_rate"]}]})
            path.write_text('{"provenance": {}, "requests": []}')
            run = subprocess.run([sys.executable, str(SCRIPT), str(path)],
                                 capture_output=True, text=True)
            self.assertEqual(run.returncode, 2)
            self.assertIn("token-cost:", run.stderr)
            self.assertEqual(run.stdout, "")

    def test_cli_help(self):
        run = subprocess.run([sys.executable, str(SCRIPT), "--help"],
                             capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr)


if __name__ == "__main__":
    unittest.main()
