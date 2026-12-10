---
status: rejected
proposal_id: 2026-12-04-helper-memory
origin: "critic:craftmax-saturation"
created: 2026-12-04
subsystems: [minds]
critic_verdict: reject
routed_at: "2026-12-10T17:25:26+00:00"
---

# Helper memory: durable primitive and storage integration

## Decision & Outcome

Critic pass against main `44226857` on 2026-12-10.

Duplicate implementation plan, not a rejection of durable helper memory. This proposal already states it was implemented; `docs/ideas/helper-memory.md` records all three original acceptance boxes plus the later-session storage integration and regression evidence. Preserve both historical slices, but do not dispatch another memory implementation or substitute coordinate lookup for the storage-transfer proof.

No new builder estimate is asserted for this terminal disposition; no new
implementation or physical acceptance run is authorized or claimed.


Implemented across the primitive PR #103 and the storage-integration follow-up.

Original proposal for completing #49 across two coherent PRs. The existing idea's three
acceptance criteria remain the completion contract; this proposal does not lower
the bar. Models remain recorded replies only.

## 1. Problem & Measurable Target

Before: helper controller memory is process-local. Target: runtime kills at every
move-block step preserve the final fixture world, helper directories migrate, and
“that's my storage chest” followed by a later-session “put it in storage” works.
The memory primitive can land now; the final chat-to-container story needs the
existing instruction-grounding, haul and container work, not a new parser here.

## 2. Black-Box Behavioral Contract & Edge Cases

`HelperRuntime(root, helperId)` persists owner-grounded named places/preferences,
commits a pure reducer transition and outbox before dispatch, and consumes durable
correlated receipts atomically with the next transition. Single writer ownership,
stable IDs and durable delivery deduplication are explicit host prerequisites.
File overflow/corruption fails closed; only notes may evict oldest-first. No raw
chat/player observations are retained. Copy the whole helper directory with the
old writer stopped, retaining the same remote world and receipt history.

Non-goals: provider/model choice, vector memory, cross-helper memory, new skills,
wire changes, live-server reconciliation or replacing existing grounding/haul work.
Named-coordinate lookup does not itself prove chest inventory transfer.

## 3. Executable Acceptance / Blind-Check Command

    npm --prefix minds ci --ignore-scripts --no-audit --no-fund
    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test
    node evals/jobs/run.mjs --only memory
    npm --prefix driver test
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test)
    repopt doctor . --run-probes

Slice 1 has 12 memory tests: each step/effect SIGKILL boundary, 13 in-commit
filesystem boundaries, new-process place lookup, migration, caps/privacy and
failure paths. Slice 2 must extend the memory suite with the later-session
chat-to-storage inventory transfer, not just a coordinate-move assertion.

## 4. Subsystem Touch-Set

`minds` (`minds/memory/`, `minds/test/`, `minds/test-support/`), `evals`
(`evals/jobs/run.mjs`), `core_design` (`docs/design.md`) and `ideas_and_specs`
(idea/index/roadmap/spec status and concise operational memory).

## 5. Decomposition Slices

1. Atomic plain-file store and durable outbox around the landed pure reducer;
   offline process-kill and directory-copy proof. Part of #49, check idea boxes
   1/3 only, keep idea in-progress. No pure-core changes.
2. After #54 instruction-grounding, #50 haul and #25 containers land, wire their
   owner-grounded named-place operations to this store and prove the literal
   later-session storage instruction transfers an item into the named chest
   without asking. Check idea box 2, update status/index to shipped and Closes #49.
