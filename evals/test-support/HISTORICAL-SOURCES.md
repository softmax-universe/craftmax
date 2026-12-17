# Historical source hash verification

Required invariant: every retained D1b row keeps its original revision, complete
manifest checks and expected SHA-256 comparisons. Never refresh recordings to
make this test pass. Git blob bytes, not worktree text or Git object IDs, are the
SHA-256 input.

Suggested mechanism: `historicalSourceHashes` reads up to 64 revision:path
requests per `git cat-file --batch` process, bounded to 64 MiB buffered output and
30 seconds per batch. The parser consumes exact byte lengths, requires blob
headers and trailing delimiters, rejects missing/truncated/surplus output, and
returns no partial cache on failure. No cache persists across tests or revisions.
Historical artifact reads and independent `ls-tree` manifest checks remain.

## Measured comparison

On Linux with Node v22.24.0, full repository history, base
`cd72173b31bd3adcaa3dfa0081e6aa768b338813`, running
`node --test evals/test/d1b-product-evidence.test.mjs`:

| Version | Tests/pass | Git subprocesses | Test wall time |
| --- | --- | --- | --- |
| Original | 105/105 | 74,080 (73,980 show, 99 ls-tree, 1 ls-files) | 254.510 s |
| Batched | 105/105 | 1,319 (1,212 cat-file, 7 show, 99 ls-tree, 1 ls-files) | 9.429 s |

This is a local 27.0x wall-time improvement and 98.2% fewer Git processes, not a
claim that the local baseline reproduced the CI ten-minute timeout. Counts were
captured by a Node `--import` preload wrapping `child_process.execFileSync` and
calling `syncBuiltinESMExports`; the test process's command counters were saved
on exit. The original test was already loaded before edits. Both runs checked
all 105 tests with zero failures, skips or cancellations. Host contention and Git
page-cache state were not controlled, so timings are observations, not a CI SLA.

Regressions: `node --test evals/test/historical-source-hashes.test.mjs` creates a
real Git repository with multiple revisions, dirty worktree, empty/binary blobs,
spaces in paths and more than one batch. It checks missing paths/revisions,
altered expected hashes and every truncated prefix of real batch output, plus
malformed headers, non-blob objects, delimiters and trailing bytes.
