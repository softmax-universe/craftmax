# Forestry qualification — candidate, not yet merged

PR #47 remains the single forestry PR. Current source checkpoint is
`ee93e2406e37f70b3c38c019db2ed6bd52824489`; this is not a release/merge receipt.

## Scope and required invariants

The exported pure reducer is an opt-in reference skill, not a production job
router. The trusted host persists the whole returned memory before dispatch,
maintains exclusive writer custody over scaffold cells through cleanup, discards
stale queues on interruption, and reattaches only the same authenticated body.
An owner claim or matching dirt alone is not that custody proof. The reference
Paper adapter atomically refuses log cuts adjacent to build markers, including
after protection callbacks. A production scaffold lease producer and native
client parity are outside this slice; the disposable fixture has one writer.

The bound is four live/outstanding plain dirt blocks. Pause or an occluded
reconnect can recover and reuse those same four blocks; cumulative placement
receipts may therefore be eight, never eight simultaneously outstanding blocks.

## Executed evidence

- `node --test minds/test/forestry.test.js minds/test/core.test.js`: 65/65 passed
  after the nested-uncertainty regression was added. This includes single/2x2
  completion, matching saplings, claim edges, all marker classes, lost receipts,
  pause/cancel/reconnect, explicit post-Stop air, custody loss, idle/settled
  revocation and terminal body loss.
- `bash scripts/check.sh fast`: passed, 135 metrics. Adapter Gradle `test jar`
  passed. The reviewed AST census passed 30/30 before the final uncertainty
  emission helper changed its fingerprint; the snapshot was then regenerated
  and its final exact-source recheck remains a gate.
- An earlier full minds run with `--test-concurrency=2` passed. A default parallel
  run failed a noisy limits p95 comparison and a subsequently removed forbidden
  word in a pure-module comment; neither is presented as a final-source pass.
- Six real Paper cases passed on the previous source candidate: uninterrupted,
  confirmed-cut pause/rebuild, actual connector disconnect/rebuild, admitted
  in-flight pause, admitted in-flight disconnect, and build-marker guards.
  The pause retained an actual `cancelled/stopped` cut receipt; disconnect
  retained the actual closed-transport error. All five logs were cut, matching
  sapling planted, four dirt returned, and every placed scaffold cell read back
  as air independently by RCON and the observing vanilla client. The guard case
  also inserts glass in an uncancelled `BlockBreakEvent` callback and checks the
  log survives with unchanged inventory.

## Final-source gates in progress

The current source has fresh full minds and six-case Paper runs underway, plus
fourteen real public D1 CLI executions (both classes). The first D1 attempt had
wrong default credential paths; the second had 12 passes and two US-OWN-18
failures because macOS lacked `flock`. A real upstream discoteq/flock 0.4.0 was
built in the excluded local tooling directory, and all fourteen are being
re-executed. No hashes-only evidence refresh or synthetic CLI output is used.

Independent cold reviews found and drove fixes for partial-plan pause/resume,
monotonic cancel, stale multi-view build protection, staging claim preflight,
uncertain queued placement, scaffold custody/retirement between jobs, and an
uncertain cleanup overwriting an earlier unresolved cut. `unresolved_effects`
now preserves full older actions/correlations/phases and prevents settlement or
new work until owner reconciliation. Exact final-head approval is still required.

Do not mark this card done until final tests/evidence, exact-head independent
approval, all required PR CI and the actual merge are verified.

## Latest cold-review blockers (ee93e24)

The latest independent review ran 65 targeted/core and 30 census tests, but
reproduced three additional issues requiring changes:

1. Reconnect during the initial supplies query skips inventory/stance preflight
   and can place dirt even when the uninterrupted path would refuse insufficient
   plain dirt. Recovery must re-enter supply and stance checks before placement.
2. An admitted pickup whose receipt is lost is not recorded as uncertain, so
   reconnect may emit a second untargeted pickup. Preserve mutation uncertainty
   and never replay it as a fresh collection without reconciliation.
3. Replanting accepts any allowed replacement soil (e.g. original grass changed
   to podzol), despite the documented replacement-soil rule. Preserve original
   soil identity/type and require it before placing a sapling.

The final-source full minds, D1 and second-server physical runs were stopped
at this worker's wrap-up; their partial output is NOT a pass. The last
census/fast/hygiene chain completed with exit 0. The earlier six physical passes
remain valid limited evidence, not approval of these newly uncovered boundaries.
Current tracked D1 evidence is restored to its earlier committed baseline; no
incomplete or failed regeneration is published as acceptance. Re-run all fourteen
real stories only after these source fixes and final review are stable.
