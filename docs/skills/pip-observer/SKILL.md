---
name: pip-observer
description: Observe a Pip curriculum episode and score telemetry, builds and Flightdeck parity.
---

# Pip observer

Required invariant: observe only. Never send chat, retry an uncertain action, change a claim, or mutate the world to make a score pass. Missing evidence is incomplete, never success. Synthetic/offline fixtures prove evaluator behavior, not live model or Minecraft quality.

## Attach before the episode

From the repository root, install the existing S8 browser dependency:

    npm --prefix scripts/smoke-coglet ci
    node scripts/smoke-coglet/node_modules/playwright-core/cli.js install chromium

Use CHROME_BIN for an installed browser, or PLAYWRIGHT_USE_BUNDLED=1. Start the observer before issuing the episode's owner request:

    PLAYWRIGHT_USE_BUNDLED=1 node scripts/pip-curriculum/observer.mjs \
      --url http://127.0.0.1:25800 --id cottage-01 --level 3 \
      --duration-s 120 --interval-s 5 --usage-dir .craftmax --out evidence/cottage-01

--usage-dir must point at the actual runtime directory containing llm-usage-*.jsonl. No provider key is needed. Usage rows are scoped by observation timestamps and component=model-port; keep separate runtime directories for concurrent sessions. SIGINT/SIGTERM finalizes the observed prefix and runs the final S8 audit. Duration is observation wall-clock, not inferred task duration. Start/stop at episode boundaries; the observer never submits an episode itself.

The SSE attachment reads /api/stream and retains every received event beyond Flightdeck's bounded ring. It consumes the initial snapshot, excludes old history, de-duplicates session/event IDs, and records any unexpected EOF/transport error rather than silently reconnecting across a coverage gap. Partial scorecards are atomically refreshed every interval. The final browser audit is additional wall time, excluded from episode throughput. The browser may expand local UI panels/tabs/disclosures, but sends no action or chat POSTs.

## Build quality

For a build episode, supply --captures captures.json containing [{"capture": <raw capture>, "caseSpec": <validated prompt case>}]. Use evals/build-quality/capture.mjs and the existing capture workflow to obtain independent before/after scans, full audit halo, expected cells and raw adapter receipts. See evals/build-quality/README.md. checkCapture evaluates grounding, silhouette/nontriviality, structural rules (including entrance), budget, receipt honesty, materials via expected cells, and outside-region/fixture damage. It is not a new visual/LLM judge. A missing capture in an offline episode with worldApplicable:true is incomplete. Non-build episodes may omit captures and report not-applicable. Do not equate receipt counts with verified world state.

## Replay

    node scripts/pip-curriculum/observer.mjs --episode evidence/cottage-01/episode.json --out replay/cottage-01
    node --test scripts/pip-curriculum/test/observer.test.mjs
    PLAYWRIGHT_USE_BUNDLED=1 node --test scripts/pip-curriculum/test/observer.browser.test.mjs

Replay is offline: no browser, server, model or provider required. The committed passing/failing JSON files are authored deterministic contract recordings, explicitly not live episode evidence. Build-quality tests also consume committed calibration scans.

## Output contract v1

Each output directory contains episode.json (replayable transcript), scorecard.json (schema pip-episode-scorecard/v1), and scorecard.md. Exit 0 means pass; 1 means defects/error; 2 means incomplete coverage. Consumers must check passed === true, not the absence of one defect.

Transcript shape:

    {version:1, id, level, startedAt, endedAt, initial:<Flightdeck overview>,
     events:[{id,type,time,data,server_session?}], usage:[<actual usage JSONL row>],
     captures:[{capture,caseSpec}], worldApplicable?, ui:<S8 result>, observerErrors:[]}

Scorecard shape:

    {version:1, schema:'pip-episode-scorecard/v1', episode:{id,level}, passed,
     status:'pass'|'fail'|'incomplete', reliability:{...}, efficiency:{...},
     worldQuality:{status,captures}, uiMemoryParity:{...}, coverage:{events,missing},
     defects:[{code,category,severity,reason,evidence,count}]}

Defect categories are reliability, efficiency, world-quality, ui-memory-parity and observation; severity is error or warning. IDs/levels join coach ledger entries. Keep transcript and scorecard together. No claim of live provenance follows from the scorecard alone.

Reliability counts plan-abort text, the OwnerTextGate fallback marker (inside your claim), uncertain product reports, distinct duplicate reply bubbles, error events and failed bus hops. Marker counts are diagnostic heuristics, not proof that a text filter fired: ordinary owner-facing text may use that phrase. Health target is 14/14: nine native guests/ports plus five read-only memory projections; projected+available is counted as healthy, not represented as a Wasm guest. Coglet error counters are reported separately from observed error events; summing them would double-count the same fault.

Efficiency reports durationMs, llmRounds, modelPortLatencyMs.{samples,p50,p95} (nearest-rank), promptTokens.{samples,total,first,last,growth,peak}, adapter-confirmed blocksChanged/blocksPerSecond, queryRounds and wastedQueryRounds. Wasted queries mean identical args/results repeated without an intervening observed block mutation; this is a conservative repeat heuristic, not a model-intent judgment. Nulls mean unmeasured, never zero. A missing usage file cannot earn a full pass.

UI audit invokes the existing S8 uiHygiene/auditFlightdeck Playwright checks over every field/tab/coglet/hop, then compares Memory Copy JSON to the API, verifies rendered world/timeline rows, checks a non-confirmation synthesized Goal against raw owner text, and checks disclosure openness across periodic paints. Known prompt prose exceptions remain those of the canonical S8 allowlist. A screenshot alone does not establish parity.
