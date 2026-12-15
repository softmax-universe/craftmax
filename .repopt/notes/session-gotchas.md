# Session gotchas: bounded scouts

## Census membership recurrence, 2026-12-14

Required invariant: new non-test JS in census source trees needs a reviewed package entry, including offline `evals/replay/` modules. Fixture-only is not an inventory exemption. Never bulk-refresh unrelated snapshots or treat registration as capability approval.

Suggested mechanism: run `node scripts/check-send-site-membership.mjs` before expensive tests (also in repopt CI). It reuses Git enumeration and snapshot inclusion rules; ignored builds/tests remain excluded. It catches missing direct members only, not changed AST/calls, removed entries or transitive imports. The full `node --test driver/test/send-site-census.test.mjs` remains mandatory for source changes.

Evidence: [#498](https://github.com/softmax-universe/craftmax/pull/498) omitted `evals/replay/action-audit.mjs`; main run [49300043436](https://github.com/softmax-universe/craftmax/actions/runs/49300043436) and PR552 run [49300703984](https://github.com/softmax-universe/craftmax/actions/runs/49300703984) reported the same missing module. [#573](https://github.com/softmax-universe/craftmax/pull/573) already repaired it; this pass adds prevention, not a duplicate snapshot fix. Aggregate friction/provider connection failures are not evidence of additional CraftMax traps.

## Session-friction recurrence, 2026-12-13

Required invariants:

- An invalid or timed-out Vetter response is no verdict: preserve the owning hold and explicit restrictions. Repeated `note_rationale.nonempty_strings` or `wait.typed_explicit_target_or_deadline` errors are infrastructure evidence, not permission to retry the unchanged builder, raise caps, fabricate a deadline/target, or escalate an internal routing fault as a human decision.
- Merged/green work and card settlement are different operations. A stale DAG edge that rejects completion is not unfinished implementation. Preserve the verified merged head/check receipt; reconcile the edge through its control-plane owner instead of reopening the PR or repeatedly calling the same rejected completion.
- Manual queue removal and an internal owner-routing failure do not authorize re-enqueue. Preserve reviewed head, approvals and queue state until explicit queue-manager intent or canonical routing restoration is verified. Honor existing no-redispatch/no-mutation restrictions even when a hold is cleared automatically.

Suggested mechanisms (not new gates):

- Re-read exact card status, latest owner directive and typed hold/wait before acting. Group failed attempts by card and error family before proposing product changes: aggregate friction counts are not distinct root causes, and released/waiting runs are not failed tests.
- Keep genuine pending external conditions on explicit typed waits; internal operational reconciliation belongs with its existing owner. Do not manufacture target/deadline fields merely to satisfy a validator.

Evidence boundary: the 23:03Z digest reported 310 friction runs (236 failed, 64 timed out, 10 vetter), versus 313 at intake; overlapping categories are not additive unique incidents. Six bounded card histories contained 361 unique runs in that exact 24h window: 119 failed, 28 timed out, 55 blocked, 108 released and 51 done. Of the sampled runs, 23 reported invalid nonempty rationale and 3 invalid typed wait target/deadline. These are observed error labels, not diagnosed implementation causes. Two independent histories retained explicit no-redispatch restrictions; a third documented merged/green work with completion rejected by a stale edge, then archival. Private run/card references remain in the Scout handoff, not public Git. CP session search returned manager sessions; transcript discovery failed HTTP 500 and `deja` was unavailable, so transcript/friction coverage is incomplete. No runtime, manifest, workflow or hold changes; no new proposal duplicates existing infrastructure ownership or the existing D1b source guard.

- Face Presence: explicit `helper hud <id> --mood <mood> <text>` overrides legacy inference. Cosmetic poses never own active/walking motion; swept-body guards cover settle as well as bounce. Consume suppressed completion bursts (no replay on cancellation); clear must not bake cosmetic height into the Fabric anchor. Focus: Paper `HelperBubblesTest`, Fabric `FabricPresenceTest`/`FabricBubbleTest`. Village builds both adapters with their pinned JDKs; native mocks are not visual proof.

## Required invariants

- Kit packaging succeeds from tracked source before SDK prepare. Canonical inputs are root `spec/v0.1/` and `LICENSE`; ignored `sdk/js/spec`/license outputs are not prerequisites. The same ENOENT occurred in main demo runs [47644763542](https://github.com/softmax-universe/craftmax/actions/runs/47644763542) and [47647984114](https://github.com/softmax-universe/craftmax/actions/runs/47647984114). [PR4](https://github.com/softmax-universe/craftmax/pull/4) already fixes this; do not propose it again.
- Physical setup must establish the actual owner XYZ/helper initial state before effects, and restore the caller's physics policy on success and failure. Do not enlarge deadlines or count unadmitted jobs as passes. The earlier elevated-spawn failures in `docs/ideas/counterfactual-helper-evals.md` recur in PR4's controlled 600ms mine-column reproduction; these are fixture setup failures, not evidence of a replay regression.
- Approval binds the final exact head, including documentation fixes and necessary base integration. Provider refusal is no verdict. Read live branch protection; historical strict-base wording is not current policy. Integrate when conflicts or actual protection require it, not merely because main advanced; changed heads still need fresh approval/checks. Never weaken protection to avoid churn.
- The current public target is `softmax-universe/craftmax`. A repository name/old PR number alone does not establish identity after replacement. Re-read repository metadata and the exact PR head/base before writes. Public availability is not permission to publish private predecessor work. Existing human holds remain authoritative; no unarchive, visibility change, private-history/tape copy, or automatic port.
- Diagnose cancelled lanes separately from preceding failures. PR4 records four lanes whose check annotations explicitly say maximum execution time 15m0s, also on the earlier base. A green PR gate does not prove the full main matrix green; do not invent a cancellation dependency or rerun-as-fix.

## Suggested mechanisms (not new required gates)

Reuse existing deterministic regressions rather than duplicate features/proposals:

- `node --test --test-name-pattern='builder works from tracked source' driver/test/kit.test.mjs` exercises clean packaging with no SDK prepare (1/1 pass, 0.589s wall on this worker).
- `node --test evals/test/spawn-position.test.mjs` checks XYZ convergence and policy restoration (6/6 pass, 0.803s wall). These existing guards met the <2s budget here; real delayed Paper qualification is separate and is not a sub-2s guard.
- Candidate local exact-head preflight: `test -n "$REVIEWED_HEAD" && test "$(git rev-parse HEAD)" = "$REVIEWED_HEAD"`, where `REVIEWED_HEAD` comes from independent approval, not the author. This detects only stale binding, not approval authenticity, live protection or CI success. No pipeline/config change is proposed in this scout.

Repository metadata lookup and hosted checks are network-bound: no sub-2s claim. Read current requirements and every required context on the exact head before landing. Postmerge-main obligations explicitly assigned to another card remain with that owner.

## Deduplication and evidence boundary

Scanned all 84 current idea/spec Markdown files, including terminal statuses. Kit and spawn guards already exist; exact-head review already has a quiz row. Keep recurring quiz misses instead of deleting frequency evidence. Consolidate repeated worker text to stay below 4000 estimated tokens per note.

Recent worker/tool transcripts and failure handoffs were inspected read-only; only generalized rules and already-public CI/source references are recorded here. No private transcript text, paths, card identifiers, archive content or tapes are included. No runtime, workflow, protected manifest or publication changes.

## Session-friction pass, 2026-12-08

Required invariants:

- Unknown `session.create` outcomes must be reconciled before resending work. A cleared hold, fresh request ID, elapsed timeout or vetter `auto_resolved` label alone is not an authoritative outcome. Preserve request identity privately; never infer absence from a missing reply.
- Conversation-save failure is infrastructure evidence, not a product regression or proof of disk exhaustion/DB contention. Before any resend, read back existing branch/WIP, PR and external effects. Do not delete state, kill unrelated processes or bypass storage guards. A process-exclusion prerequisite needs the actual writer path, live handles and an explanation of why existing locks cannot be reused.
- Repo-manager cannot `raise_caps`. Read live progress-aware accounting and holds; escalate exhausted authority rather than change caps. Reuse the existing fix-main owner for the same suite/base failure cluster; attach new evidence there rather than duplicate the repair.
- `unknown_skill` requires checking the exact requested skill on the selected worker. Pool/OS placement alone does not establish availability; do not retry an unchanged missing-skill environment.

Suggested mechanisms:

- Read authoritative request/session outcome and reconcile observed side effects, then resume the retained WIP/PR. Route infrastructure evidence to its existing owner; no new CraftMax source fix or speculative cross-lane dependency is warranted by these errors alone.
- Use the appended quiz scenarios as pre-action guards. They are rubric guards, not an automated runtime reconciliation probe; hosted reads have no sub-2s guarantee. Keep separate recurrence rows to retain frequency.

Evidence boundary: the read-only 24h digest at 11:51Z reported 369 friction runs (95 timeout, 252 failed, 22 vetter); these aggregate counts are not 369 distinct root causes. Inspected two builder histories with unreconciled creation, a Fabric builder with save failure and retained WIP, timed-out/failed vetter attempts, and this Scout's repeated missing-skill starts across Mac/Linux placement. None proves an actual lock holder or disk-full condition. An existing manager-owned repair already covers the red demo suite cluster. Exact private run/card references remain in the Scout card handoff, not this public repository. Scanned 107 idea/spec Markdown files including terminal records; no new proposal or fix-main card filed.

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

Scope/evidence: read-only 24h digest reported 262 friction runs (225 failed, 33 timeout, 4 vetter), not distinct root causes. Inspected each of the two owners' latest five comments (or all when fewer), current typed waits and latest run by started_at, plus public exact-head PR/run state. Dedup scanned all 132 idea/spec Markdown files, including terminal records; no new product proposal or backlog item is justified. The existing source test supplies the guard, and recurrence quiz rows are append-only. Private run/card identities stay in the card handoff. No production/workflow/manifest change or CI waiver is proposed.
