# Session gotchas: bounded scouts

## Scope and evidence recurrence, 2026-12-15

Required invariants:

- Census membership is not AST approval. A no-hash-refresh restriction conflicts with changes to protected executable identities; obtain an owning-session scope ruling before implementation, not after expensive CI. Preserve WIP and guards; never hide modules in excluded paths. PR722's focused metrics tests did not discharge its introduced census failure.
- Model request identity includes schema (`minds/model-port/port.js:34-43,69`). A canonical enum correction can break replay even when the reply remains valid. Compare parent/candidate; never alias keys, relabel recordings or weaken tests. A bounded scout may set aside an unshippable candidate rather than force a PR.
- Cleared holds/timers do not amend explicit restrictions. Missing external train harness/revision and raw failing RCON command/response/trace remain prerequisites, not evidence for a speculative product patch. Check the filed revision: the canonical curriculum supports quick/standard/full-10x, not adaptive.
- Shared daemon-fixture failure is not provider rejection: `connector/paper/native-command-deck.test.mjs` still launches daemon-only `examples/flightdeck/run.mjs`. Route common baseline failures to repair ownership; archival is not repair. Preserve CI/main-health gates.

Suggested mechanism: reuse membership preflight and the schema-key test in `session-gotchas-probes.json` before expensive work. Measured here: schema-key 1/1 in 0.74s wall; membership 1.01s wall (startup included). These local drift checks are not scope authorization, execution provenance or full census/replay acceptance. No new manifest/CI gate: the scope and missing-producer-evidence traps cannot be decided by a repository-only <2s guard.

