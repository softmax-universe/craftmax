# Session gotchas: bounded scout, 2026-12-06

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
- A ~35s 1006 is not proof of heartbeat failure: AIDE's 30s action deadline + Connector's 5s result grace also terminates despite pongs. Inspect backoff `cause`/`receiveAgeMs`/`pendingAction` before changing watchdogs. `npm --prefix connector run paper:build-liveness` is an opt-in owned-Paper 95s scripted relay baseline, not proof of a repaired live recurrence (`docs/evidence/ws-build-investigation/`).
