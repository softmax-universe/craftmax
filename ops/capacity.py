#!/usr/bin/env python3
"""Offline capacity/cost arithmetic; no measurements or prices are inferred."""
import argparse
from decimal import Decimal, InvalidOperation
import json
from pathlib import Path
import sys


UNITS = {
    "helpers_per_instance": "helpers/instance",
    "compute_price": "USD/instance-hour",
    "request_price": "USD/request",
    "cache_hit_price": "USD/cache-hit",
    "billing_hours_per_day": "hours/day",
    "active_owners_per_helper": "active-owners/helper",
    "share": "fraction",
    "steps": "steps/helper-hour",
    "requests": "requests/helper-hour",
    "cache_hit_rate": "fraction",
}
KINDS = {"measured", "synthetic", "quote"}
ENVIRONMENTS = {"physical-paper", "offline", "fake-wire", "billing"}
D = Decimal
DEFAULT_INPUTS = Path(__file__).resolve().with_name("capacity-inputs.json")


def load_inputs(path):
    return json.loads(Path(path).read_text(), parse_float=D)


def keys(obj, allowed, path):
    if not isinstance(obj, dict):
        raise ValueError(f"{path}: expected object")
    unknown = set(obj) - set(allowed)
    if unknown:
        raise ValueError(f"{path}: unknown fields {sorted(unknown)}")


def number(value, path):
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        raise ValueError(f"{path}: expected numeric value")
    try:
        result = D(str(value))
    except InvalidOperation as exc:
        raise ValueError(f"{path}: invalid number") from exc
    if not result.is_finite() or result < 0:
        raise ValueError(f"{path}: must be finite and nonnegative")
    return result


def measurement(record, field, path):
    keys(record, ("value", "unit", "provenance"), path)
    if set(record) != {"value", "unit", "provenance"}:
        raise ValueError(f"{path}: value, unit and provenance are required")
    value = number(record["value"], path)
    if record["unit"] != UNITS[field]:
        raise ValueError(f"{path}: expected unit {UNITS[field]}")
    p = record["provenance"]
    keys(p, ("kind", "environment", "source"), path + ".provenance")
    if (not isinstance(p.get("kind"), str) or p["kind"] not in KINDS
            or not isinstance(p.get("environment"), str) or p["environment"] not in ENVIRONMENTS):
        raise ValueError(f"{path}: invalid provenance kind/environment")
    if not isinstance(p.get("source"), str) or not p["source"].strip():
        raise ValueError(f"{path}: provenance source is required")
    if field in ("share", "cache_hit_rate") and value > 1:
        raise ValueError(f"{path}: fraction must be <= 1")
    if field == "billing_hours_per_day" and value > 24:
        raise ValueError(f"{path}: hours/day must be <= 24")
    if field in ("helpers_per_instance", "active_owners_per_helper") and value == 0:
        raise ValueError(f"{path}: must be positive")
    return value


def validate(data):
    keys(data, ("capacity", "activities", "prices", "billing_hours_per_day",
                "active_owners_per_helper"), "input")
    capacity = data.get("capacity")
    if "capacity" in data:
        keys(capacity, ("basis", "helpers_per_instance"), "capacity")
        if capacity.get("basis") not in ("physical", "synthetic"):
            raise ValueError("capacity.basis: expected physical or synthetic")
        if "helpers_per_instance" not in capacity:
            raise ValueError("capacity.helpers_per_instance: required")
        record = capacity["helpers_per_instance"]
        measurement(record, "helpers_per_instance", "capacity.helpers_per_instance")
        p = record["provenance"]
        if capacity["basis"] == "physical" and (
                p["kind"] != "measured" or p["environment"] != "physical-paper"):
            raise ValueError("physical capacity requires measured physical-paper provenance; "
                             "fake-wire/offline/synthetic capacity is not physical")
        if capacity["basis"] == "synthetic" and p["kind"] != "synthetic":
            raise ValueError("synthetic capacity requires synthetic provenance")
    prices = data.get("prices", {})
    keys(prices, ("compute_price", "request_price", "cache_hit_price"), "prices")
    for field, record in prices.items():
        measurement(record, field, "prices." + field)
    for field in ("billing_hours_per_day", "active_owners_per_helper"):
        if field in data:
            measurement(data[field], field, field)
    if "activities" in data:
        activities = data["activities"]
        if not isinstance(activities, list) or not activities:
            raise ValueError("activities: expected nonempty list")
        names, shares = set(), []
        for i, activity in enumerate(activities):
            path = f"activities[{i}]"
            keys(activity, ("name", "share", "steps", "requests", "cache_hit_rate"), path)
            name = activity.get("name")
            if not isinstance(name, str) or not name.strip() or name in names:
                raise ValueError(f"{path}: unique nonempty name required")
            names.add(name)
            if "share" not in activity:
                raise ValueError(f"{path}.share: required")
            for field in ("share", "steps", "requests", "cache_hit_rate"):
                if field in activity:
                    v = measurement(activity[field], field, path + "." + field)
                    if field == "share":
                        shares.append(v)
        if sum(shares) != 1:
            raise ValueError("activities.share: fractions must sum exactly to 1")
    return data


def available(value):
    # Decimal strings preserve exact monetary/unit arithmetic in JSON.
    return {"value": str(value), "missing_inputs": []}


def unavailable(*missing):
    return {"value": None, "missing_inputs": sorted(set(missing))}


