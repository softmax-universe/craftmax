# Offline capacity and cost arithmetic

Run from the repository root (Python 3 stdlib only):

    python3 ops/capacity.py --help
    python3 ops/capacity.py
    python3 ops/capacity.py measurements.json --json
    python3 -m unittest discover -s ops -p test_capacity.py

With no file, every input is unknown. The table still enumerates 1,000, 3,000
and 10,000 helpers; unavailable results name their missing dependencies.
No committed physical measurements or prices currently qualify this model.
This offline slice does NOT close docs/ideas/capacity-cost-model.md or issue #81.
Physical acceptance remains unqualified, including when an input asserts physical
provenance: the calculator cannot verify source authenticity, workload match,
latency, world effects, instance specification, headroom or sustained soak.
There is no launch cost threshold, provider selection or production sizing claim.
The calculator makes no network calls, purchases or infrastructure changes.

## Input contract

`capacity-input.schema.json` describes the JSON shape; the CLI also validates
cross-field constraints without a JSON Schema dependency. Omit an unknown field;
do not insert a zero, null, guessed price or fake-wire observation to fill it.
All supplied numeric values must be finite and nonnegative (booleans and strings
are rejected). Capacity and owners/helper must be positive; fractions are [0,1],
billing hours/day are [0,24], and activity shares sum exactly to one. Unknown
fields, wrong units, duplicate activity names and absent provenance are errors.

Each scalar is a measurement record:

    {"value": 2, "unit": "USD/instance-hour", "provenance": {
      "kind": "synthetic", "environment": "offline",
      "source": "invented arithmetic example, not a quote or physical evidence"
    }}

Kinds: `measured`, `synthetic`, `quote`. Environments: `physical-paper`, `offline`,
`fake-wire`, `billing`. Source is a nonempty evidence reference (e.g. artifact URI,
measurement date/hardware/workload notes, or price quote with date and terms).
The complete input and provenance are echoed in JSON output. Text output carries
the scenario qualification; retain the source JSON alongside the text report.
Any synthetic record marks the whole result `synthetic-scenario`.

Top-level fields (all optional):

| Field | Meaning / required unit |
| --- | --- |
| `capacity` | `{basis, helpers_per_instance}`; basis `physical` or `synthetic` |
| `capacity.helpers_per_instance` | `helpers/instance`; positive simultaneous helpers for the same instance/workload as the price |
| `activities` | Nonempty list of named activities, weighted by helper-hours |
| `activities[].share` | `fraction`; helper-hour share, not owner count |
| `activities[].steps` | `steps/helper-hour` within that activity |
| `activities[].requests` | `requests/helper-hour` BEFORE cache, within activity |
| `activities[].cache_hit_rate` | `fraction` of requests served from cache |
| `prices.compute_price` | `USD/instance-hour` |
| `prices.request_price` | `USD/request`, per cache miss |
| `prices.cache_hit_price` | `USD/cache-hit`; explicitly zero only if known free |
| `billing_hours_per_day` | `hours/day`; operating AND billed hours in the scenario |
| `active_owners_per_helper` | `active-owners/helper`; unique active owners/day divided by scenario helpers |

Physical capacity requires kind `measured` AND environment `physical-paper`.
Offline/fake-wire/synthetic records cannot be labelled physical. The `ops/load`
fake-adapter rig measures wire/rig behavior, not physical helpers/instance.
Synthetic capacity requires kind `synthetic` and produces scenario instances only;
`physical_instances` remains unavailable. Physical-labelled capacity is still an
assertion, not acceptance proof. Do not relabel synthetic inputs as measurements.

## Arithmetic and boundaries

For H simultaneous helpers and capacity C, instances I = ceil(H/C).
Activity-weighted steps/helper-hour = sum(share * steps). Requests likewise.
Misses/helper-hour = sum(share * requests * (1-hit_rate)); hits use hit_rate.
Model USD/hour = H * (misses * request_price + hits * cache_hit_price).
Compute USD/hour = I * compute_price; total is compute + model.
USD/helper-hour = total/H. Daily total = total * billing_hours_per_day.
USD/active-owner-day = daily total/(H * active_owners_per_helper).
Each helper tier has its own ceiling and consequently its own unit cost.

An absent activity rate or hit rate is unknown, not zero. Zero-share activities
need no rates. Known zero requests need no hit rate or model prices. A price is
required only for a positive billable quantity. Cache hits are NOT silently free;
set an explicit zero hit price if that is the known treatment. Even with zero
billing hours, hourly dependencies remain required for daily results.

Prices must be explicit effective per-request/per-hit prices for the measured
workload. Token-based tariffs, prompt-cache discounts, batch pricing and variable
request sizes can be converted offline with [token-cost.py](token-cost.README.md)
using measured tokens and explicit dated terms; neither tool infers a provider,
model or token price. No commercial
terms, storage/network/fixed overhead, taxes, billing minima or reservation
commitments are inferred. Totals cover only the specified compute and model
components. The daily formula applies only to a constant fleet/workload operated
and billed for the same supplied window; it cannot describe always-on compute
with intermittent helper activity. Omit the daily input for unknown billing.
Owner ratio must be independently supplied, not inferred from helper counts.

Decimal arithmetic is used for unit conversion and ceilings. JSON output values
are decimal strings (null for unavailable) so downstream consumers do not lose
precision to binary floats; division uses Python Decimal's 28-digit precision.
Inputs must be representable within that arithmetic context; arithmetic overflow
is an input error, not a zero or infinity result.

## Labelled synthetic regression example

The fixture in `test_capacity.py` is invented: 300 helpers/instance, 2 USD/instance-
hour, 25% work at 120 steps and 8 requests/helper-hour, 75% idle at zero, 50%
work-request cache hits, .01 USD/miss, .001 USD/hit, 8 billed operating hours/day,
and .5 active owners/helper. It yields 4/10/34 scenario instances, 30 steps and
2 requests/helper-hour, .011 model USD/helper-hour. At 1,000 helpers the hourly
total is 19 USD, daily 152 USD and .304 USD/active-owner-day. These are arithmetic
checks only, NOT estimates or evidence about any real deployment.

Required invariant: keep unknowns explicit and physical acceptance unqualified.
Suggested mechanism for future physical qualification: attach reproducible
same-workload physical Paper measurements, instance specs, sustained world and
latency observations plus explicit matching price/billing/owner-day evidence.
That evidence and launch/install guidance remain outside this offline slice.
