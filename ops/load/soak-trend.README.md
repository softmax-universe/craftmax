# Offline resource trend audit (partial #80)

## Required invariant

This analyzer evaluates caller thresholds on supplied point samples. It never
qualifies T-SOAK-24h, physical execution, continuous sampling, helper survival,
peak memory, production capacity or recovery. Even 24 hours of timestamps are
only a timestamp span: provenance and continuity are not authenticated here.
Exit 0 means only that every metric met the supplied audit criteria. Thresholds
are caller choices, NOT approved launch gates. No live process, model, network,
server or soak is started. Existing retained captures are not rewritten.

## Suggested mechanism

Node 22+, from the repository root (all numeric options are required):

    node ops/load/soak-trend.mjs \
      --input docs/evidence/load/wire-baseline/fleet-3000.json \
      --warmup-ms 10000 --min-duration-ms 3600000 \
      --max-gap-ms 60000 --min-coverage 1 \
      --max-rss-per-hour 0 --max-heap-per-hour 0 \
      --max-fds-per-hour 0 --max-log-bytes-per-hour 0

These example zeros are deliberately illustrative, not recommended limits.
The retained short fleet capture cannot pass this example's duration requirement
and lacks log bytes. `fleet.mjs` still collects point samples only; it neither
fits trends nor measures log growth. JSON output is a new audit result, not a
replacement for raw captures or their manifests.

Pure API: `analyzeCapture(capture, {warmupMs, minDurationMs, maxGapMs,
minCoverage, maxSlopes: {rss, heapUsed, openFds, logBytes}})` returns the same
report. `parseCapture(text)` and `readCapture(path)` provide bounded JSON input.
The pure API limits sample count; callers holding parsed objects own their
object byte budget. The CLI caps input at 16 MiB and 100,000 samples, accepts
regular files only, and performs no writes. Capture span/options are capped at
366 days and numeric values at Number.MAX_SAFE_INTEGER. Diagnostics never
reflect input payloads, paths or exception bodies.

## Input and math

Input is one JSON object with `samples`, matching the fleet report's shape:

    {"samples":[
      {"elapsedMs":0,"rss":100,"heapUsed":80,"openFds":10,"logBytes":0},
      {"elapsedMs":3600000,"rss":100,"heapUsed":80,"openFds":10,"logBytes":0}
    ]}

`elapsedMs` is finite nonnegative elapsed wall milliseconds, strictly increasing
in input order; duplicate/backward timestamps are errors, never sorted away.
Resource values are finite nonnegative numbers (FDs integers). Omitted/null
metrics are missing, never zero. `logBytes` means cumulative bytes written for
the same capture, including rotated files; decreases indicate unknown/reset,
not negative log growth. Extra fields (e.g. fleet metadata) are ignored, never
reflected. `truncated: true` or a non-successful fleet `status` prevents a pass;
malformed JSON, invalid metrics and oversized inputs are errors. Undeclared
truncation or fabricated timestamps cannot be detected: provenance stays unknown.

Warmup is relative to the first sample, with samples at the cutoff included.
No interpolation supplies a sample at that cutoff. The audit window runs from
cutoff to the last timestamp (clamped to zero when all samples are warmup).
For each metric, ordinary least squares fits actual post-warmup timestamps in
hours against bytes or descriptors. A slope above its caller maximum by more
than `8 * Number.EPSILON * max(abs(slope), maximum)` is an exceedance; this
relative-only floating-point allowance avoids exact-limit roundoff failures
without an absolute floor that hides tiny growth at a zero limit. Slopes are
descriptive, not statistical confidence bounds or
proof of no leak; GC oscillations, peaks and unobserved intervals remain unknown.

Coverage = covered milliseconds / audit-window milliseconds. An adjacent pair
covers its whole interval only when both metric values exist and the gap is at
most `maxGapMs`. Missing pairs, excessive gaps and the leading cutoff gap add
zero coverage. Reports include counts, metric span, covered duration, coverage,
maximum observed gap and unknown reasons. Missing metric samples always prevent
that metric passing, even when a caller permits partial temporal coverage.
At least two usable samples and the explicit minimum post-warmup duration are
required. A known exceedance takes precedence over unknowns, which are retained.

Exit codes:

- 0: within caller thresholds on all four metrics (audit only).
- 1: at least one measured slope exceeds a caller threshold; other unknowns remain.
- 2: invalid arguments/input, malformed/oversized JSON, or unreadable/non-file input.
- 3: insufficient duration, coverage, samples, missing metrics, reset or truncation.

Run `node --test ops/load/soak-trend.test.mjs`. Tests use offline synthetic
fixtures; no test qualifies physical execution or the original #80 soak gate.