def project(data):
    """Validate inputs and return independent, dependency-aware projections."""
    validate(data)
    def get(field):
        record = data.get("prices", {}).get(field, data.get(field))
        return None if record is None else D(str(record["value"]))

    def weighted(field):
        if "activities" not in data:
            return None, ["activities"]
        total, missing = D(0), []
        for i, a in enumerate(data["activities"]):
            share = D(str(a["share"]["value"]))
            if share == 0:
                continue
            if field not in a:
                missing.append(f"activities[{i}].{field}")
            else:
                total += share * D(str(a[field]["value"]))
        return (None, missing) if missing else (total, [])

    steps, steps_missing = weighted("steps")
    requests, req_missing = weighted("requests")
    misses, hits, model_missing = D(0), D(0), list(req_missing)
    if requests is not None:
        for i, a in enumerate(data["activities"]):
            share = D(str(a["share"]["value"]))
            if share == 0:
                continue
            rate = share * D(str(a["requests"]["value"]))
            if rate == 0:
                continue
            if "cache_hit_rate" not in a:
                model_missing.append(f"activities[{i}].cache_hit_rate")
                continue
            hit_rate = D(str(a["cache_hit_rate"]["value"]))
            hits += rate * hit_rate
            misses += rate * (1 - hit_rate)
    model_unit_cost = D(0)
    if not model_missing:
        for quantity, field in ((misses, "request_price"), (hits, "cache_hit_price")):
            price = get(field)
            if quantity != 0 and price is None:
                model_missing.append("prices." + field)
            elif price is not None:
                model_unit_cost += quantity * price
    cap = data.get("capacity")
    capacity_value = None if cap is None else D(str(cap["helpers_per_instance"]["value"]))
    synthetic = any(
        isinstance(x, dict) and x.get("kind") == "synthetic"
        for x in walk(data)
    )
    rows = []
    for helpers in (1000, 3000, 10000):
        instances = None
        if capacity_value is not None:
            numerator, denominator = capacity_value.as_integer_ratio()
            # Integer ceiling avoids Decimal division rounding just above an integer.
            instances = D((helpers * denominator + numerator - 1) // numerator)
        compute_missing = []
        if instances is None:
            compute_missing.append("capacity.helpers_per_instance")
        if get("compute_price") is None:
            compute_missing.append("prices.compute_price")
        compute = None if compute_missing else instances * get("compute_price")
        missing = compute_missing + model_missing
        hourly = None if missing else compute + D(helpers) * model_unit_cost
        day_missing = list(missing)
        if get("billing_hours_per_day") is None:
            day_missing.append("billing_hours_per_day")
        daily = None if day_missing else hourly * get("billing_hours_per_day")
        owner_missing = list(day_missing)
        if get("active_owners_per_helper") is None:
            owner_missing.append("active_owners_per_helper")
        rows.append({
            "helpers": helpers,
            "scenario_instances": unavailable("capacity.helpers_per_instance") if cap is None
            else available(instances),
            "physical_instances": available(instances) if cap and cap["basis"] == "physical"
            else unavailable("capacity.physical_helpers_per_instance"),
            "steps_per_hour": unavailable(*steps_missing) if steps is None
            else available(D(helpers) * steps),
            "requests_per_hour_before_cache": unavailable(*req_missing) if requests is None
            else available(D(helpers) * requests),
            "compute_usd_per_hour": unavailable(*compute_missing) if compute is None
            else available(compute),
            "model_usd_per_hour": unavailable(*model_missing) if model_missing
            else available(D(helpers) * model_unit_cost),
            "total_usd_per_hour": unavailable(*missing) if missing else available(hourly),
            "total_usd_per_day": unavailable(*day_missing) if day_missing else available(daily),
            "usd_per_helper_hour": unavailable(*missing) if missing else available(hourly / helpers),
            "usd_per_active_owner_day": unavailable(*owner_missing) if owner_missing
            else available(daily / (D(helpers) * get("active_owners_per_helper"))),
        })
    return {"qualification": "synthetic-scenario" if synthetic else "input-based-projection",
            "physical_acceptance": "unqualified: input provenance is asserted, not verified; "
            "no production sizing or launch acceptance",
            "inputs": data, "projections": rows}


def walk(value):
    yield value
    if isinstance(value, dict):
        for item in value.values():
            yield from walk(item)
    elif isinstance(value, list):
        for item in value:
            yield from walk(item)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", nargs="?", type=Path, default=DEFAULT_INPUTS,
                        help="provenance-tagged JSON (default: sibling capacity-inputs.json)")
    parser.add_argument("--json", action="store_true", help="emit exact decimal strings and provenance")
    args = parser.parse_args(argv)
    try:
        result = project(load_inputs(args.input))
        if args.json:
            print(json.dumps(result, indent=2, default=str, allow_nan=False))
        else:
            print(result["qualification"] + "; " + result["physical_acceptance"])
            for row in result["projections"]:
                print(f"\n{row['helpers']} helpers")
                for key, metric in row.items():
                    if key == "helpers":
                        continue
                    text = metric["value"]
                    if text is None:
                        text = "unavailable (missing: " + ", ".join(metric["missing_inputs"]) + ")"
                    print(f"  {key}: {text}")
        return 0
    except (ValueError, OSError, ArithmeticError) as exc:
        parser.exit(2, f"capacity: {exc}\n")


if __name__ == "__main__":
    sys.exit(main())
