#!/usr/bin/env python3
"""Offline measured token counts + explicit dated USD tariffs -> capacity records."""
import argparse
from copy import deepcopy
from datetime import date
from decimal import Decimal
import importlib.util
import json
from pathlib import Path
import sys

# Resolve the sibling by file path for both CLI and importlib callers; do not
# depend on or mutate the caller's sys.path (nor import an unrelated capacity).
_CAPACITY_SPEC = importlib.util.spec_from_file_location(
    "_token_cost_capacity", Path(__file__).with_name("capacity.py"))
assert _CAPACITY_SPEC is not None and _CAPACITY_SPEC.loader is not None
capacity = importlib.util.module_from_spec(_CAPACITY_SPEC)
_CAPACITY_SPEC.loader.exec_module(capacity)

D = Decimal
COUNTS = ("input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens")
RATES = ("input_usd_per_million", "output_usd_per_million",
         "cache_read_usd_per_million", "cache_write_usd_per_million",
         "response_cache_hit_usd")


def text(value, path):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{path}: nonempty text required")


def provenance(value, path):
    # Reuse the capacity record validator without granting physical qualification.
    capacity.measurement({"value": 0, "unit": "USD/request", "provenance": value},
                         "request_price", path)


def count(value, path):
    n = capacity.number(value, path)
    if n != n.to_integral_value():
        raise ValueError(f"{path}: integer token count required")
    return int(n)


def validate(data):
    capacity.keys(data, ("requests", "provenance", "tariff"), "input")
    provenance(data.get("provenance"), "provenance")
    requests = data.get("requests")
    if not isinstance(requests, list):
        raise ValueError("requests: list required")
    names = set()
    for i, row in enumerate(requests):
        path = f"requests[{i}]"
        capacity.keys(row, ("id", "response_cache_hit", *COUNTS), path)
        text(row.get("id"), path + ".id")
        if row["id"] in names:
            raise ValueError(f"{path}: duplicate request id")
        names.add(row["id"])
        if not isinstance(row.get("response_cache_hit"), bool):
            raise ValueError(f"{path}: response_cache_hit boolean required")
        counts = {k: count(v, path + "." + k) for k, v in row.items() if k in COUNTS}
        if "input_tokens" in counts and sum(
                counts.get(k, 0) for k in ("cache_read_tokens", "cache_write_tokens")
        ) > counts["input_tokens"]:
            raise ValueError(f"{path}: cached input exceeds total input tokens")
        if row["response_cache_hit"] and any(counts.values()):
            raise ValueError(f"{path}: response-cache hit cannot also bill model tokens")
    if "tariff" in data:
        tariff = data["tariff"]
        capacity.keys(tariff, ("effective_date", "provenance", *RATES), "tariff")
        stamp = tariff.get("effective_date")
        try:
            if not isinstance(stamp, str) or date.fromisoformat(stamp).isoformat() != stamp:
                raise ValueError()
        except ValueError as exc:
            raise ValueError("tariff.effective_date: YYYY-MM-DD date required") from exc
        provenance(tariff.get("provenance"), "tariff.provenance")
        for k in RATES:
            if k in tariff:
                capacity.number(tariff[k], "tariff." + k)
    return data


def convert(data):
    """Return capacity-compatible prices/hit rate plus lossless inputs and unknowns.

    Input tokens INCLUDE disjoint cache reads and writes. Response-cache hits are
    whole responses with no model invocation, not prompt-cache token discounts.
    Averages are request-weighted, independently within misses and hits. Apply
    them only to this sampled workload, not arbitrary activity mixtures.
    """
    validate(data)
    tariff = data.get("tariff", {})
    rows = data["requests"]
    source = json.dumps(data, sort_keys=True, default=str, allow_nan=False)
    synthetic = any(isinstance(x, dict) and x.get("kind") == "synthetic"
                    for x in capacity.walk(data))
    kind = "synthetic" if synthetic else data["provenance"]["kind"]
    derived = {"kind": kind, "environment": "offline",
               "source": "token-cost derived from explicit inputs: " + source}

    def record(value, unit, usage_only=False):
        p = deepcopy(derived)
        if usage_only:
            p["kind"] = data["provenance"]["kind"]
        return {"value": value, "unit": unit, "provenance": p}

    def cost(row, index):
        missing = []
        if row["response_cache_hit"]:
            quantities = {"response_cache_hit_usd": D(1)}
        else:
            missing = [f"requests[{index}].{k}" for k in COUNTS if k not in row]
            if missing:
                return None, missing
            quantities = {
                "input_usd_per_million": D(str(row["input_tokens"]))
                - D(str(row["cache_read_tokens"])) - D(str(row["cache_write_tokens"])),
                "output_usd_per_million": D(str(row["output_tokens"])),
                "cache_read_usd_per_million": D(str(row["cache_read_tokens"])),
                "cache_write_usd_per_million": D(str(row["cache_write_tokens"])),
            }
        total = D(0)
        for rate, quantity in quantities.items():
            if quantity == 0:
                continue
            if rate not in tariff:
                missing.append("tariff." + rate)
            else:
                divisor = D(1) if rate == "response_cache_hit_usd" else D(1000000)
                total += quantity * D(str(tariff[rate])) / divisor
        return (None, missing) if missing else (total, [])

    prices, missing, groups = {}, {}, {}
    for hit, field, unit in ((False, "request_price", "USD/request"),
                             (True, "cache_hit_price", "USD/cache-hit")):
        members = [(i, row) for i, row in enumerate(rows) if row["response_cache_hit"] == hit]
        total, gaps = D(0), []
        for i, row in members:
            value, absent = cost(row, i)
            gaps.extend(absent)
            if value is not None:
                total += value
        if not members:
            gaps.append("requests.response_cache_hits" if hit else "requests.cache_misses")
        if gaps:
            missing[field] = sorted(set(gaps))
        else:
            prices[field] = record(total / len(members), unit)
        groups[field] = {"requests": len(members), "total_usd": None if gaps else total}
    result = {"prices": prices, "missing_inputs": missing, "sample": groups,
              "inputs": deepcopy(data),
              "qualification": "synthetic-scenario" if synthetic else "input-based-projection",
              "physical_acceptance": "unqualified: offline arithmetic, not physical evidence"}
    if rows:
        hits = sum(row["response_cache_hit"] for row in rows)
        result["cache_hit_rate"] = record(D(hits) / len(rows), "fraction", usage_only=True)
    else:
        missing["cache_hit_rate"] = ["requests"]
    return result


def dumps_decimal(value):
    """Emit Decimal as JSON numbers so capacity's numeric input needs no coercion."""
    if isinstance(value, D):
        return str(value)
    if isinstance(value, dict):
        return "{" + ",".join(json.dumps(k) + ":" + dumps_decimal(v)
                              for k, v in value.items()) + "}"
    if isinstance(value, list):
        return "[" + ",".join(dumps_decimal(v) for v in value) + "]"
    return json.dumps(value, allow_nan=False)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="JSON matching token-cost.schema.json")
    args = parser.parse_args(argv)
    try:
        data = json.loads(args.input.read_text(), parse_float=D)
        print(dumps_decimal(convert(data)))
        return 0
    except (ValueError, OSError, ArithmeticError) as exc:
        parser.exit(2, f"token-cost: {exc}\n")


if __name__ == "__main__":
    sys.exit(main())
