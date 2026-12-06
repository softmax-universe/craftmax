# Historical pre-build-integration run (not current-source evidence)

This report and adjacent JSON retain the earlier worker-a4 measurements. They
predate the public reducer's build-controller integration and are not final-head
native acceptance. The refreshed [current-source report](../README.md) supersedes
this run. The original tape is retained at [../haul-aide.json.gz](../haul-aide.json.gz).
Relative runbook links below are historical locations in the original report.

Measured on `hermes-worker-a4`, Linux x86_64, Intel Xeon Platinum 8488C, 16
logical CPUs, Node 22.23.5. This is a shared pool worker, not an isolated capacity
host. Wall times include contention; compute counts are the engine's recorded
cumulative counters. One serial job is evidence for packaging, not fleet sizing.

## Actual result

The existing real Paper haul test delivered **640/640** mixed items across twelve
blocks, with **zero claim/reach refusals** and agreeing wire, owner-client and
RCON views (`1 test, 1 pass, 0 fail/cancel/skip`). Its actual input/receipt tape
contains **44 reducer events and 43 actions** (the last reply receipt emits none).

The tape was then re-executed through the real pinned AIDE backend's
`surface.event` → canonical bubblewrap policy path, one policy process per event.
All **44/44 actions-and-memory outputs** matched; **44 policy exit-0 logs** and
final durable memory were verified. This baseline is an **AIDE replay of actual
Paper receipts**, not a claim of a new live AIDE-driven Paper haul. There were
**zero live model calls**. The compressed [AIDE tape](../haul-aide.json.gz) preserves
all normalized events, outputs and baseline provenance; nothing is synthesized.

Both QuickJS Wasm variants then passed **44/44 steps, 43/43 staged actions**, exact
reducer-output bytes and persisted memory. **All 88 runtime records committed**.
Each package's six archives independently replayed every effect and full state
hash with `coglet replay` (twelve successful replay calls, 88 verified hashes).
Cold vs snapshot `/data` reducer output bytes match; full runtime hashes differ
because the packages' `/code` bytes differ. No effect was sent to a real device.

| Measurement | Cold interpreter each step | Build-time initialized image |
| --- | ---: | ---: |
| Native wall p50 / p99 / max (µs) | 130,134 / 237,772 / 237,772 | 58,959 / 146,182 / 146,182 |
| Cumulative compute p50 / p99 / max | 28,348,944 / 34,967,064 / 34,967,064 | 10,157,794 / 16,786,828 / 16,786,828 |
| Instrumented linear pages, every step | 64 (4 MiB) | 64 (4 MiB) |
| Runtime-reported conservative admitted pages | 256 | 256 |
| End-of-step requested QuickJS allocation p50 / max (bytes) | 208,490 / 210,190 | 208,490 / 210,190 |
| End-of-step QuickJS used p50 / max (bytes) | 147,835 / 148,755 | 147,835 / 148,755 |
| Copied host bytes p50 / max | 31,391 / 56,539 | 31,391 / 56,539 |
| Original Wasm size (bytes) | 1,170,105 | 1,522,359 |
| Six `coglet run` commands, total elapsed (ms) | 13,475.628078 | 11,374.264186 |

All samples and per-segment whole-command elapsed times for the retained
source-tree-pinned run are in [measurements.json](measurements.json). Segment
elapsed totals are not per-step quantiles or a capacity score. See below.

## Budget verdict and stage status

Both variants fit the **unchanged existing coglet fast-loop example envelope**:
100,000,000 cumulative compute units, 256 pages, 4,194,304 copied host bytes,
5,000,000 µs native wall time and one event per step. No cap was raised. Actual
linear memory was 64 pages in both variants; the runtime conservatively reports
its admitted 256-page bound, not a measured 16 MiB allocation or RSS.

Coglet [#373](https://github.com/softmax-universe/coglet/issues/373), at pinned
coglet source `1dca4a5ceb91f25240406f5e64691933b25edae5`, has **not set a per-step
budget for interpreted-language guests**. This is therefore not a pass against
an unpublished latency/scale target. It establishes stage 1's bounded packaging
experiment; stages 2–6, production snapshot publication, the cross-engine/continuous-
input/concurrent benchmark and any launch clearance remain open. No unresolved
blocking cost was found under the tested envelope, so no invented upstream cost
issue is filed. #373 remains the owner of the broader measurements and budget.

`usage.wall_time_us` spans the native engine's admission/instantiation and
transactional execution/commit (`native_engine.rs:150–199` at that pin). It does
not include later state-hash/journal/archive work. Per-segment `cli_elapsed_ms`
retains whole-command costs including supervisor/serialization; the experiment
does not pretend to break those into per-step components. The 44-step job runs
unpaced. There is no Wasmtime, 10/60/120 Hz, fleet-concurrency, process-RSS or
CPU-per-coglet claim. End-of-step live QuickJS allocations are not peak heap.

## Reproduction and retained proof

See [minds/wasm/README.md](../../../../minds/wasm/README.md) for pinned downloads,
checksums, actual AIDE recording and private trace handling. The exact test is:

```sh
# After setting WASI_SDK, QUICKJS_DIR, ESBUILD, WIZER and COGLET to pinned tools:
minds/wasm/spike.sh
```

Output:

```text
PASS T-WASM-spike: 44 steps, 43 actions per variant; exact reducer bytes, staged effects, persisted memory and independent replay hashes
PASS: 2/2 actual native refusal controls
```

[measurements.json](measurements.json) retains every recorded sample, each archive
hash, all twelve replay dispositions and the actual SHA-256 source snapshot tree.
[build.json](build.json) pins the current guest/reducer source hashes and generated
Wasm; `coglet build` additionally records actual R3-rewritten hashes in its packages.
These local source/recipe/tool claims are **not signed provenance attestations**.
The QuickJS patches are documented and reproducible; no interpreter or compiler
binary is committed. [controls.json](controls.json) retains native refusals:
corrupt archive exits 1 with `trace final hash mismatch`; a 1,000-compute negative
control aborts at exactly 1,000 with zero staged actions and no memory write.

The 64 MiB trace limit forced six archives per variant (8+8+8+8+8+4 steps).
Continuation at a segment boundary is copied only from the previous guest's
actual committed memory. Expected outputs are never supplied to the guest.
Private full archives/packages are local task artifacts, not the host server documents or a
new runtime format. The regular unit suite checks current-core replay of the
committed AIDE tape and rejects verifier/output/action/memory corruption.

## Failed prototypes, retained as findings

- The first full 44-step single archive exceeded the runtime CLI's 64 MiB archive
  ceiling because each record retains the code snapshot. The ceiling was not
  relaxed; bounded independently replayed segments preserve continuation instead.
- A prototype decoded the JSON continuation envelope byte-by-byte in JavaScript
  inside the Wasm interpreter. Cold step 16 exhausted the fixed 100,000,000
  compute envelope; all later steps in that failed segment also aborted because
  no memory had committed. No partial run was counted as passing. The final
  guest copies only the already-validated CBOR envelope in bounded C and leaves
  the unchanged JavaScript reducer intact. Both final variants fit the original
  envelope, including the largest continuation. No reducer history is truncated.
- Stock QuickJS/wasi-sdk compilation needed a portable allocator query fallback
  and abort-only dtoa allocation-failure handling. Admission then refused a
  retained libc clock import; the final guest traps that slow path rather than
  adding clock authority. Wizer initialization succeeds with **no imported calls**.