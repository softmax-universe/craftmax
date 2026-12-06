# Fault-injection evidence

The transcripts in this directory come from the real Paper 1.21.8-60 reference adapter, not a fake world or a scaled clock. Driver/proxy/scenario code: `8759cfe0eddb1dc89d68b3fffce590318226aab9` (the later close-out commit updates documentation and evidence only).

Commands, from the repository root after building the adapter jar:

```sh
demo/server.sh up
eval "$(demo/server.sh env)"
npm --prefix driver run conformance -- --suite faults
node driver/conformance/repeat-faults.mjs
npm --prefix driver run conformance -- --proxy
npm --prefix driver test
PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes
```

- `run-01.tap` through `run-20.tap` and `runs.json`: 20 consecutive invocations pass: 120/120 tests, zero failures/skips, every exit status zero.
- `full-proxy.tap`: 63 tests passed, 0 failed, 0 skipped. The entire suite (including nested active-fault scenarios) is routed through an additional proxy configured with no faults. It includes the real silent-runtime ping failure and close-code checks.
- `unit.tap`: 172 tests passed, 0 failed, including proxy lifecycle, non-default reorder selection, delay/hold/throttle and actual incomplete-frame behavior.
- `doctor.txt`: 93 checks passed.

The pinned twenty-run evidence predates the integration of main PRs #113/#114. Their new pointing suite and AIDE bridge smoke are retained. Final integrated-head conformance/CI results are reported on PR #116, not relabeled as these historical transcripts; the fault proxy, six scenarios and repeat harness are unchanged.

The repeatability run and full-suite run used separate disposable server states and port triples to avoid shared-world interference. Each fault case resets its plot/hand and baselines the action log. The slow case delays an actual server-produced `timed_out` result by 70 seconds; it checks real movement progress and that the stopped body stays stopped. The proxy never rewrites or invents a timeout result.

## Consecutive-run output


| Run | Passed | Failed | Exit |
| --- | --- | --- | --- |
| 1 | 6/6 | 0 | 0 |
| 2 | 6/6 | 0 | 0 |
| 3 | 6/6 | 0 | 0 |
| 4 | 6/6 | 0 | 0 |
| 5 | 6/6 | 0 | 0 |
| 6 | 6/6 | 0 | 0 |
| 7 | 6/6 | 0 | 0 |
| 8 | 6/6 | 0 | 0 |
| 9 | 6/6 | 0 | 0 |
| 10 | 6/6 | 0 | 0 |
| 11 | 6/6 | 0 | 0 |
| 12 | 6/6 | 0 | 0 |
| 13 | 6/6 | 0 | 0 |
| 14 | 6/6 | 0 | 0 |
| 15 | 6/6 | 0 | 0 |
| 16 | 6/6 | 0 | 0 |
| 17 | 6/6 | 0 | 0 |
| 18 | 6/6 | 0 | 0 |
| 19 | 6/6 | 0 | 0 |
| 20 | 6/6 | 0 | 0 |

This evidence is for the local reference fixture. It is not the host server staging, production recovery/mind integration, or completion of the deferred user-story scripts.
