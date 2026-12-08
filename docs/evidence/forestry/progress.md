# Forestry qualification

Single PR: https://github.com/softmax-universe/craftmax/pull/47
Source candidate: `f44ba3698344eac22b63f788891b1f7daa454be9`.
This source receipt is not itself a merge receipt; exact final-head review and
required green CI/merge remain settlement gates.

## Required invariants and scope

This is an exported opt-in pure reference skill, not a production job router.
The host persists the whole memory before dispatch, serializes one actor per
body, supplies its actual inventory slot capacity, discards old queues at Stop,
and reattaches only the same authenticated body/generation. Paper supplies the
atomic log/build-marker guard, rechecked after protection callbacks.

Scaffold cells require exclusive writer custody through cleanup. Original trunk
and root-soil cells require separate exclusive custody through uncertain-cut
recovery and replant commit, including protection callbacks. Material equality
alone cannot prove continued identity. Revocation fences the active job forever
and invalidates unused/settled context admission. A claim is not a custody lease;
the disposable fixture supplies one writer. No production custody producer or
native-client palette parity is claimed.

The bound is four live/outstanding plain dirt blocks, not four cumulative
placement receipts. Recovery can clean and reuse the same four carried blocks.
Unknown native effects and ledger entries remain durable owner-help obligations;
no completion or new job can silently overwrite them. Trusted unsent disposition
is valid only for an action durably discarded before any native admission.

## Executed evidence on the candidate

- Forestry/core targeted tests: 92/92 passed. Coverage includes all four 2x2
  columns, all build-marker classes, claim edges, insufficient capacity, original
  soil, uncertainty archives, pickup completion/no replay, terminal body/custody
  loss, and every trusted-unsent pause/cancel/reconnect boundary in a complete
  2x2 harvest/replant lifecycle.
- Send-site census: 30/30 passed. The reducer remains pure with no new I/O edge;
  inherited offline micro-fixture identities were reviewed after main integration.
- `bash scripts/check.sh fast`: passed, 135 metrics. Embedded repopt hygiene:
  passed, four scanners and 17 quiz rows. Adapter Gradle `test jar`: passed after
  current main integration, including the inherited isolated core SPI.
- Real Paper forestry: 6/6 passed, zero skipped. Cases are uninterrupted harvest,
  confirmed-cut pause/rebuild, actual connector disconnect/rebuild, admitted
  in-flight pause, admitted in-flight disconnect, and atomic marker guards.
  Each harvest cut all five oak logs, planted the matching sapling, returned all
  four dirt, and independently checked every scaffold cell as air through RCON
  and the vanilla observer. The guard case checks initial/mid-dig markers and a
  marker inserted by an uncancelled BlockBreakEvent callback. Actual cancelled
  cut/closed-transport receipts and final inventories are retained in
  [paper-results.json](paper-results.json), derived from the successful run.

## Qualification and settlement

Fourteen real public D1 CLI story executions (seven stories, both data classes)
completed successfully at this source. The two D1 evidence tests passed against
the current fingerprints. These are real public CLI invocations, not a hash-only
refresh. `npm --prefix minds test -- --test-concurrency=2` completed on the
unchanged source: 1,246/1,246 passed, zero failed/cancelled/skipped. The reduced
file concurrency changes scheduling only; no test was filtered or waived.

Independent source adjudication [APPROVED the exact source](source-review.md).
It confirmed the mixed-metadata dirt case is safe missing-supply behavior:
Paper refuses an incompatible second placement, the reducer cleans the first
confirmed temporary dirt, and no log is cut or pillar left. Actual acceptance
requires clean bounded scaffolding, not metadata-blind zero-mutation shortage
detection. Earlier refusal would be an optional optimization given authoritative
usable-item evidence, not a reason to invent inventory metadata.

Cold reviews drove fixes for reconnect preflight, uncertain and confirmed pickup
replay, original-soil checks/custody, idle/active/settled revocation, capacity,
wide-cell occupancy, uncertainty preservation and interrupted planting approach.

Do not settle this card done until exact final PR-head independent approval,
green required CI, and the actual merge are verified. All source qualification
runs above have completed; no partial/interrupted run is counted as a pass.