Evidence boundary: the 19:27Z 24h digest reported 939 friction labels (755 failed, 169 timed out, 15 vetter), not distinct root causes. Its latest vetting sample and two card histories showed repeated census/no-refresh scope conflicts, evidence-free retries and schema-key replay failures; session search returned manager sessions, `deja` disabled, human-friction unavailable. Public recurrence: [PR722](https://github.com/softmax-universe/craftmax/pull/722), [run49623551880](https://github.com/softmax-universe/craftmax/actions/runs/49623551880). Private references stay in the card handoff, not Git. Quiz recurrences remain separate; no product/census/recording changes.

## Census membership recurrence, 2026-12-14

Required invariant: new non-test JS in census source trees needs a reviewed package entry, including offline `evals/replay/` modules. Fixture-only is not an inventory exemption. Never bulk-refresh unrelated snapshots or treat registration as capability approval.

Suggested mechanism: run `node scripts/check-send-site-membership.mjs` before expensive tests (also in repopt CI). It reuses Git enumeration and snapshot inclusion rules; ignored builds/tests remain excluded. It catches missing direct members only, not changed AST/calls, removed entries or transitive imports. The full `node --test driver/test/send-site-census.test.mjs` remains mandatory for source changes.

Causal example: [#498](https://github.com/softmax-universe/craftmax/pull/498) omitted `evals/replay/action-audit.mjs`; [#573](https://github.com/softmax-universe/craftmax/pull/573) repaired it. Do not duplicate that fix or infer product traps from aggregate infrastructure friction.

## Session-friction recurrence, 2026-12-13

Required invariants:

- An invalid or timed-out Vetter response is no verdict: preserve the owning hold and explicit restrictions. Repeated `note_rationale.nonempty_strings` or `wait.typed_explicit_target_or_deadline` errors are infrastructure evidence, not permission to retry the unchanged builder, raise caps, fabricate a deadline/target, or escalate an internal routing fault as a human decision.
- Merged/green work and card settlement are different operations. A stale DAG edge that rejects completion is not unfinished implementation. Preserve the verified merged head/check receipt; reconcile the edge through its control-plane owner instead of reopening the PR or repeatedly calling the same rejected completion.
- Manual queue removal and an internal owner-routing failure do not authorize re-enqueue. Preserve reviewed head, approvals and queue state until explicit queue-manager intent or canonical routing restoration is verified. Honor existing no-redispatch/no-mutation restrictions even when a hold is cleared automatically.

Suggested mechanisms (not new gates):

- Re-read exact card status, latest owner directive and typed hold/wait before acting. Group failed attempts by card and error family before proposing product changes: aggregate friction counts are not distinct root causes, and released/waiting runs are not failed tests.
- Keep genuine pending external conditions on explicit typed waits; internal operational reconciliation belongs with its existing owner. Do not manufacture target/deadline fields merely to satisfy a validator.

Evidence boundary (Dec13): six sampled card histories retained invalid Vetter rationale/wait errors, explicit no-redispatch restrictions and merged/green work rejected at settlement. Error labels and aggregate friction counts are not product diagnoses. Private references remain in the Scout handoff. Transcript discovery failed HTTP500; `deja` was unavailable. No runtime/manifest/workflow/hold changes or duplicate infrastructure repair.

- Face Presence: explicit `helper hud <id> --mood <mood> <text>` overrides legacy inference. Cosmetic poses never own active/walking motion; swept-body guards cover settle as well as bounce. Consume suppressed completion bursts (no replay on cancellation); clear must not bake cosmetic height into the Fabric anchor. Focus: Paper `HelperBubblesTest`, Fabric `FabricPresenceTest`/`FabricBubbleTest`. Village builds both adapters with their pinned JDKs; native mocks are not visual proof.

## Required invariants

- Kit packaging succeeds from tracked source before SDK prepare. Canonical inputs are root `spec/v0.1/` and `LICENSE`; ignored `sdk/js/spec`/license outputs are not prerequisites. The same ENOENT occurred in main demo runs [47644763542](https://github.com/softmax-universe/craftmax/actions/runs/47644763542) and [47647984114](https://github.com/softmax-universe/craftmax/actions/runs/47647984114). [PR4](https://github.com/softmax-universe/craftmax/pull/4) already fixes this; do not propose it again.
- Physical setup must establish the actual owner XYZ/helper initial state before effects, and restore the caller's physics policy on success and failure. Do not enlarge deadlines or count unadmitted jobs as passes. The earlier elevated-spawn failures in `docs/ideas/counterfactual-helper-evals.md` recur in PR4's controlled 600ms mine-column reproduction; these are fixture setup failures, not evidence of a replay regression.
- Approval binds the final exact head, including documentation fixes and necessary base integration. Provider refusal is no verdict. Read live branch protection; historical strict-base wording is not current policy. Integrate when conflicts or actual protection require it, not merely because main advanced; changed heads still need fresh approval/checks. Never weaken protection to avoid churn.
- Public target: `softmax-universe/craftmax`. Old names/PR numbers do not establish identity after replacement: read current metadata and exact PR head/base before writes. Public availability does not authorize private predecessor publication. Human holds remain binding: no unarchive, visibility change, private-history/tape copy or automatic port.
- Diagnose cancelled lanes separately from preceding failures. PR4 records four lanes whose check annotations explicitly say maximum execution time 15m0s, also on the earlier base. A green PR gate does not prove the full main matrix green; do not invent a cancellation dependency or rerun-as-fix.

## Suggested mechanisms (not new required gates)

Reuse existing deterministic regressions rather than duplicate features/proposals:

- `node --test --test-name-pattern='builder works from tracked source' driver/test/kit.test.mjs` exercises clean packaging with no SDK prepare (1/1 pass, 0.589s wall on this worker).
- `node --test evals/test/spawn-position.test.mjs` checks XYZ convergence and policy restoration (6/6 pass, 0.803s wall). These existing guards met the <2s budget here; real delayed Paper qualification is separate and is not a sub-2s guard.
- Optional exact-head preflight: `test -n "$REVIEWED_HEAD" && test "$(git rev-parse HEAD)" = "$REVIEWED_HEAD"`. The independent reviewer supplies `REVIEWED_HEAD`; this checks binding only, not authenticity, protection or CI.

Hosted metadata/check reads are network-bound, not sub-2s guards. Read current requirements and every required exact-head context before landing. Explicitly assigned postmerge-main obligations stay with their owner.
Repository metadata lookup and hosted checks are network-bound: no sub-2s claim. Read current requirements and every required context on the exact head before landing. Postmerge-main obligations explicitly assigned to another card remain with that owner.

## Deduplication and evidence boundary

Kit and spawn guards already exist; retain recurring quiz misses as frequency evidence. Keep each note below 4000 estimated tokens.

Record generalized rules and public source/CI links only; private transcripts, card IDs and tapes stay out of Git. No runtime/workflow/protected-manifest changes.

## Session-friction pass, 2026-12-08

Required invariants:

- Unknown `session.create` outcomes must be reconciled before resending work. A cleared hold, fresh request ID, elapsed timeout or vetter `auto_resolved` label alone is not an authoritative outcome. Preserve request identity privately; never infer absence from a missing reply.
- Conversation-save failure is infrastructure evidence, not a product regression or proof of disk exhaustion/DB contention. Before any resend, read back existing branch/WIP, PR and external effects. Do not delete state, kill unrelated processes or bypass storage guards. A process-exclusion prerequisite needs the actual writer path, live handles and an explanation of why existing locks cannot be reused.
- Repo-manager cannot `raise_caps`. Read live progress-aware accounting and holds; escalate exhausted authority rather than change caps. Reuse the existing fix-main owner for the same suite/base failure cluster; attach new evidence there rather than duplicate the repair.
- `unknown_skill` requires checking the exact requested skill on the selected worker. Pool/OS placement alone does not establish availability; do not retry an unchanged missing-skill environment.

Suggested mechanisms:

- Read authoritative request/session outcome and reconcile observed side effects, then resume the retained WIP/PR. Route infrastructure evidence to its existing owner; no new CraftMax source fix or speculative cross-lane dependency is warranted by these errors alone.
- Use the appended quiz scenarios as pre-action guards. They are rubric guards, not an automated runtime reconciliation probe; hosted reads have no sub-2s guarantee. Keep separate recurrence rows to retain frequency.

Dec08 evidence: sampled creation/save/skill failures are infrastructure labels, not proof of lock holders or disk-full. Existing manager owns the red demo cluster; private references remain in the card handoff. No duplicate repair.

## Connector disconnect diagnosis

- Oversized `area-max-cells` can produce illegal >96-cell v0.1 receipts and immediate 1006 retries. Clamp plan and collect snapshots before effects; never relax receipt validation or truncate evidence. Repro/10m scripted AIDE+Paper: `connector/paper/area-cap.sh`; original causal audit: `docs/evidence/reconnect-area-cap/`.

## CI and current-source evidence recurrence, 2026-12-09

### Required invariants

- Required PR checks and a repair card's full-matrix acceptance are different gates. In PR184, required PR checks were green while exact-head full dispatch [48356990619](https://github.com/softmax-universe/craftmax/actions/runs/48356990619) still had `paper-conformance-shard (ws, build)` cancelled and mutation in progress at this scan. That is not full green or proof of the cancellation cause. Earlier PR184 [review](https://github.com/softmax-universe/craftmax/pull/184#issuecomment-7559323239) explicitly retained full CI as a gate. Read actual branch protection AND effective branch rules, plus explicit acceptance; do not promote an optional check into a universal gate or waive a demonstrated failure. At this scan the six contexts in OPTIMIZE.md were required, strict-base=false, effective branch rules empty.
- Hosted PR checkout uses the synthetic merge: newer main can invalidate D1b even without conflicts or local-head failures. Inspect checkout SHA; integrate actual manifest drift and recapture, never switch CI to head-only checkout.
- D1b current-source identity is the complete watched path set, not just changed hashes. PR184's watched story change and PR177's new preview files independently invalidated old evidence. Recovery requires six ordinary CLI executions: US-OWN-05/07/20 x minor/adult on fresh owned Paper with the current jar and `CRAFTMAX_FILL_AREA=true`; retain actual command/stdout/stderr/exit, run `checkStoryExecution`, check complete manifests and unchanged source during capture, preserve historical evidence. Never rehash old outputs or count failed/prefix runs as passes. PR177's `ae292830418cb5ed18c328b45e44883c5490af9c` contains the six replacement rows and historical file; this scan did not rerun physical capture.
- Evidence-only edits still change HEAD. PR177's older `d4bc1a65aa630e88c990d56da44786f5283d8fe9` approval does not approve `ae292830418cb5ed18c328b45e44883c5490af9c`. Require independent exact-head approval, required CI and doctor; retain the code-red non-fix merge hold. Never reset caps, select models or ping protected/origin sessions to manufacture progress.

### Suggested mechanism (local fast guard, not a new landing gate)

- Reuse the current-source test before expensive qualification:
  `node --test --test-name-pattern='D1b retains exact-source product executions' evals/test/d1b-product-evidence.test.mjs`
  Its runnable probe configuration is `session-gotchas-probes.json` in this directory. Opt-in only; not wired into manifest/CI. It passed 1/1 in 0.377s wall including Node startup. Four in-memory negative controls (stale hash, duplicate pair, wrong command, failed exit) each failed as expected in <0.14s; no source/evidence files were edited. The targeted test checks six distinct ID/class pairs, commands, successful story executions, full manifest/hash equality and roof thresholds (`evals/test/d1b-product-evidence.test.mjs:72-90`). It omits expensive historical git-show checks; the full suite remains required where applicable. This guard detects stale or malformed evidence; matching hashes/valid JSON cannot establish genuine execution provenance, so the six real capture runs remain mandatory. Hosted CI/API reads have no sub-2s guarantee.
- For full-matrix acceptance inspect the specified run's `headSha`, event, all selected jobs and terminal aggregate, not `gh pr checks --required` alone. A cancelled job is not success. Use a typed exact-run wait while pending; a terminal failure requires diagnosis on the existing owner, not unchanged re-dispatch or a duplicate repair card. Ordinary feature cards do not acquire a postmerge-full-matrix wait from this repair-specific requirement.

Dec09 evidence: sampled two owner histories plus exact public PR/run state. Existing source guard and append-only quiz suffice; no production/workflow/manifest change or CI waiver.
