"""All numbers below are labelled synthetic fixtures, never measured capacity."""
import copy
from decimal import Decimal
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import capacity


def m(value, field):
    return {"value": value, "unit": capacity.UNITS[field], "provenance": {
        "kind": "synthetic", "environment": "offline",
        "source": "unit-test invented arithmetic fixture; not physical evidence"}}


def fixture():
    return {
        "capacity": {"basis": "synthetic", "helpers_per_instance": m(300, "helpers_per_instance")},
        "prices": {"compute_price": m(2, "compute_price"),
                   "request_price": m(0.01, "request_price"),
                   "cache_hit_price": m(0.001, "cache_hit_price")},
        "billing_hours_per_day": m(8, "billing_hours_per_day"),
        "active_owners_per_helper": m(0.5, "active_owners_per_helper"),
        "activities": [
            {"name": "working", "share": m(0.25, "share"), "steps": m(120, "steps"),
             "requests": m(8, "requests"), "cache_hit_rate": m(0.5, "cache_hit_rate")},
            {"name": "idle", "share": m(0.75, "share"), "steps": m(0, "steps"),
             "requests": m(0, "requests")}],
    }


class CapacityTests(unittest.TestCase):
    def value(self, result, name, row=0):
        return Decimal(result["projections"][row][name]["value"])

    def test_units_weighting_cache_and_ceil(self):
        result = capacity.project(fixture())
        self.assertEqual(result["qualification"], "synthetic-scenario")
        self.assertEqual([int(self.value(result, "scenario_instances", i)) for i in range(3)],
                         [4, 10, 34])
        self.assertEqual([r["helpers"] for r in result["projections"]], [1000, 3000, 10000])
        self.assertEqual(self.value(result, "steps_per_hour"), 30000)
        self.assertEqual(self.value(result, "requests_per_hour_before_cache"), 2000)
        # 1000 misses * .01 + 1000 hits * .001, not 2000 billed misses.
        self.assertEqual(self.value(result, "model_usd_per_hour"), 11)
        self.assertEqual(self.value(result, "compute_usd_per_hour"), 8)
        self.assertEqual(self.value(result, "total_usd_per_hour"), 19)
        self.assertEqual(self.value(result, "total_usd_per_day"), 152)
        self.assertEqual(self.value(result, "usd_per_helper_hour"), Decimal(".019"))
        self.assertEqual(self.value(result, "usd_per_active_owner_day"), Decimal(".304"))
        self.assertIsNone(result["projections"][0]["physical_instances"]["value"])
        self.assertIn("unqualified", result["physical_acceptance"])
        self.assertEqual(result["inputs"], fixture())

    def test_ceiling_is_exact_at_decimal_boundary(self):
        data = fixture()
        data["capacity"]["helpers_per_instance"]["value"] = Decimal(
            "999.99999999999999999999999999999")
        self.assertEqual(self.value(capacity.project(data), "scenario_instances"), 2)
        data["capacity"]["helpers_per_instance"]["value"] = 1000
        self.assertEqual(self.value(capacity.project(data), "scenario_instances"), 1)

    def test_malformed_objects_fail_as_input_errors(self):
        for candidate in (None, [], {"capacity": None}, {"prices": None},
                          {"activities": [None]}):
            with self.subTest(candidate=candidate), self.assertRaises(ValueError):
                capacity.project(candidate)
        for field in ("kind", "environment"):
            data = fixture()
            data["prices"]["compute_price"]["provenance"][field] = []
            with self.assertRaises(ValueError):
                capacity.project(data)

    def test_no_input_means_named_unknowns(self):
        result = capacity.project({})
        for row in result["projections"]:
            for key, metric in row.items():
                if key != "helpers":
                    self.assertIsNone(metric["value"], key)
                    self.assertTrue(metric["missing_inputs"], key)
        missing = result["projections"][0]["usd_per_active_owner_day"]["missing_inputs"]
        self.assertEqual(missing, ["active_owners_per_helper", "activities",
                                  "billing_hours_per_day", "capacity.helpers_per_instance",
                                  "prices.compute_price"])

    def test_missing_dependencies_do_not_hide_known_metrics(self):
        for field, metric in (("billing_hours_per_day", "total_usd_per_day"),
                              ("active_owners_per_helper", "usd_per_active_owner_day")):
            data = fixture()
            del data[field]
            result = capacity.project(data)
            self.assertEqual(self.value(result, "total_usd_per_hour"), 19)
            self.assertIn(field, result["projections"][0][metric]["missing_inputs"])
        data = fixture()
        del data["prices"]["request_price"]
        row = capacity.project(data)["projections"][0]
        self.assertEqual(row["model_usd_per_hour"]["missing_inputs"], ["prices.request_price"])
        self.assertEqual(row["compute_usd_per_hour"]["value"], "8")
        self.assertIsNone(row["total_usd_per_hour"]["value"])

    def test_cache_hits_are_not_assumed_free(self):
        data = fixture()
        del data["prices"]["cache_hit_price"]
        row = capacity.project(data)["projections"][0]
        self.assertEqual(row["model_usd_per_hour"]["missing_inputs"], ["prices.cache_hit_price"])
        data["prices"]["cache_hit_price"] = m(0, "cache_hit_price")
        self.assertEqual(self.value(capacity.project(data), "model_usd_per_hour"), 10)

    def test_no_cache_no_hit_price_needed_and_all_hits_no_miss_price(self):
        for hit_rate, removed, expected in ((0, "cache_hit_price", 20),
                                           (1, "request_price", 2)):
            data = fixture()
            data["activities"][0]["cache_hit_rate"] = m(hit_rate, "cache_hit_rate")
            del data["prices"][removed]
            self.assertEqual(self.value(capacity.project(data), "model_usd_per_hour"), expected)

    def test_cache_and_requests_are_required_not_defaulted(self):
        for field in ("requests", "cache_hit_rate"):
            data = fixture()
            del data["activities"][0][field]
            metric = capacity.project(data)["projections"][0]["model_usd_per_hour"]
            self.assertEqual(metric["missing_inputs"], ["activities[0]." + field])

    def test_zero_request_rate_requires_no_prices_or_cache(self):
        data = fixture()
        data["activities"][0]["requests"] = m(0, "requests")
        del data["activities"][0]["cache_hit_rate"]
        del data["prices"]["request_price"]
        del data["prices"]["cache_hit_price"]
        self.assertEqual(self.value(capacity.project(data), "model_usd_per_hour"), 0)

    def test_zero_share_requires_no_rates(self):
        data = fixture()
        data["activities"][0]["share"] = m(1, "share")
        data["activities"][1] = {"name": "unused", "share": m(0, "share")}
        self.assertEqual(self.value(capacity.project(data), "steps_per_hour"), 120000)

    def test_physical_cannot_be_fake_wire_or_synthetic(self):
        for kind in ("measured", "synthetic", "quote"):
            for environment in capacity.ENVIRONMENTS:
                data = fixture()
                data["capacity"]["basis"] = "physical"
                provenance = data["capacity"]["helpers_per_instance"]["provenance"]
                provenance.update(kind=kind, environment=environment)
                if kind == "measured" and environment == "physical-paper":
                    result = capacity.project(data)
                    self.assertEqual(self.value(result, "physical_instances"), 4)
                    self.assertIn("unqualified", result["physical_acceptance"])
                else:
                    with self.subTest(kind=kind, environment=environment), self.assertRaises(ValueError):
                        capacity.project(data)

    def test_reject_nonfinite_negative_bool_and_strings_everywhere(self):
        paths = [("capacity", "helpers_per_instance"),
                 ("billing_hours_per_day",), ("active_owners_per_helper",)]
        paths += [("prices", k) for k in fixture()["prices"]]
        paths += [("activities", 0, k) for k in ("share", "steps", "requests", "cache_hit_rate")]
        for path in paths:
            for bad in (-1, float("nan"), float("inf"), float("-inf"), True, "1", None):
                data = fixture()
                target = data
                for part in path:
                    target = target[part]
                target["value"] = bad
                with self.subTest(path=path, bad=bad), self.assertRaises(ValueError):
                    capacity.project(data)

    def test_strict_structure_units_and_ranges(self):
        data = fixture()
        mutations = [lambda d: d.update(typo=1),
                     lambda d: d["prices"]["compute_price"].update(unit="USD/hour"),
                     lambda d: d["capacity"]["helpers_per_instance"].update(value=0),
                     lambda d: d["active_owners_per_helper"].update(value=0),
                     lambda d: d["billing_hours_per_day"].update(value=25),
                     lambda d: d["activities"][0]["share"].update(value=0.5),
                     lambda d: d["activities"][0]["cache_hit_rate"].update(value=1.1),
                     lambda d: d["prices"]["compute_price"]["provenance"].update(source=" "),
                     lambda d: d["prices"]["compute_price"].pop("provenance"),
                     lambda d: d.update(activities=[]),
                     lambda d: d["activities"][1].update(name="working")]
        for mutate in mutations:
            candidate = copy.deepcopy(data)
            mutate(candidate)
            with self.assertRaises(ValueError):
                capacity.project(candidate)

    def test_committed_inputs_do_not_invent_capacity_or_model_prices(self):
        data = capacity.load_inputs(capacity.DEFAULT_INPUTS)
        for field in ("capacity", "activities", "billing_hours_per_day",
                      "active_owners_per_helper"):
            self.assertNotIn(field, data)
        prices = data["prices"]
        self.assertNotIn("request_price", prices)
        self.assertNotIn("cache_hit_price", prices)
        compute = prices["compute_price"]
        self.assertEqual(compute["unit"], "USD/instance-hour")
        self.assertEqual(compute["provenance"]["kind"], "quote")
        self.assertEqual(compute["provenance"]["environment"], "billing")
        self.assertTrue(compute["provenance"]["source"].strip())
        self.assertEqual(Decimal(str(compute["value"])), Decimal("1.428"))
        result = capacity.project(data)
        self.assertEqual(result["qualification"], "input-based-projection")
        self.assertIn("unqualified", result["physical_acceptance"])
        self.assertEqual([row["helpers"] for row in result["projections"]],
                         [1000, 3000, 10000])
        row = result["projections"][0]
        self.assertIsNone(row["scenario_instances"]["value"])
        self.assertIsNone(row["physical_instances"]["value"])
        self.assertIsNone(row["compute_usd_per_hour"]["value"])
        self.assertIsNone(row["usd_per_helper_hour"]["value"])
        self.assertIn("capacity.helpers_per_instance",
                      row["compute_usd_per_hour"]["missing_inputs"])
        self.assertIn("activities", row["usd_per_helper_hour"]["missing_inputs"])

    def test_cli_help_default_json_and_invalid_input(self):
        script = str(Path(capacity.__file__).resolve())
        def run(*args):
            return subprocess.run([sys.executable, script, *args], capture_output=True, text=True)
        self.assertEqual(run("--help").returncode, 0)
        self.assertIn("unavailable", run().stdout)
        default = json.loads(run("--json").stdout)
        explicit = json.loads(run(str(capacity.DEFAULT_INPUTS), "--json").stdout)
        self.assertEqual(default, explicit)
        self.assertEqual(len(default["projections"]), 3)
        self.assertEqual(Decimal(default["inputs"]["prices"]["compute_price"]["value"]),
                         Decimal("1.428"))
        self.assertIsNone(default["projections"][0]["usd_per_helper_hour"]["value"])
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "synthetic.json"
            file.write_text(json.dumps(fixture()))
            output = run(str(file), "--json")
            self.assertEqual(output.returncode, 0, output.stderr)
            self.assertEqual(json.loads(output.stdout)["qualification"], "synthetic-scenario")
            file.write_text('{"billing_hours_per_day": NaN}')
            output = run(str(file))
            self.assertEqual(output.returncode, 2)
            self.assertNotIn("Traceback", output.stderr)


if __name__ == "__main__":
    unittest.main()
