# Actual 100-helper dual-Paper restart capture (Part of #41)

Required invariant: 100 actual helpers on two disposable Paper servers, every
route current within 10 s of authoritative return, independent world/item/audit
proof of single application. This capture satisfies that bounded restart case;
it is not runtime conformance or one-hour negotiated-limits acceptance.

## Provenance and raw counts

Physical command: `CRAFTMAX_RESTART_OUT=... npm --prefix connector run paper:restart`.
Captured 2026-12-05T03:25:58.056Z through 03:29:48.135Z (including teardown).
The source checkout was `17a86095a42430338fda63acd7748cce71be1dce`, based on
`36f9c80`; the executed harness SHA-256 is
`4d1c43f8793c40ce912161cb13f4bccd31b3673066daceb7d81e4fcecce40e3e`.
The final PR adds evidence, documentation and verifier corrections; it does not
relabel this physical run as a new final-head capture. The executed harness,
connector transport, proxy and server script hashes are recorded in the first
raw event and `manifest.json`.

Node v22.23.5; demo JDK OpenJDK 21.0.13.1; checksum-pinned Paper 1.21.8 build 60
(`8de7c52c3b02403503d16fac58003f1efef7dd7a0256786843927fa92ee57f1e`).
Actual adapter jar SHA-256:
`3ed7625b66731dac91f6709aa158478b27491da3b3783a85465e382d7a386d73`.
It was built and tested at `d999640`; the adapter tree
`3657726dc049cd124df3a3e20e65337bddd84220` and driver tree
`b86784899b60aa240ff315bd686121f9fd2c1e3e` remained identical through capture.

Observed results (not rounded source counts):

- 100 unique actual allay wire IDs and 100 unique server entity UUIDs, 50 per server.
- 100 current routes after restarting one server; 50 restarted routes have fresh
  generations, the other 50 retain their original connection generation.
- Maximum recovered-route delay: 2175.837890625 ms from the first independent
  authenticated post-restart RCON `helper status` reporting 50 loaded helpers.
- 200 distinct mutating action IDs,200 authoritative `mc.place` audit rows,
  one changed block per row, zero outbound replay.
- Each body conserves two dirt items: 2→1→0; two separate blocks are checked by
  both RCON and the actual owner client, with equipment and wire inventory checks.
- One actually applied action has its receipt held while Paper is stopped:
  `action-4ec104a8-00dc-41b8-84e0-3612aad467cf`. Its local disconnected outcome
  is not promoted into success; the persisted block/item delta and one audit row
  independently establish application. Fresh post-restart work uses a new ID.

Suggested mechanism: the harness joins actual owners sequentially, preserving the
20-player cap. 100 real helpers coexist, not 100 concurrent players. Minimum jitter
(`random: () => 0`) makes this a repeatable observed restart, not a worst-case
backoff SLA. The authoritative boundary is independent of connector readiness;
per-helper notification and wire-hook timestamps are sampled separately. Both
must be within 10 s; sub-millisecond equality between the hooks is not required.

## Replay the evidence checks

    npm --prefix driver ci
    npm --prefix connector ci
    npm --prefix connector test
    node connector/paper/verify-restart.mjs docs/evidence/connector-restart

Compressed files are lossless raw captures, not generated substitutes. `events`
contains timestamped wire/status, real identity, RCON and client-view assertions;
the two action journals are complete authoritative files from fresh server state.
The before-restart Paper log is retained separately because server startup
replaces its log. `manifest.json` hashes compressed and uncompressed bytes.
No token, RCON secret, player key or server-properties file is included.

The regular tests also reject missing helpers, duplicated application rows,
outbound replay, a route later than 10 s, wrong item conservation and missing
client evidence. These are corrupted-evidence negative controls, not physical
runs. Historical verification never substitutes for the physical command, which
has its own main/schedule/manual CI job outside PR smoke.

Local gates: driver 669/669; connector 38/38; Java 399 tests, 0 failures/errors/skips;
`repopt doctor . --run-probes`: 95 passed. The final Java gate is up-to-date against
the same adapter sources; the initial actual Java execution is also retained.
The one-hour limits and runtime protocol boxes remain open on #41.

Earlier fixture attempts are not counted as passes: two failed before spawning
because integer teleport coordinates center at half-blocks; a third recovered
100 routes but correctly refused a second placement occluded by the first block.
The successful capture uses explicit decimal teleports and a non-occluded second
cell. Failed raw attempts are retained in the task's evidence archive, not mixed
into this passing journal.