---
status: idea
priority: medium
issue: 145
source: cocraft-coworld-factory workspaces/mc-traces/src/lib.rs, map.rs; .contracts/traces-v2-direct-sdk, .contracts/replay-protocol-and-sdk-video-boundary, .contracts/zero-committed-build-or-mojang-assets; apps/portal/replay-src/ (voxelMesh.ts, camera-rig.ts, pov-prefetch.ts, video-export.ts, tape.ts, embed-bridge.ts)
created: 2026-12-09
---

# Export a world tape joined to the wire trace, and replay it in a browser

- **Subsystem:** connector (export), evals (tape), ops (viewer)
- **Depends on:** [wire-log-trace-id](wire-log-trace-id.md) (shipped), [session-replay](session-replay.md) (in progress); sibling of [vision-observation-mode](vision-observation-mode.md)

## Problem / Motivation

CraftMax can explain a helper's decisions but cannot show them. The wire log (#44) joins wire, mind, model call and operator report on the unchanged action `id`, and replay (#74) re-runs a private tape offline. Neither records what the world looked like. Tapes stay 0600 on the machine that made them, so a reviewer, a partner or a story judge has no way to watch a run. The browser viewer (#78) was rejected because prismarine-viewer can't speak the 1.21.8 protocol. CoCraft solved the same problem without a protocol client. One `trace_id` joins agent tool spans with server-side human and world events, and a gzipped `world-replay.jsonl.gz` (RLE voxel `snapshot`, 5 Hz `poses`, `block` changes with actor, tool lines) goes to Traces v2 via raw `PUT /v1/artifacts` (25 MiB cap, pose downsampling when over). A static three.js app replays it with a voxel mesh, a camera rig, prefetched POV inserts and WebCodecs video export, embedded through the `softmax.replay.v1` postMessage protocol.

## Proposed Design

- **World tape v1 (`spec/v0.1/log/world-tape.json`):** NDJSON rows `snapshot | poses | block | action`. The `action` row's `trace` is the existing wire action `id`, and its `seq` is the wire-log sequence, so it joins wire-log rows without new endpoint fields. Players appear as the adapter's pseudonymous IDs only, never names (`docs/demo/adapter.md` sight rule). The tape carries no chat text. Chat rows, if any, are the wire log's hashes.
- **Recorder (connector, opt-in):** builds the tape from observations the connector already receives (state pushes, block results, RCON snapshots in evals). No adapter change. Gzip with CoCraft's size cap and pose downsampling.
- **Export (opt-in, off by default):** `node connector/bin/trace.mjs export <log> --tape out.jsonl.gz` writes locally. `--upload traces` sends it to Traces v2 `PUT /v1/artifacts` under the run's trace ID, only when the operator sets a traces credential in config. Private-tape rules from `evals/replay/README.md` still apply to the mind tape; only the world tape is exportable.
- **Viewer (`ops/replay-viewer/`):** port CoCraft `replay-src/` (tape parser, voxel mesh, camera rig, seek, actor select, video export). Flat colours by default. Textures only when the user's machine supplies a client jar at build time; never committed. Accept `softmax.replay.v1` embedding so a Softmax trace page can host it. It needs no Minecraft protocol, so the #78 version block doesn't apply.

## Progress

- Slice 1 (local codec, trusted wire joins, privacy/limit tests): `connector/world-tape.mjs`, [README](../../connector/world-tape.README.md). Recorder, `trace.mjs export`, upload, public schema, Paper acceptance and viewer remain open.

## What Not to Take / Non-Goals

- No live spectator stream; tapes are after the fact.
- No automatic upload, and no upload of mind tapes, prompts, model replies or minors' text.
- No Mojang jars, textures or atlases in git (CoCraft contract `zero-committed-build-or-mojang-assets`).
- Reopening #78 as prismarine-viewer is out of scope.

## Acceptance Criteria

- [ ] `node --test connector/test/world-tape.test.mjs`: every `action` row's `trace` matches exactly one wire-log action `id` and result. The tape holds no player name and no chat text (scan for every fixture name fails to match).
- [ ] A disposable Paper run of `npm --prefix driver run conformance -- --suite containers` exports a tape whose final `block` state equals the RCON block snapshot at the run's end.
- [ ] A tape over 25 MiB is downsampled to fit, or export refuses with a named reason. It is never truncated mid-row.
- [ ] `--upload traces` without a configured credential makes no network call (test with a refusing fetch stub). With a stand-in Traces server it issues one raw-binary `PUT /v1/artifacts`.
- [ ] `ops/replay-viewer` headless test: the exported containers tape loads, seeks to the last frame, and exports a WebM whose last frame matches a golden image; `git ls-files ops/replay-viewer` lists no `.jar`, texture or atlas.
