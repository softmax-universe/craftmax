# Leaf D working run 7

Source candidate: `300498c37c30f42a9738c7eee23442f4cfb5366c` on the SAME
`rm/client-six-suites` / PR232. Latest main integrated through `98dba6e`.
No upstream source or dependency changes, no partner-doc edits, no live model.

## Actual contracts exercised

- Native click replacement is transaction-consistent fixture assistance, not an
  adapter illusion: the actual callback arms a destructive replacement; the
  fixture snapshots only after default native clicks finish and every native
  menu viewer releases custody. The close callback swaps the block and records
  `replacement-committed`. All native click-replacement tests require that marker
  before accepting five transferred items and strict total conservation.
  Reference ContainerView and open-time replacement paths retain their original
  behavior. This deliberately differs from the old broken fixture that copied
  pre-click stock while leaving a native menu bound to detached storage.
- Real custom-name component take/store uses decoded native Items and per-window
  prediction preservation. Only literal custom names are admitted; unsupported
  metadata and mixed variants are refused. Exact component-bearing opposite
  deltas are checked. Unit tests use driver's installed native Item/Window/codec,
  not an unlisted sibling dependency; the physical actor uses the pinned upstream
  factory. The first CI attempt exposed that sibling-path mistake; it was fixed,
  not waived.
- Native partial pickup can send an authoritative player inventory update but no
  collect animation or reduced item metadata. Its narrow receipt accepts only
  one admitted source, exact capacity-limited gain, full resulting storage, all
  other inventory unchanged, and actual matching incoming slot updates. It does
  NOT synthesize a collect event or claim an observed ground delta.
- The independent observer captures raw packets before cache consumers. Actual
  movement out/back produced destroy/spawn for the same UUID, yet Paper still
  sent count3 while RCON's actual item was2. This disproved the assumption that
  ordinary re-tracking alone necessarily refreshes this Paper snapshot.
  Explicit disposable-fixture `cmprotect refresh-item UUID` re-publishes the
  CURRENT server ItemStack via Bukkit, takes no item/count argument, and asserts
  byte-identical server Item SNBT before/after. Only a genuine incoming metadata
  count2 can satisfy the observer assertion afterward. No client cache overwrite,
  fabricated packet, count repair or transfer retry occurs. This server-side
  observation assistance is disclosed, not proof of unassisted vanilla tracking.
  Raw before/re-track/refresh packets are retained in `targeted-run7c.log.gz`.
- Pickup denial remains armed on every collision but emits one actual refusal
  per arming, so repeated passive collisions do not incorrectly cancel the next
  real return walk. Native attribution remains ClientProof.
- Operator inventory and double-chest setup now await the acting client's actual
  slot contents and both half properties. RCON completion or seeing the cat
  does not establish receipt of those unrelated packets.

## Verification and retained failures

- `npm --prefix driver test`: **943 pass, 0 fail/cancel/skip/todo** on final source.
- `(cd adapter && ./gradlew --no-daemon test)`: **443 tests**, 26 XML suites,
  **0 failures/errors/skips**, BUILD SUCCESSFUL.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`:
  **97 checks PASS**.
- The correctly enumerated reference six-suite command:
  `COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --reference --suite connection --suite results --suite movement --suite blocks --suite containers --suite reconnect`
  reports **77 pass, 0 fail/cancel/skip/todo**, exit0. Its installed fixture jar
  exactly matches the candidate jar SHA256
  `033ceb420681ac7dcd86e98a7a6e6988a09f83c256b586950b90083c4f8a9b58`.
- `COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --example`:
  **reference=0 client=0**, two independent source-air/destination-dirt/empty-
  storage three-view PASS lines. Both executions use unchanged fetch program
  SHA256 `5fa8403adf46e6d1590df4e7ac1d5e7499de932b0630042d12f88076ed27d2f0`.
  Historical `move-block.mjs` is still not claimed.
- Intermediate full native run: **75/77**, exit1; all required suites ran, no
  skips. The two failures were the 100-step test's initial ballast write cache
  race and double-cat test observing old single/air block states. Neither was
  called a pass; packet barriers were then added. Its exact failing names and
  compressed full TAP are `six-client-run7.{json,log.gz}`.
- Earlier container iteration **34/38**, targeted iterations **2/5**, **5/6**,
  then **3/3** are separately retained with exact identities. Targeted runs are
  NOT full-suite acceptance. The source changed during earlier exploratory runs;
  their artifacts are explicitly intermediate, not final-head proof.
- Parsing the prior run6 raw log establishes **66/77**, 11 failures, exit1; the
  old handoff's incomplete aggregate was conservative, not evidence of absence.

## Final source run

`COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh`
completed with source frozen at `300498c37c30f42a9738c7eee23442f4cfb5366c`:
**77 tests, 76 pass, 1 fail, 0 cancelled/skipped/todo**, exit1.
Blocks21/21, connection9/9, containers37/38, movement5/5, reconnect1/1,
results3/3. Exact identities and full TAP are `six-client-final-run7.{json,log.gz}`.
The sole failure is `owner-attributed protection slow fences mc.take before
transfer`: the timed-out action was followed by a reopened empty container (`[]`)
instead of unchanged dirt32. This is NOT accepted: investigate deadline/cursor
cleanup and actual player/cursor/block custody on the slow first-click path.
The packet-barrier fixes passed the seeded100-step and double-cat tests in this
complete run. All replacement-marker and component/partial-pickup assertions pass.
The six-suite acceptance checkbox remains OPEN; no 77/77 claim or waiver.

## Review / landing

No independent final-head approval and no merge are claimed. A local Codex CLI
read-only cold review failed before reviewing due to that CLI's ChatGPT quota;
this is not a finding or evidence of shared-pool exhaustion. This run's two
reasoning children implemented bounded pieces, not independent acceptance review.
Fresh blind-first final-head review must examine the disclosed fixture assistance
and all proof artifacts before approval. Exact-head hosted demo/required checks
must be green, then head-pinned squash and MERGED/SHA readback are still required.
The PR remains draft and does not close #35. No new card or successor was made.
