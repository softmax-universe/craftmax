# Offline token-cost conversion

    python3 ops/token-cost.py usage.json > converted.json
    python3 -m unittest discover -s ops -p test_token_cost.py

No network, inference, resource purchase, price lookup or model choice occurs.
This is arithmetic from asserted inputs, not physical capacity qualification,
production sizing, a launch decision, or closure of issue #81.

## Input and accounting

`token-cost.schema.json` describes the input. Supply one homogeneous workload
sample under a single explicit tariff (split samples for different terms/dates).
Each request has a unique nonempty `id` and boolean `response_cache_hit`.
For model calls supply all four integer counts, including explicit zeros:

- `input_tokens`: TOTAL input including disjoint cache reads and writes.
- `cache_read_tokens`, `cache_write_tokens`: subsets of input, not extra tokens.
  Their sum must not exceed input. Normalize provider usage to this convention
  before conversion; overlapping or inclusive write/read accounting is invalid.
- `output_tokens`: billable output under the supplied terms.

Whole-response cache hits make no model call; all supplied token counts must be
zero. They are NOT prompt-cache hits: a model call with cached input remains a
response-cache miss and still pays for output and other billable tokens.

Top-level `provenance` identifies the usage sample. `tariff`, if supplied, requires
an `effective_date` (valid YYYY-MM-DD) and its own `provenance`. Each provenance
has capacity-compatible `kind` (`measured`, `synthetic`, `quote`), `environment`
(`physical-paper`, `offline`, `fake-wire`, `billing`) and nonempty `source`.
The date records supplied applicability, not verified validity or a lookup key.
References/terms/workload/window belong in source. Do not put private prompts,
credentials or personal data in input: inputs are echoed and embedded in records.

Optional tariff fields are explicit numeric USD rates (not strings):

    input_usd_per_million
    output_usd_per_million
    cache_read_usd_per_million
    cache_write_usd_per_million
    response_cache_hit_usd

The first four bill per million tokens. Cache-write price is the full effective
price for the write subset, not a surcharge added to normal input price. Include
any known discounts in explicit effective rates. No batch/fixed overhead, storage,
tax, minimum billing, rounding regime or commercial policy is inferred.

All numbers must be finite/nonnegative, booleans are not counts or rates, and
counts must be integers. Missing count is unknown, not zero. Missing tariff is
unknown for a positive quantity; an explicit zero rate is known free. Zero tokens
need no corresponding rate. Missing observations for an entire hit/miss group
leave its price unavailable, even if a tariff is supplied. An empty sample has
no measured hit rate. Unknown fields and inconsistent accounting are rejected.

## Arithmetic and capacity integration

For a model call:

    uncached = input_tokens - cache_read_tokens - cache_write_tokens
    USD = (uncached * input_rate + output_tokens * output_rate
           + cache_read_tokens * read_rate + cache_write_tokens * write_rate) / 1000000

`prices.request_price` is the mean USD over response-cache MISSES, not all calls;
`prices.cache_hit_price` is the mean explicit USD over whole-response hits.
`cache_hit_rate` is whole-response hits / total requests. These are request-weighted
means, never the unweighted average of differently sized batch averages.
`sample` retains group sizes and total USD (null if unknown). `missing_inputs`
names unknown counts/rates/groups. Unavailable measurement records are omitted,
not manufactured with null or zero values.

In Python, load the module with importlib (filename is `token-cost.py`) and call
`convert(data)`. Merge result `prices` into capacity input `prices`, and set the
matching activity's `cache_hit_rate` to the returned record. Supply that activity's
independently measured requests/helper-hour before cache. Apply generated prices
only to the same workload distribution: capacity has global prices, so do NOT
apply per-activity averages to unrelated activities or average rates by helper-hour
when request sizes differ. Pool matching request samples first, or project each
homogeneous scenario separately. No helper/request/time rate is inferred here.

The CLI emits Decimal values as JSON NUMBER literals. Reload with
`json.load(file, parse_float=Decimal)` to preserve precision and directly reuse
records in `capacity.project()` (capacity intentionally rejects numeric strings).
Only copy the documented records, not the converter's entire result object.
Division uses Python Decimal's 28-digit context, as capacity does: nonterminating
means/rates are rounded there, so totals may differ in the final context digit.
Inputs must be representable in that context; arithmetic overflow is an error.

Every derived record has offline provenance whose source retains the complete
input, including usage references and dated tariff. Any synthetic input marks
cost records synthetic, keeping `capacity.project()` synthetic qualification;
measured usage plus quoted rates remains input-based, never verified physical
acceptance. `inputs` retains the original structured data too. Keep the full JSON
alongside derived records. No authenticity or representativeness is inferred.

## Invented exact regression golden

Tests use two model calls: (input/output/read/write) = (1000/500/200/100) and
(3000/100/1000/500), with invented per-million rates 2/8/0.5/3 USD, and two
whole-response cache hits at invented 0.001 USD each. Model-call total is 0.0116,
mean miss price 0.0058, response hit rate 0.5. At four requests/helper-hour this
is 0.0136 USD/helper-hour (13.6 USD/hour for 1,000 helpers), not an estimate of
any real provider or deployment. Fixtures are arithmetic only, not measurements.
